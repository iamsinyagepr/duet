package main

// The editor's Packages: the official packages to choose from (packages.json),
// what the project uses, and adding, removing and updating them, as duet add,
// duet remove and duet install --update do.

import (
	_ "embed"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/project"
)

// gitQuiet stops git asking for a password: set by duet dev, which has no
// terminal for the answer.
var gitQuiet bool

//go:embed packages.json
var catalogJSON []byte

// catalogEntry is an official package, as the editor lists it.
type catalogEntry struct {
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description"`
	// Source is where it's installed from: a git address, without a version
	// (the newest is installed).
	Source   string `json:"source"`
	Category string `json:"category,omitempty"`
	// ComingSoon: listed, not installable yet.
	ComingSoon bool `json:"comingSoon,omitempty"`
}

func catalog() []catalogEntry {
	var entries []catalogEntry
	json.Unmarshal(catalogJSON, &entries)
	return entries
}

// installedPackage is one the project uses, as the editor lists it.
type installedPackage struct {
	Name        string `json:"name"`
	Source      string `json:"source"`
	Version     string `json:"version,omitempty"`
	Commit      string `json:"commit,omitempty"`
	Description string `json:"description,omitempty"`
	// Folder: copied from a folder (updated by copying it again), not git.
	Folder bool `json:"folder,omitempty"`
	// Problem: why it isn't there as duet.json says (not installed yet).
	Problem string `json:"problem,omitempty"`
	// Module, Triggers and Actions: what pages can use of it,
	// On(trigger: Module.name) and Module.name().
	Module   string   `json:"module,omitempty"`
	Triggers []string `json:"triggers,omitempty"`
	Actions  []string `json:"actions,omitempty"`
	// Settings are what it asks to be set up with, in order, and Values what
	// the project gave it (duet.json's packageSettings).
	Settings []namedSetting    `json:"settings,omitempty"`
	Values   map[string]string `json:"values,omitempty"`
}

type namedSetting struct {
	Name string `json:"name"`
	project.PackageSetting
}

func installedPackages(root string) ([]installedPackage, error) {
	raw, err := os.ReadFile(project.ConfigIn(root))
	if err != nil {
		return nil, err
	}
	var config project.Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return nil, err
	}
	lock, err := readLock(root)
	if err != nil {
		return nil, err
	}
	out := []installedPackage{}
	for _, name := range sortedKeys(config.Use) {
		source := config.Use[name]
		item := installedPackage{Name: name, Source: source, Folder: isFolderSource(root, source)}
		if entry, ok := lock.Packages[name]; ok {
			item.Version, item.Commit = entry.Version, entry.Commit
		}
		if pkg, err := project.ReadPackage(filepath.Join(root, filepath.FromSlash(project.PackagesDir), name)); err == nil {
			item.Description = pkg.Config.Description
			if info := pkg.Config.Package; info != nil {
				if info.Version != "" {
					item.Version = info.Version
				}
				if len(info.Triggers)+len(info.Actions) > 0 {
					item.Module = cdsl.ModuleName(name)
					item.Triggers, item.Actions = sortedKeys(info.Triggers), sortedKeys(info.Actions)
				}
				for _, key := range sortedKeys(info.Settings) {
					item.Settings = append(item.Settings, namedSetting{key, info.Settings[key]})
				}
				sort.SliceStable(item.Settings, func(i, j int) bool { return item.Settings[i].Order < item.Settings[j].Order })
				item.Values = packageValues(root, name, info.Settings, config.PackageSettings[name])
			}
		} else {
			item.Problem = "Not installed: run duet install, or add it again."
		}
		out = append(out, item)
	}
	return out, nil
}

// semver is a version tag's numbers (v1.2.3 or 1.2.3); ok false for any other tag.
func semver(tag string) (parts [3]int, ok bool) {
	match := regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)$`).FindStringSubmatch(tag)
	if match == nil {
		return parts, false
	}
	for i := range parts {
		parts[i], _ = strconv.Atoi(match[i+1])
	}
	return parts, true
}

func newer(a, b string) bool {
	pa, okA := semver(a)
	pb, okB := semver(b)
	if !okA {
		return false
	}
	if !okB {
		return true
	}
	for i := range pa {
		if pa[i] != pb[i] {
			return pa[i] > pb[i]
		}
	}
	return false
}

// newestVersion is a git source's newest version tag ("" when it has none,
// or is a folder): what an update moves it to.
func newestVersion(root, source string) (string, error) {
	if isFolderSource(root, source) {
		return "", nil
	}
	url, _ := gitAddress(source)
	out, err := git(os.TempDir(), "ls-remote", "--tags", "--refs", url)
	if err != nil {
		return "", err
	}
	newest := ""
	for _, line := range strings.Split(out, "\n") {
		_, ref, found := strings.Cut(line, "\t")
		if !found {
			continue
		}
		tag := strings.TrimPrefix(ref, "refs/tags/")
		if _, ok := semver(tag); ok && (newest == "" || newer(tag, newest)) {
			newest = tag
		}
	}
	return newest, nil
}

// unversioned is a git source without its @version.
func unversioned(source string) string {
	if at := strings.LastIndex(source, "@"); at > strings.LastIndex(source, "/") && at > 0 {
		return source[:at]
	}
	return source
}

// updatePackage moves a package to its newest version (a git source with
// versions), or fetches its source again (a branch, a folder).
func updatePackage(root, name string) error {
	raw, err := os.ReadFile(project.ConfigIn(root))
	if err != nil {
		return err
	}
	var config project.Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return err
	}
	source, ok := config.Use[name]
	if !ok {
		return errors.New(name + " isn't one of the project's packages")
	}
	if !isFolderSource(root, source) {
		_, version := gitAddress(source)
		newest, err := newestVersion(root, source)
		if err != nil {
			return err
		}
		if newest != "" && newer(newest, version) {
			source = unversioned(source) + "@" + newest
		}
	}
	got, _, err := addPackage(root, source)
	if err == nil && got != name {
		removePackage(root, got)
		return errors.New(source + " holds the package " + got + ", not " + name)
	}
	return err
}

// packageWork lets one change to the project's packages run at a time.
var packageWork sync.Mutex

// servePackages is the editor's Packages: GET /__duet/packages (what's used
// and what's offered), GET /__duet/packages/updates (each git package's
// newest version, asked of its repository) and POST /__duet/packages
// ({action: add, source} or {action: remove | update, name}).
func (e *editor) servePackages(w http.ResponseWriter, r *http.Request) {
	gitQuiet = true
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/packages":
		installed, err := installedPackages(e.root)
		if err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]any{"installed": installed, "catalog": catalog()})
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/packages/updates":
		installed, err := installedPackages(e.root)
		if err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
		updates := map[string]string{}
		var mu sync.Mutex
		var wg sync.WaitGroup
		for _, item := range installed {
			if item.Folder {
				continue
			}
			wg.Add(1)
			go func(item installedPackage) {
				defer wg.Done()
				newest, err := newestVersion(e.root, item.Source)
				_, pinned := gitAddress(item.Source)
				if pinned == "" {
					pinned = item.Version
				}
				if err == nil && newest != "" && newer(newest, pinned) {
					mu.Lock()
					updates[item.Name] = newest
					mu.Unlock()
				}
			}(item)
		}
		done := make(chan struct{})
		go func() { wg.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(20 * time.Second):
		}
		mu.Lock()
		defer mu.Unlock()
		reply(w, http.StatusOK, map[string]any{"updates": updates})
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/packages":
		var body struct {
			Action string `json:"action"`
			Source string `json:"source"`
			Name   string `json:"name"`
			// Values: a settings action's, by setting.
			Values map[string]string `json:"values"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			problem(w, http.StatusBadRequest, err.Error())
			return
		}
		packageWork.Lock()
		defer packageWork.Unlock()
		var err error
		switch body.Action {
		case "add":
			source := strings.TrimSpace(body.Source)
			if source == "" {
				err = errors.New("Where's the package? A git address (github.com/owner/repo) or a folder.")
				break
			}
			// An official one: its newest version, pinned.
			if !isFolderSource(e.root, source) && !strings.Contains(source[strings.LastIndex(source, "/")+1:], "@") {
				if newest, versionErr := newestVersion(e.root, source); versionErr == nil && newest != "" {
					source += "@" + newest
				}
			}
			_, _, err = addPackage(e.root, source)
		case "remove":
			err = removePackage(e.root, body.Name)
		case "update":
			err = updatePackage(e.root, body.Name)
		case "settings":
			err = setPackageSettings(e.root, body.Name, body.Values)
		default:
			err = errors.New("action is add, remove, update or settings")
		}
		if err != nil {
			problem(w, http.StatusBadRequest, err.Error())
			return
		}
		// The site rebuilds with it (duet dev sees packages/ change); the overlays read the project again.
		e.changed()
		installed, _ := installedPackages(e.root)
		sort.Slice(installed, func(i, j int) bool { return installed[i].Name < installed[j].Name })
		reply(w, http.StatusOK, map[string]any{"installed": installed})
	default:
		http.NotFound(w, r)
	}
}

// setPackageSettings keeps a package's settings in the project's .env
// (NOTIFICATIONS_API_KEY=…), off GitHub: an empty value is removed. Any the
// package had in duet.json's packageSettings, as they were kept before, go.
func setPackageSettings(root, name string, values map[string]string) error {
	path := project.ConfigIn(root)
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var config project.Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return err
	}
	if _, used := config.Use[name]; !used {
		return errors.New(name + " isn't one of the project's packages")
	}
	pkg, err := project.ReadPackage(filepath.Join(root, filepath.FromSlash(project.PackagesDir), name))
	if err != nil {
		return err
	}
	var asks map[string]project.PackageSetting
	if pkg.Config.Package != nil {
		asks = pkg.Config.Package.Settings
	}
	env := map[string]string{}
	for key, value := range values {
		if _, known := asks[key]; !known {
			return errors.New(name + " has no setting " + key)
		}
		env[project.PackageEnvName(name, key)] = strings.TrimSpace(value)
	}
	if err := project.SetEnv(root, env); err != nil {
		return err
	}
	if err := ensureIgnored(root); err != nil {
		return err
	}
	if _, kept := config.PackageSettings[name]; !kept {
		return nil
	}
	all := config.PackageSettings
	delete(all, name)
	var next []byte
	if len(all) == 0 {
		next, err = withoutJSONKey(raw, "packageSettings")
	} else {
		value, _ := json.Marshal(all)
		next, err = withJSONKey(raw, "packageSettings", value)
	}
	if err != nil {
		return err
	}
	return os.WriteFile(path, next, 0o644)
}

// packageValues is a package's settings as the project has them: .env's,
// or duet.json's as they were kept before.
func packageValues(root, name string, asks map[string]project.PackageSetting, kept map[string]string) map[string]string {
	env, _ := project.ReadEnv(root)
	values := map[string]string{}
	for key := range asks {
		if value := env[project.PackageEnvName(name, key)]; value != "" {
			values[key] = value
		} else if kept[key] != "" {
			values[key] = kept[key]
		}
	}
	return values
}
