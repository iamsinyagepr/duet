package project

// Packages: one project's components, lib lets, types and custom widgets,
// used by another. A package is a Duet project whose duet.json names it:
//
//	{ "name": "Rasking UI", "package": { "name": "rasking-ui", "version": "0.1.0" } }
//
// A project lists the packages it uses, and where each comes from:
//
//	{ "use": { "rasking-ui": "github.com/rasking/rasking-ui@v0.1.0" } }
//
// `duet add` copies a package's files into packages/<name>/, which is
// committed with the project like any other source (so Studio, a build
// and a teammate all read the same files without fetching anything), and
// pins its commit and content in duet.lock. `duet install` puts back, from
// duet.lock, any package the folder is missing.
//
// A package's components, lib lets, types and custom widgets sit beside
// the project's own, in one set of names: two with the same name is an
// error that says which, so a name always means one thing. Its npm and pub
// packages join the project's; two versions of one is an error too.

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/js"
)

// PackagesDir is where a project's packages are, one folder each:
// committed with it (.duet/ is duet dev's, and never committed).
const PackagesDir = "packages"

// LockFile pins each package's source, commit and content.
const LockFile = "duet.lock"

// PackageInfo is a package's own duet.json "package" settings.
type PackageInfo struct {
	Name    string `json:"name"`
	Version string `json:"version,omitempty"`
	// Triggers and Actions are what pages can react to and run: On(trigger:
	// Notifications.message, do: …) and Notifications.enable(). Its
	// custom/<Module>.tsx and custom/<Module>.dart carry them out.
	Triggers map[string]cdsl.Hook `json:"triggers,omitempty"`
	Actions  map[string]cdsl.Hook `json:"actions,omitempty"`
	// Settings are what a project sets it up with (the editor's Packages
	// asks), kept in that project's duet.json packageSettings. Its code reads
	// them as context.settings. Not for secrets: they ship in the site and app.
	Settings map[string]PackageSetting `json:"settings,omitempty"`
}

// PackageSetting is one setting a package asks for.
type PackageSetting struct {
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
	Required    bool   `json:"required,omitempty"`
	// Order places it in the form (smallest first).
	Order int `json:"order,omitempty"`
}

// packageHooks are the packages' triggers and actions, and what's wrong
// with how any is declared (a problem of duet.json's).
func packageHooks(packages []*Package) ([]cdsl.PackageHooks, []string) {
	var hooks []cdsl.PackageHooks
	var problems []string
	for _, pkg := range packages {
		info := pkg.Config.Package
		if info == nil || len(info.Triggers)+len(info.Actions) == 0 {
			continue
		}
		valid := func(what string, set map[string]cdsl.Hook) map[string]cdsl.Hook {
			kept := map[string]cdsl.Hook{}
			for name, hook := range set {
				bad := ""
				if !cdsl.HookName.MatchString(name) {
					bad = "its name is letters and digits, lowercase first"
				}
				for key, t := range hook.Params {
					if !cdsl.HookType[t] {
						bad = "param " + key + "'s type is string, number, boolean or json"
					}
					if param := strings.TrimSuffix(key, "!"); !cdsl.HookName.MatchString(param) || param == "onDone" || param == "onError" {
						bad = "param " + key + " isn't a name it can have"
					}
				}
				for key, t := range hook.Event {
					if !cdsl.HookType[t] {
						bad = "event field " + key + "'s type is string, number, boolean or json"
					}
				}
				if bad != "" {
					problems = append(problems, fmt.Sprintf("the package %s's %s %s: %s", pkg.Name, what, name, bad))
					continue
				}
				kept[name] = hook
			}
			return kept
		}
		hooks = append(hooks, cdsl.PackageHooks{
			Package: pkg.Name, Module: cdsl.ModuleName(pkg.Name),
			Triggers: valid("trigger", info.Triggers), Actions: valid("action", info.Actions),
		})
	}
	return hooks, problems
}

// PackageName is a package's name: lowercase letters, digits and dashes.
var PackageName = regexp.MustCompile(`^[a-z][a-z0-9-]{0,59}$`)

// Package is one package as the project uses it.
type Package struct {
	Name string
	// Dir is the package's folder (in packages/).
	Dir    string
	Config Config
	// Components are its components' sources, by name.
	Components map[string]string
	// CustomWeb and CustomDart are its custom widgets' sources, by name.
	CustomWeb, CustomDart map[string]string
	Lib, Types            string
}

// PackageFiles are the files of a package that a project uses (what `duet
// add` copies), as paths relative to the package with forward slashes:
// duet.json, components/, custom/, lib.duet, types.duet, and its readme and
// licence, and public/ (what the website serves as it is: a service worker).
// Its pages and data are its own.
func PackageFiles(dir string) ([]string, error) {
	var files []string
	keep := func(rel string) bool {
		switch {
		case rel == ConfigFile, rel == "lib"+Ext, rel == cdsl.TypesFile+Ext:
			return true
		case strings.HasPrefix(rel, "components/") && strings.Count(rel, "/") == 1 && IsSource(rel):
			return true
		case strings.HasPrefix(rel, "custom/") && strings.Count(rel, "/") == 1 && (strings.HasSuffix(rel, ".tsx") || strings.HasSuffix(rel, ".dart")):
			return true
		case strings.HasPrefix(rel, "public/"):
			// Files the website serves as they are (a service worker), beside the project's own.
			return true
		}
		upper := strings.ToUpper(rel)
		return !strings.Contains(rel, "/") && (strings.HasPrefix(upper, "README") || strings.HasPrefix(upper, "LICENSE") || strings.HasPrefix(upper, "LICENCE"))
	}
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel := relative(dir, path)
		if entry.IsDir() {
			if rel != "." && rel != "components" && rel != "custom" && rel != "public" && !strings.HasPrefix(rel, "public/") {
				return filepath.SkipDir
			}
			return nil
		}
		if keep(rel) {
			files = append(files, rel)
		}
		return nil
	})
	sort.Strings(files)
	return files, err
}

// PackageHash is a package's content: its files' paths and text (line
// endings as Unix ones, so a checkout on Windows hashes the same).
func PackageHash(dir string) (string, error) {
	files, err := PackageFiles(dir)
	if err != nil {
		return "", err
	}
	sum := sha256.New()
	for _, rel := range files {
		raw, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(rel)))
		if err != nil {
			return "", err
		}
		text := strings.ReplaceAll(string(raw), "\r\n", "\n")
		fmt.Fprintf(sum, "%s\x00%d\x00%s", rel, len(text), text)
	}
	return "sha256-" + hex.EncodeToString(sum.Sum(nil)), nil
}

// ReadPackage reads the package in dir: a Duet project whose duet.json has
// a package name.
func ReadPackage(dir string) (*Package, error) {
	raw, err := os.ReadFile(filepath.Join(dir, ConfigFile))
	if err != nil {
		return nil, fmt.Errorf("%s has no %s: a package is a Duet project folder", dir, ConfigFile)
	}
	var config Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return nil, fmt.Errorf("%s: %w", filepath.Join(dir, ConfigFile), err)
	}
	if config.Package == nil || !PackageName.MatchString(config.Package.Name) {
		return nil, fmt.Errorf(`%s isn't a package: its %s needs "package": { "name": "my-package", "version": "0.1.0" } (lowercase letters, digits and dashes)`, dir, ConfigFile)
	}
	pkg := &Package{
		Name: config.Package.Name, Dir: dir, Config: config,
		Components: map[string]string{}, CustomWeb: map[string]string{}, CustomDart: map[string]string{},
	}
	text := func(path string) (string, error) {
		raw, err := os.ReadFile(path)
		return strings.ReplaceAll(string(raw), "\r\n", "\n"), err
	}
	names, err := sources(dir, "components")
	if err != nil {
		return nil, err
	}
	for _, name := range names {
		if !componentName.MatchString(name) {
			return nil, fmt.Errorf("package %s: components/%s%s: a component's file name is its name: a capital letter, then letters and digits", pkg.Name, name, Ext)
		}
		if pkg.Components[name], err = text(SourceIn(dir, "components/"+name)); err != nil {
			return nil, err
		}
	}
	if entries, err := os.ReadDir(filepath.Join(dir, "custom")); err == nil {
		for _, entry := range entries {
			name, ext := entry.Name(), filepath.Ext(entry.Name())
			if entry.IsDir() || (ext != ".tsx" && ext != ".dart") {
				continue
			}
			source, err := text(filepath.Join(dir, "custom", name))
			if err != nil {
				return nil, err
			}
			if ext == ".tsx" {
				pkg.CustomWeb[strings.TrimSuffix(name, ext)] = source
			} else {
				pkg.CustomDart[strings.TrimSuffix(name, ext)] = source
			}
		}
	}
	pkg.Lib, _ = text(SourceIn(dir, "lib"))
	pkg.Types, _ = text(SourceIn(dir, cdsl.TypesFile))
	return pkg, nil
}

// loadPackages reads the packages duet.json uses, from packages/, by name.
func loadPackages(dir string, config Config) ([]*Package, error) {
	names := make([]string, 0, len(config.Use))
	for name := range config.Use {
		names = append(names, name)
	}
	sort.Strings(names)
	var packages []*Package
	for _, name := range names {
		if !PackageName.MatchString(name) {
			return nil, fmt.Errorf("%s: use: %q isn't a package's name: lowercase letters, digits and dashes", ConfigFile, name)
		}
		folder := filepath.Join(dir, filepath.FromSlash(PackagesDir), name)
		if !exists(filepath.Join(folder, ConfigFile)) {
			return nil, fmt.Errorf("the project uses the package %s, which isn't in %s/%s: run duet install", name, PackagesDir, name)
		}
		pkg, err := ReadPackage(folder)
		if err != nil {
			return nil, err
		}
		if pkg.Name != name {
			return nil, fmt.Errorf("%s/%s holds the package %s, not %s: run duet install", PackagesDir, name, pkg.Name, name)
		}
		packages = append(packages, pkg)
	}
	return packages, nil
}

// owner says where a name comes from, for an error naming both sides.
func owner(pkg string, what string) string {
	if pkg == "" {
		return "the project's " + what
	}
	return "the package " + pkg + "'s " + what
}

// typeNames are the names types.duet's source declares.
func typeNames(source string) map[string]bool {
	types, _ := cdsl.AnalyzeTypes(source)
	names := make(map[string]bool, len(types))
	for name := range types {
		names[name] = true
	}
	return names
}

// letBlock is a lib.duet's Let(...): where its lets are, between "Let(" and
// its closing ")" (UTF-16 positions), and its lets' names.
func letBlock(source string) (open, close int, names []string, err error) {
	items, problem := cdsl.ParseExpressions(source)
	if problem != nil {
		return 0, 0, nil, errors.New(problem.Message)
	}
	if len(items) != 1 || !items[0].IsCall("Let") {
		return 0, 0, nil, errors.New("lib.duet is one Let(...) block")
	}
	let := items[0]
	units := js.Units(source)
	open = let.From
	for open < len(units) && units[open] != '(' {
		open++
	}
	close = let.To - 1
	if open >= close || close >= len(units) || units[close] != ')' {
		return 0, 0, nil, errors.New("lib.duet is one Let(...) block")
	}
	return open + 1, close, let.Args.Keys(), nil
}

// ConfigDocument is the document a problem of duet.json's is filed under:
// one no source has, so it's reported at duet.json.
const ConfigDocument = "duet.json"

// Clash is a name two give: the project and a package, or two packages.
// The project's own is the one used (else the first package's, by name),
// and the clash is a problem of the file to fix: the project's own, where
// it has one (FindIn says where in it), else duet.json.
type Clash struct {
	DocumentID string
	// Find is the text in that document that names it (`"Dish"`, `vat:`).
	Find    string
	Message string
}

// clashWith is the problem a package's name makes when the project (pkg
// "") or an earlier package already has it.
func clashWith(what, name, was, pkg string) Clash {
	if was == "" {
		return Clash{Message: fmt.Sprintf("%s is also the package %s's %s: rename this one, or stop using the package.", name, pkg, what)}
	}
	return Clash{DocumentID: ConfigDocument, Message: fmt.Sprintf("The packages %s and %s both have a %s named %s (%s's is used): stop using one of them.", was, pkg, what, name, was)}
}

// mergePackages puts the packages' components and custom widgets beside the
// project's own, and their npm and pub packages into the project's. A name
// or a dependency given twice keeps the first (the project's own first),
// and is a clash.
func mergePackages(packages []*Package, components, web, dart map[string]string, npm, pub map[string]string) []Clash {
	var clashes []Clash
	merge := func(what string, into map[string]string, owners map[string]string, pkg string, add map[string]string, documentOf func(string) string, find func(string) string) {
		names := make([]string, 0, len(add))
		for name := range add {
			names = append(names, name)
		}
		sort.Strings(names)
		for _, name := range names {
			if _, taken := into[name]; taken {
				c := clashWith(what, name, owners[name], pkg)
				if c.DocumentID == "" {
					c.DocumentID, c.Find = documentOf(name), find(name)
				}
				clashes = append(clashes, c)
				continue
			}
			into[name], owners[name] = add[name], pkg
		}
	}
	config := func(string) string { return ConfigDocument }
	none := func(string) string { return "" }
	componentOwners, webOwners, dartOwners := map[string]string{}, map[string]string{}, map[string]string{}
	for _, pkg := range packages {
		merge("component", components, componentOwners, pkg.Name, pkg.Components,
			func(name string) string { return "component:" + name },
			func(name string) string { return `"` + name + `"` })
		merge("custom widget", web, webOwners, pkg.Name, pkg.CustomWeb, config, none)
		merge("custom widget", dart, dartOwners, pkg.Name, pkg.CustomDart, config, none)
	}
	dependencies := func(kind string, into map[string]string, get func(*Package) map[string]string) {
		owners := map[string]string{}
		for _, pkg := range packages {
			deps := get(pkg)
			names := make([]string, 0, len(deps))
			for name := range deps {
				names = append(names, name)
			}
			sort.Strings(names)
			for _, name := range names {
				version := deps[name]
				have, ok := into[name]
				switch {
				case !ok:
					into[name], owners[name] = version, pkg.Name
				case have != version:
					clashes = append(clashes, Clash{DocumentID: ConfigDocument, Find: `"` + name + `"`, Message: fmt.Sprintf(
						"%s wants %s %s %s, and %s wants %s (%s is used): give them one version.", owner(owners[name], "duet.json"), kind, name, have, owner(pkg.Name, "duet.json"), version, have)})
				}
			}
		}
	}
	dependencies("npm", npm, func(p *Package) map[string]string { return p.Config.Packages.NPM })
	dependencies("pub", pub, func(p *Package) map[string]string { return p.Config.Packages.Pub })
	return clashes
}

// packageTypes is the project's types source with its packages' types
// after it (so the project's own positions stay as they are): each one
// whose name is taken left out, and a clash.
func packageTypes(project string, packages []*Package) (string, []Clash) {
	owners := map[string]string{}
	for name := range typeNames(project) {
		owners[name] = ""
	}
	merged := project
	var clashes []Clash
	for _, pkg := range packages {
		if js.Trim(pkg.Types) == "" {
			continue
		}
		items, problem := cdsl.ParseExpressions(pkg.Types)
		if problem != nil {
			continue // its own problem, where it's made
		}
		for _, item := range items {
			name := cdsl.Text(item.Arg("name"))
			if !item.IsCall("Type") || name == "" {
				continue
			}
			if was, taken := owners[name]; taken {
				c := clashWith("type", name, was, pkg.Name)
				if c.DocumentID == "" {
					c.DocumentID, c.Find = "types", `"`+name+`"`
				}
				clashes = append(clashes, c)
				continue
			}
			owners[name] = pkg.Name
			merged += "\n" + js.Slice(pkg.Types, item.From, item.To)
		}
	}
	return merged, clashes
}

// PackageLet is one let of a package's lib.duet.
type PackageLet struct {
	Package, Name string
	// Text is the let as written: name: value.
	Text string
}

// packageLets are the lets of the packages' lib.duet files, each name once
// (the first package's, by name); a later one with a taken name is a clash.
func packageLets(packages []*Package) ([]PackageLet, []Clash) {
	owners := map[string]string{}
	var lets []PackageLet
	var clashes []Clash
	for _, pkg := range packages {
		if js.Trim(pkg.Lib) == "" {
			continue
		}
		items, problem := cdsl.ParseExpressions(pkg.Lib)
		if problem != nil || len(items) != 1 || !items[0].IsCall("Let") {
			clashes = append(clashes, Clash{DocumentID: ConfigDocument, Message: "The package " + pkg.Name + "'s lib.duet isn't one Let(...) block: its lets are left out."})
			continue
		}
		for _, name := range items[0].Args.Keys() {
			if was, taken := owners[name]; taken {
				clashes = append(clashes, clashWith("lib let", name, was, pkg.Name))
				continue
			}
			owners[name] = pkg.Name
			value := items[0].Args.Get(name)
			lets = append(lets, PackageLet{Package: pkg.Name, Name: name, Text: name + ": " + js.Slice(pkg.Lib, value.From, value.To)})
		}
	}
	return lets, clashes
}

// withPackageLib is the project's lib.duet with the packages' lets added at
// the end of its Let(...), so every position in it is where it was. A let
// the project's lib has already is left out, and a clash. A lib that
// doesn't parse is left as it is: its own problem is the one to show.
func withPackageLib(lib string, lets []PackageLet) (string, []Clash) {
	if len(lets) == 0 {
		return lib, nil
	}
	var own map[string]bool
	open, close := 0, 0
	if js.Trim(lib) != "" {
		var names []string
		var err error
		if open, close, names, err = letBlock(lib); err != nil {
			return lib, nil
		}
		own = make(map[string]bool, len(names))
		for _, name := range names {
			own[name] = true
		}
	}
	var clashes []Clash
	var parts []string
	last := ""
	for _, let := range lets {
		if own[let.Name] {
			c := clashWith("lib let", let.Name, "", let.Package)
			c.DocumentID, c.Find = "lib", let.Name
			clashes = append(clashes, c)
			continue
		}
		text := "  " + let.Text
		if let.Package != last {
			text = "  // " + let.Package + "\n" + text
			last = let.Package
		}
		parts = append(parts, text)
	}
	if len(parts) == 0 {
		return lib, clashes
	}
	added := strings.Join(parts, ",\n")
	if js.Trim(lib) == "" {
		return "Let(\n" + added + ",\n)", clashes
	}
	separator := ",\n"
	if trimmed := strings.TrimRightFunc(js.Slice(lib, open, close), js.IsSpaceRune); trimmed == "" || strings.HasSuffix(trimmed, ",") {
		separator = "\n"
	}
	return js.Slice(lib, 0, close) + separator + added + ",\n" + js.Slice(lib, close, js.Len(lib)), clashes
}

// clashAt is where a clash's Find is in source: the name, as a range
// (UTF-16), at the start when it isn't found.
func clashAt(source, find string) (from, to int) {
	if find == "" {
		return 0, 0
	}
	at := -1
	if strings.HasPrefix(find, `"`) {
		at = strings.Index(source, find)
	} else if m := regexp.MustCompile(`(^|[\s,(])` + regexp.QuoteMeta(find) + `\s*:`).FindStringSubmatchIndex(source); m != nil {
		at = m[3]
	}
	if at < 0 {
		return 0, 0
	}
	from = js.Len(source[:at])
	return from, from + js.Len(find)
}

// PackageSource is the package file a document ID names when it's one of a
// package's components ("component:MenuCard"): its path in the project and
// its source.
func (l *Loaded) PackageSource(documentID string) (path, source string, ok bool) {
	name, isComponent := strings.CutPrefix(documentID, "component:")
	if !isComponent || l.FileFor(documentID) != nil {
		return "", "", false
	}
	for _, pkg := range l.Packages {
		if source, ok := pkg.Components[name]; ok {
			return PackagesDir + "/" + pkg.Name + "/components/" + name + Ext, source, true
		}
	}
	return "", "", false
}
