// Package project reads a Duet project from disk: duet.json and its .duet
// sources, laid out as
//
//	duet.json
//	pages/<id>.duet           an app's pages: the file name is the page's id
//	components/<Name>.duet    the project's own components
//	shell.duet                an app's shared shell (optional)
//	main.duet                 a single-component project's one source
//
// and turns it into the Project the compilers take: the same JSON Upskale
// Studio stores, so a project on disk builds exactly as it does there.
package project

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet"
	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/pagedata"
)

// ConfigFile is the project's settings file.
const ConfigFile = "duet.json"

// Ext is a Duet source's extension.
const Ext = ".duet"

// Duet was called Flux, whose projects have a flux.json and .flx sources.
// Both are still read, so a Flux project builds unchanged; `duet migrate`
// renames them.
const (
	LegacyConfigFile = "flux.json"
	LegacyExt        = ".flx"
)

// IsSource is whether a file name is a source's: .duet, or Flux's .flx.
func IsSource(name string) bool {
	return strings.HasSuffix(name, Ext) || strings.HasSuffix(name, LegacyExt)
}

// IsConfig is whether a file name is a project's settings: duet.json, or Flux's flux.json.
func IsConfig(name string) bool { return name == ConfigFile || name == LegacyConfigFile }

// ConfigIn is the settings file of the project in dir: duet.json, else a
// Flux project's flux.json. Neither there: duet.json, the one to write.
func ConfigIn(dir string) string {
	path := filepath.Join(dir, ConfigFile)
	if _, err := os.Stat(path); err != nil {
		if legacy := filepath.Join(dir, LegacyConfigFile); exists(legacy) {
			return legacy
		}
	}
	return path
}

// SourceIn is the file the source called base has in dir (base is "shell",
// "pages/home" and the like): base.duet, else a Flux project's base.flx.
func SourceIn(dir, base string) string {
	path := filepath.Join(dir, filepath.FromSlash(base)+Ext)
	if _, err := os.Stat(path); err != nil {
		if legacy := filepath.Join(dir, filepath.FromSlash(base)+LegacyExt); exists(legacy) {
			return legacy
		}
	}
	return path
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// relative is path as a File's Path: relative to dir, with forward slashes.
func relative(dir, path string) string {
	rel, err := filepath.Rel(dir, path)
	if err != nil {
		return filepath.ToSlash(path)
	}
	return filepath.ToSlash(rel)
}

// Config is duet.json.
type Config struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	// Entry is the page the app opens on (a page id). Empty: "home" if there
	// is one, else the first page.
	Entry string `json:"entry,omitempty"`
	// Theme is the design tokens and settings (colours, fonts, sizes, icon
	// library, page transition): Studio's Config.
	Theme json.RawMessage `json:"theme,omitempty"`
	// Transitions are pages' own transitions, by page id ("cart": "slideUp").
	Transitions map[string]string `json:"transitions,omitempty"`
	// Site is the website's settings: its address, head and structured data.
	Site json.RawMessage `json:"site,omitempty"`
	// Icon is the project's icon, a PNG or JPEG in public/ ("images/icon.png"):
	// the website's favicon and manifest icons, and the app's launcher icons,
	// are made from it (the editor's Assets).
	Icon string `json:"icon,omitempty"`
	// Providers are the data sources beyond Http(...) the project uses.
	Providers Providers `json:"providers,omitempty"`
	// Language is the language the project starts in when the visitor's has
	// no messages ("en" without one).
	Language string `json:"language,omitempty"`
	// Packages are what the project's own widgets (custom/) need: npm's for
	// the website, pub's for the apps, by name and version.
	Packages Packages `json:"packages,omitempty"`
	// Use is the Duet packages the project uses, by name, and where each
	// comes from: a git address (with @version) or a folder.
	Use map[string]string `json:"use,omitempty"`
	// Package names this project as a package other projects can use.
	Package *PackageInfo `json:"package,omitempty"`
	// PackageSettings are what its packages are set up with (the editor's
	// Packages), by package then setting: a notifications package's Firebase
	// project. They go into the website and the app as they are: nothing secret.
	PackageSettings map[string]map[string]string `json:"packageSettings,omitempty"`
}

// Packages are a project's own dependencies.
type Packages struct {
	NPM map[string]string `json:"npm,omitempty"`
	Pub map[string]string `json:"pub,omitempty"`
}

// Providers are the data sources a project turns on.
type Providers struct {
	// Upskale is an Upskale business's API: Tenant.… and Client.… data, and
	// the storefront components.
	Upskale *Upskale `json:"upskale,omitempty"`
	// Auth is the project's own sign-in: SignIn, SignUp and SignOut go to its
	// API, in place of the shop's, and Http(auth: true) is sent with its token.
	Auth *Auth `json:"auth,omitempty"`
}

// Auth is where a project's own sign-in goes.
type Auth struct {
	// SignIn is where an email and password are posted ({ email, password }),
	// SignUp where an account is made ({ email, password, name }; optional).
	SignIn string `json:"signIn"`
	SignUp string `json:"signUp,omitempty"`
	// Me is who a token is for (GET, with it as a bearer token).
	Me string `json:"me"`
	// SignOut is told when the visitor signs out (POST; optional).
	SignOut string `json:"signOut,omitempty"`
	// Token is where the sign-in answer keeps the token ("token"); User
	// where it keeps the user (else Me is asked).
	Token string `json:"token,omitempty"`
	User  string `json:"user,omitempty"`
}

// Upskale is the upskale provider's settings.
type Upskale struct {
	// API is the business's API address. Empty is the sandbox's (SandboxAPI).
	API string `json:"api,omitempty"`
	// Store pins the app to one store (id or slug). Empty is a store picker.
	Store string `json:"store,omitempty"`
}

// SandboxAPI is the sandbox's tenant API: a public, read-only business on
// the shared instance (Sunday Kitchen) with believable stores and a menu,
// as upskaleapp's lib/sandbox.ts names it. Tenant.… queries go to it when
// duet.json gives no API address. DUET_SANDBOX_URL replaces it.
const SandboxAPI = "https://shared-instance-production.up.railway.app/t/sandbox"

// sandboxAPI is SandboxAPI, or DUET_SANDBOX_URL when it's set.
func sandboxAPI() string {
	if own := strings.TrimRight(strings.TrimSpace(os.Getenv("DUET_SANDBOX_URL")), "/"); own != "" {
		return own
	}
	return SandboxAPI
}

// API is the provider's API address; with none given (no upskale provider,
// or no api in it), the sandbox's, so Tenant.… queries always have a
// tenant to ask.
func (c Config) API() string {
	if c.Providers.Upskale != nil {
		if api := strings.TrimSpace(c.Providers.Upskale.API); api != "" {
			return api
		}
	}
	return sandboxAPI()
}

// UsesSandbox reports whether API() is the sandbox's: duet.json gives no API address.
func (c Config) UsesSandbox() bool {
	return c.Providers.Upskale == nil || strings.TrimSpace(c.Providers.Upskale.API) == ""
}

// Store is the pinned store, or "".
func (c Config) Store() string {
	if c.Providers.Upskale == nil {
		return ""
	}
	return c.Providers.Upskale.Store
}

// File is one source as it is on disk.
type File struct {
	// Path is relative to the project ("pages/home.duet"), with forward slashes.
	Path string
	// DocumentID is how the compilers name it: a page's id,
	// "component:<Name>", "shared-shell", or "" for main.duet.
	DocumentID string
	Source     string
}

// Loaded is a project read from disk.
type Loaded struct {
	Dir     string
	Config  Config
	Project duet.Project
	Files   []File
	// Problems are each page's route, data and SEO problems, by document.
	Problems map[string][]pagedata.Problem
	// Packages are the Duet packages the project uses (duet.json's use).
	Packages []*Package
	// Hooks are their triggers and actions (On, Notifications.enable()).
	Hooks []cdsl.PackageHooks
	// packageLets are the packages' lib lets, added to lib.duet's.
	packageLets []PackageLet
	// clashed are the documents a clash with a package is a problem of:
	// an edit to one is read again in full (Patched), to see it's gone.
	clashed map[string]bool
	// clashes are those problems, by document and message (IsClash).
	clashes map[string]bool
}

// IsClash is whether a document's problem is a name it shares with a
// package: one with an answer (the project's own is used), so a build
// that has only these may still be made.
func (l *Loaded) IsClash(documentID, message string) bool {
	return l.clashes[documentID+"\x00"+message]
}

// FileFor is the source a document ID names.
func (l *Loaded) FileFor(documentID string) *File {
	for i := range l.Files {
		if l.Files[i].DocumentID == documentID {
			return &l.Files[i]
		}
	}
	return nil
}

var (
	pageID        = regexp.MustCompile(`^[a-z][a-z0-9-]{0,59}$`)
	componentName = regexp.MustCompile(`^[A-Z][A-Za-z0-9]{0,59}$`)
)

// Find walks up from dir to the nearest directory with a duet.json (or a
// Flux project's flux.json).
func Find(dir string) (string, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	for {
		if exists(filepath.Join(dir, ConfigFile)) || exists(filepath.Join(dir, LegacyConfigFile)) {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("no " + ConfigFile + " here or in any folder above (duet new <name> starts a project)")
		}
		dir = parent
	}
}

// Overlay is sources an editor has open, by absolute path: read instead of
// what's on disk, which they may not have been saved to yet.
type Overlay map[string]string

func (o Overlay) read(path string) (string, error) {
	if abs, err := filepath.Abs(path); err == nil {
		if source, ok := o[abs]; ok {
			return strings.ReplaceAll(source, "\r\n", "\n"), nil
		}
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	// Positions are counted in the source as written; Windows line endings
	// would shift every one after them.
	return strings.ReplaceAll(string(raw), "\r\n", "\n"), nil
}

func sources(dir, sub string) ([]string, error) {
	entries, err := os.ReadDir(filepath.Join(dir, sub))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var names []string
	seen := map[string]string{}
	for _, e := range entries {
		if e.IsDir() || !IsSource(e.Name()) {
			continue
		}
		name := strings.TrimSuffix(strings.TrimSuffix(e.Name(), Ext), LegacyExt)
		if other, ok := seen[name]; ok {
			return nil, fmt.Errorf("%s/%s and %s/%s are the same source: keep the .duet one (duet migrate renames .flx)", sub, other, sub, e.Name())
		}
		seen[name] = e.Name()
		names = append(names, name)
	}
	sort.Strings(names)
	return names, nil
}

// Load reads the project in dir.
func Load(dir string) (*Loaded, error) { return LoadWith(dir, nil) }

// LoadWith reads the project in dir, the overlay's sources in place of
// those files on disk.
func LoadWith(dir string, overlay Overlay) (*Loaded, error) {
	read := overlay.read
	configPath := ConfigIn(dir)
	configName := filepath.Base(configPath) // what problems name: duet.json, or a Flux project's flux.json
	raw, err := os.ReadFile(configPath)
	if err != nil {
		return nil, err
	}
	var config Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return nil, fmt.Errorf("%s: %w", configName, err)
	}
	if config.Name == "" {
		config.Name = filepath.Base(dir)
	}
	loaded := &Loaded{Dir: dir, Config: config, Problems: map[string][]pagedata.Problem{}}
	if loaded.Packages, err = loadPackages(dir, config); err != nil {
		return nil, err
	}
	var clashes []Clash
	addClashes := func(found []Clash) { clashes = append(clashes, found...) }
	// The packages' triggers and actions: what every source is checked and built with.
	hooks, hookProblems := packageHooks(loaded.Packages)
	cdsl.SetProjectHooks(hooks)
	loaded.Hooks = hooks
	for _, problem := range hookProblems {
		addClashes([]Clash{{DocumentID: ConfigDocument, Message: problem}})
	}
	lets, letClashes := packageLets(loaded.Packages)
	loaded.packageLets = lets
	addClashes(letClashes)

	type page struct {
		ID         string            `json:"id"`
		Name       string            `json:"name"`
		Path       string            `json:"path"`
		Source     string            `json:"source"`
		Transition string            `json:"transition,omitempty"`
		Data       []pagedata.Import `json:"data,omitempty"`
		SEO        *pagedata.SEO     `json:"seo,omitempty"`
	}
	stored := map[string]any{
		"name":        config.Name,
		"description": config.Description,
		"source":      "",
		"shellSource": "",
	}
	if len(config.Theme) > 0 {
		theme, err := withDefaults(config.Theme)
		if err != nil {
			return nil, fmt.Errorf("%s: theme: %w", configName, err)
		}
		stored["config"] = theme
	}
	if store := config.Store(); store != "" {
		stored["storeId"] = store
	}
	// Its packages' settings (only the packages it uses): from .env
	// (NOTIFICATIONS_API_KEY), or duet.json's packageSettings, as they were kept before.
	env, _ := ReadEnv(dir)
	settings := map[string]map[string]string{}
	for _, pkg := range loaded.Packages {
		if _, used := config.Use[pkg.Name]; !used || pkg.Config.Package == nil {
			continue
		}
		values := map[string]string{}
		for key := range pkg.Config.Package.Settings {
			if value := env[PackageEnvName(pkg.Name, key)]; value != "" {
				values[key] = value
			} else if value := config.PackageSettings[pkg.Name][key]; value != "" {
				values[key] = value
			}
		}
		if len(values) > 0 {
			settings[pkg.Name] = values
		}
	}
	if len(settings) > 0 {
		stored["packageSettings"] = settings
	}
	// duet.json says site.url; the website compiler reads Studio's name for
	// it, site_url (its sitemap, robots.txt and canonical addresses).
	if len(config.Site) > 0 {
		var site map[string]any
		if err := json.Unmarshal(config.Site, &site); err != nil {
			return nil, fmt.Errorf("%s: site: is an object of settings", configName)
		}
		if url, ok := site["url"].(string); ok && url != "" {
			stored["siteUrl"] = url
			if _, given := site["site_url"]; !given {
				site["site_url"] = url
			}
		}
		raw, _ := json.Marshal(site)
		loaded.Config.Site = raw
	}

	// types.duet: the project's own types, read before the pages whose data
	// declares them (dish<Dish>), and what every source is checked with.
	typesFile := SourceIn(dir, cdsl.TypesFile)
	typesSource, typesErr := read(typesFile)
	if typesErr != nil {
		typesSource = ""
	}
	allTypes, typeClashes := packageTypes(typesSource, loaded.Packages)
	addClashes(typeClashes)
	types, typeProblems := cdsl.AnalyzeTypes(allTypes)
	cdsl.SetProjectTypes(types)
	if typesErr == nil {
		loaded.Files = append(loaded.Files, File{Path: relative(dir, typesFile), DocumentID: "types", Source: typesSource})
		for _, problem := range typeProblems {
			if problem.From >= js.Len(typesSource) {
				continue // a package's: checked where it's made
			}
			loaded.Problems["types"] = append(loaded.Problems["types"], pagedata.Problem{Message: problem.Message, From: problem.From, To: problem.To})
		}
	}

	pageIDs, err := sources(dir, "pages")
	if err != nil {
		return nil, err
	}
	var pages []page
	for _, id := range pageIDs {
		if !pageID.MatchString(id) || id == "shared-shell" {
			return nil, fmt.Errorf("pages/%s%s: a page's file name is its id: lowercase letters, digits and dashes, starting with a letter", id, Ext)
		}
		file := SourceIn(dir, "pages/"+id)
		source, err := read(file)
		if err != nil {
			return nil, err
		}
		fields := pageFields(source)
		p := page{ID: id, Name: fields.Name, Path: fields.Path, Source: source, Data: fields.Data, SEO: fields.SEO, Transition: config.Transitions[id]}
		if p.Name == "" {
			p.Name = id
		}
		if p.Path == "" {
			p.Path = "/" + id
			if id == "home" {
				p.Path = "/"
			}
		}
		pages = append(pages, p)
		loaded.Files = append(loaded.Files, File{Path: relative(dir, file), DocumentID: id, Source: source})
		if len(fields.Problems) > 0 {
			loaded.Problems[id] = fields.Problems
		}
	}

	components := map[string]string{}
	names, err := sources(dir, "components")
	if err != nil {
		return nil, err
	}
	for _, name := range names {
		if !componentName.MatchString(name) {
			return nil, fmt.Errorf("components/%s%s: a component's file name is its name: a capital letter, then letters and digits", name, Ext)
		}
		file := SourceIn(dir, "components/"+name)
		source, err := read(file)
		if err != nil {
			return nil, err
		}
		components[name] = source
		loaded.Files = append(loaded.Files, File{Path: relative(dir, file), DocumentID: "component:" + name, Source: source})
	}
	shellFile := SourceIn(dir, "shell")
	if source, err := read(shellFile); err == nil {
		stored["shellSource"] = source
		loaded.Files = append(loaded.Files, File{Path: relative(dir, shellFile), DocumentID: "shared-shell", Source: source})
	}
	// custom/: the project's own widgets (Custom(name:)), a React component
	// (<Name>.tsx) for the website and a Flutter widget (<Name>.dart) for the apps.
	web, apps := map[string]string{}, map[string]string{}
	_, hasCustom := os.Stat(filepath.Join(dir, "custom"))
	if entries, err := os.ReadDir(filepath.Join(dir, "custom")); err == nil {
		for _, entry := range entries {
			name := entry.Name()
			ext := filepath.Ext(name)
			if entry.IsDir() || (ext != ".tsx" && ext != ".dart") {
				continue
			}
			source, err := read(filepath.Join(dir, "custom", name))
			if err != nil {
				return nil, err
			}
			if ext == ".tsx" {
				web[strings.TrimSuffix(name, ext)] = source
			} else {
				apps[strings.TrimSuffix(name, ext)] = source
			}
		}
	}
	npm, pub := map[string]string{}, map[string]string{}
	for name, version := range config.Packages.NPM {
		npm[name] = version
	}
	for name, version := range config.Packages.Pub {
		pub[name] = version
	}
	addClashes(mergePackages(loaded.Packages, components, web, apps, npm, pub))
	if len(components) > 0 {
		stored["componentSources"] = components
	}
	if hasCustom == nil || len(web)+len(apps) > 0 {
		stored["customWeb"], stored["customDart"] = web, apps
	}
	if len(npm) > 0 {
		stored["npmPackages"] = npm
	}
	if len(pub) > 0 {
		stored["pubPackages"] = pub
	}
	// messages/<language>.json: what t("key") says in each language.
	if entries, err := os.ReadDir(filepath.Join(dir, "messages")); err == nil {
		var parts []string
		for _, entry := range entries {
			name := entry.Name()
			if entry.IsDir() || filepath.Ext(name) != ".json" {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(dir, "messages", name))
			if err != nil {
				return nil, err
			}
			var table map[string]json.RawMessage
			if err := json.Unmarshal(raw, &table); err != nil {
				return nil, fmt.Errorf("messages/%s: %w", name, err)
			}
			language, _ := json.Marshal(strings.TrimSuffix(name, ".json"))
			parts = append(parts, string(language)+":"+string(raw))
		}
		if len(parts) > 0 {
			stored["messages"] = json.RawMessage("{" + strings.Join(parts, ",") + "}")
		}
	}
	if config.Language != "" {
		stored["defaultLanguage"] = config.Language
	}
	if config.Providers.Auth != nil {
		stored["auth"] = config.Providers.Auth
	}
	// lib.duet: a Let(...) block every page and component can read.
	libFile := SourceIn(dir, "lib")
	lib, libErr := read(libFile)
	if libErr == nil {
		loaded.Files = append(loaded.Files, File{Path: relative(dir, libFile), DocumentID: "lib", Source: lib})
	}
	lib, libClashes := withPackageLib(lib, loaded.packageLets)
	addClashes(libClashes)
	if lib != "" {
		stored["libSource"] = lib
	}
	mainFile := SourceIn(dir, "main")
	main, mainErr := read(mainFile)
	switch {
	case len(pages) > 0:
		if mainErr == nil {
			return nil, errors.New("main" + Ext + " is a single-component project's source; this project has pages/: move it into pages/ or components/")
		}
		stored["pages"] = pages
		entry := config.Entry
		if entry == "" {
			entry = pages[0].ID
			for _, p := range pages {
				if p.ID == "home" {
					entry = "home"
				}
			}
		}
		stored["entryPageId"] = entry
	case mainErr == nil:
		stored["source"] = main
		loaded.Files = append(loaded.Files, File{Path: relative(dir, mainFile), DocumentID: "", Source: main})
	default:
		return nil, errors.New("nothing to build: add pages/<id>" + Ext + " (an app or a website) or main" + Ext + " (one component)")
	}

	raw, err = json.Marshal(stored)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &loaded.Project); err != nil {
		return nil, err
	}
	for _, page := range loaded.Project.Pages {
		loaded.readDataFiles(page.ID)
	}
	// A name the project and a package both give: a problem of the
	// project's file that gives it (or duet.json's), there to be fixed.
	for _, c := range clashes {
		from, to := 0, 0
		if file := loaded.FileFor(c.DocumentID); file != nil {
			from, to = clashAt(file.Source, c.Find)
		} else if c.DocumentID == ConfigDocument {
			if raw, err := os.ReadFile(configPath); err == nil {
				from, to = clashAt(strings.ReplaceAll(string(raw), "\r\n", "\n"), c.Find)
			}
		}
		if loaded.clashed == nil {
			loaded.clashed = map[string]bool{}
		}
		loaded.clashed[c.DocumentID] = true
		if loaded.clashes == nil {
			loaded.clashes = map[string]bool{}
		}
		loaded.clashes[c.DocumentID+"\x00"+c.Message] = true
		loaded.Problems[c.DocumentID] = append(loaded.Problems[c.DocumentID], pagedata.Problem{Message: c.Message, From: from, To: to})
	}
	return loaded, nil
}

// readDataFiles reads the data files a page imports (File(path: …)) into
// its imports, each one's JSON as it is on disk; one that's missing, too
// large or not JSON is a problem of the page's.
func (l *Loaded) readDataFiles(pageID string) {
	for i := range l.Project.Pages {
		page := &l.Project.Pages[i]
		if page.ID != pageID {
			continue
		}
		for j := range page.Data {
			imp := &page.Data[j]
			if imp.Source != "file" {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(l.Dir, filepath.FromSlash(imp.File)))
			switch {
			case err != nil:
				l.Problems[pageID] = append(l.Problems[pageID], pagedata.Problem{Message: imp.Name + " reads " + imp.File + ", which isn't there: add it to the project."})
			case len(raw) > pagedata.MaxDataFileBytes:
				l.Problems[pageID] = append(l.Problems[pageID], pagedata.Problem{Message: imp.File + " is larger than 1 MB: a data file is built into the site."})
			case !json.Valid(raw):
				l.Problems[pageID] = append(l.Problems[pageID], pagedata.Problem{Message: imp.File + " isn't valid JSON."})
			default:
				imp.Value = raw
			}
		}
	}
}

// defaultTheme is Studio's defaultStudioConfig (projectConfig.ts).
const defaultTheme = `{"colors":{},"spacing":{},"radii":{},"fontSizes":{},"iconSizes":{},"iconLibrary":"material"}`

// withDefaults is a theme with what it leaves out taken from Studio's
// defaults, so duet.json says only what it changes. Token groups (colors,
// spacing…) merge key by key.
func withDefaults(theme json.RawMessage) (map[string]any, error) {
	var base, given map[string]any
	if err := json.Unmarshal([]byte(defaultTheme), &base); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(theme, &given); err != nil {
		return nil, errors.New("is an object of settings")
	}
	for key, value := range given {
		into, isGroup := base[key].(map[string]any)
		group, givenGroup := value.(map[string]any)
		if isGroup && givenGroup {
			for name, v := range group {
				into[name] = v
			}
			continue
		}
		base[key] = value
	}
	return base, nil
}

// Position is a 1-based line and column (in characters) of a UTF-16 offset.
func Position(source string, offset int) (line, column int) {
	line, column = 1, 1
	units := 0
	for _, r := range source {
		if units >= offset {
			break
		}
		if r == '\n' {
			line, column = line+1, 1
		} else {
			column++
		}
		if r >= 0x10000 {
			units += 2
		} else {
			units++
		}
	}
	return line, column
}

// Offset is the UTF-16 offset of a 0-based line and UTF-16 character (LSP positions).
func Offset(source string, line, character int) int {
	units, l, c := 0, 0, 0
	for _, r := range source {
		if l == line && c >= character {
			return units
		}
		w := 1
		if r >= 0x10000 {
			w = 2
		}
		if r == '\n' {
			if l == line {
				return units
			}
			l, c = l+1, 0
		} else if l == line {
			c += w
		}
		units += w
	}
	return units
}

// fieldsCache is each page source's fields (route, data, SEO), read once per
// text: duet dev loads the project on every edit, most pages as they were.
// Read only, never changed: they're serialized as they are.
var fieldsCache = struct {
	sync.Mutex
	bySource map[string]pagedata.Fields
}{bySource: map[string]pagedata.Fields{}}

func pageFields(source string) pagedata.Fields {
	fieldsCache.Lock()
	defer fieldsCache.Unlock()
	if fields, ok := fieldsCache.bySource[source]; ok {
		return fields
	}
	if len(fieldsCache.bySource) > 1000 {
		fieldsCache.bySource = map[string]pagedata.Fields{}
	}
	fields := pagedata.FromSource(source)
	fieldsCache.bySource[source] = fields
	return fields
}
