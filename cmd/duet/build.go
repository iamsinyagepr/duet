package main

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet"
	"github.com/iamsinyagepr/duet/project"
	"github.com/iamsinyagepr/duet/web"
)

// marker is the file duet leaves in an output folder: a folder without it
// isn't duet's to clear.
const marker = ".duet-output"

// outFile is one generated file, by its path inside the output.
type outFile struct {
	Path    string
	Content string
}

// compile is the project's files for a target, or why it can't build.
func compile(loaded *project.Loaded, target string) ([]outFile, []diagnostic, error) {
	return compileWith(loaded, target, duet.WebOptions{})
}

// publicFiles are the project's public/ folder (images, a favicon), served
// as they are by the website: public/uploads/x.png at /uploads/x.png.
func publicFiles(root string) ([]outFile, error) {
	var files []outFile
	dir := filepath.Join(root, "public")
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return filepath.SkipAll
			}
			return err
		}
		if d.IsDir() {
			return nil
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(dir, path)
		files = append(files, outFile{"public/" + filepath.ToSlash(rel), string(raw)})
		return nil
	})
	return files, err
}

// compileWith is compile with a dev build's website options.
func compileWith(loaded *project.Loaded, target string, options duet.WebOptions) ([]outFile, []diagnostic, error) {
	diagnostics := diagnose(loaded)
	for _, d := range diagnostics {
		if d.Severity == "error" {
			return nil, diagnostics, nil
		}
	}
	var files []outFile
	switch target {
	case "web":
		result, ok := duet.CompileWebWith(loaded.Project, loaded.Config.API(), siteSettings(loaded), options)
		if !ok {
			return nil, diagnostics, errNoPages
		}
		site, err := siteFiles(loaded, result)
		if err != nil {
			return nil, diagnostics, err
		}
		files = site
	case "flutter":
		result := duet.Compile(loaded.Project, loaded.Config.API())
		for _, f := range result.Files {
			files = append(files, outFile{f.Name, f.Content})
		}
		withPictures, err := withPublicPictures(loaded, files)
		if err != nil {
			return nil, diagnostics, err
		}
		files = withPictures
	default:
		return nil, nil, fmt.Errorf("unknown target %q: web or flutter", target)
	}
	return files, diagnostics, nil
}

var errNoPages = errors.New("a website needs pages: add pages/<id>" + project.Ext + " (a single main" + project.Ext + " builds with --target flutter)")

// compileDev is compileWith for one of duet dev's rebuilds: the website
// compiled once, its own diagnostics (with the project's) deciding whether
// it's written. The full check, the Flutter app's compile with it, isn't
// on the way to the page (duet dev reports it after).
//
// With clashing, a build whose only errors are names a package gives too
// is made anyway (the project's own are used): duet dev's first build, so
// the editor opens on the clash to fix it, not on nothing.
func compileDev(loaded *project.Loaded, options duet.WebOptions, clashing bool) ([]outFile, []diagnostic, error) {
	result, ok := duet.CompileWebWith(loaded.Project, loaded.Config.API(), siteSettings(loaded), options)
	if !ok {
		return nil, newFindings(loaded).sorted(), errNoPages
	}
	diagnostics := diagnoseWeb(loaded, result.Diagnostics)
	for _, d := range diagnostics {
		if d.Severity == "error" && !(clashing && d.Code == "package") {
			return nil, diagnostics, nil
		}
	}
	files, err := siteFiles(loaded, result)
	return files, diagnostics, err
}

// siteFiles is a website compile's files and the project's public ones
// (what the compiler writes, robots.txt and sitemap.xml, wins).
func siteFiles(loaded *project.Loaded, result web.Result) ([]outFile, error) {
	var files []outFile
	generated := map[string]bool{}
	for _, f := range result.Files {
		files = append(files, outFile{f.Path, f.Content})
		generated[f.Path] = true
	}
	// The project's icon, made into the site's (appicon): over public/'s own.
	for _, f := range webIcons(loaded) {
		files = append(files, f)
		generated[f.Path] = true
	}
	public, err := publicFiles(loaded.Dir)
	if err != nil {
		return nil, err
	}
	// Its packages' public files too (a notifications package's service
	// worker): the project's own first, so one of the same name wins.
	for _, pkg := range loaded.Packages {
		own, err := publicFiles(pkg.Dir)
		if err != nil {
			return nil, err
		}
		public = append(public, own...)
	}
	for _, f := range public {
		if !generated[f.Path] {
			files = append(files, f)
			generated[f.Path] = true
		}
	}
	return files, nil
}

// defaultTarget is web for a project with pages, flutter for one component.
func defaultTarget(loaded *project.Loaded) string {
	if len(loaded.Project.Pages) > 0 {
		return "web"
	}
	return "flutter"
}

func runBuild(args []string) error {
	flags := flag.NewFlagSet("build", flag.ExitOnError)
	target := flags.String("target", "", "web (a React website) or flutter (a Flutter app); default web for a project with pages")
	out := flags.String("out", "", "the output folder (default dist/<target>)")
	flags.Parse(flagsAnywhere(args))
	dir := "."
	if flags.NArg() > 0 {
		dir = flags.Arg(0)
	}
	loaded, err := load(dir)
	if err != nil {
		return err
	}
	if *target == "" {
		*target = defaultTarget(loaded)
	}
	if *out == "" {
		*out = filepath.Join(loaded.Dir, "dist", *target)
	}
	files, diagnostics, err := compile(loaded, *target)
	if err != nil {
		return err
	}
	if errors := report(os.Stderr, loaded, diagnostics); files == nil {
		fmt.Fprintf(os.Stderr, "not built: %d %s\n", errors, plural(errors, "error", "errors"))
		return checkFailed{errors}
	}
	written, err := writeOutput(*out, files)
	if err != nil {
		return err
	}
	rel := *out
	if wd, err := os.Getwd(); err == nil {
		if r, err := filepath.Rel(wd, *out); err == nil {
			rel = r
		}
	}
	fmt.Printf("built %s → %s (%d files, %d changed)\n", *target, rel, len(files), written)
	switch *target {
	case "web":
		fmt.Printf("  cd %s && npm install && npm run dev\n", rel)
	case "flutter":
		fmt.Printf("  cd %s && flutter pub get && flutter run\n", rel)
	}
	return nil
}

// writeOutput makes dir hold exactly files: each written only when it
// changed (a dev server reloads only what did), any other file of a former
// build removed. It never clears a folder duet didn't make.
func writeOutput(dir string, files []outFile) (int, error) {
	if entries, err := os.ReadDir(dir); err == nil && len(entries) > 0 {
		if _, err := os.Stat(filepath.Join(dir, marker)); err != nil {
			return 0, fmt.Errorf("%s isn't empty and isn't a duet build: choose another --out", dir)
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, err
	}
	keep := map[string]bool{marker: true}
	written := 0
	// What this process last wrote here (duet dev writes on every edit):
	// a file it wrote with the same text isn't read back to compare, and
	// the same set of files has no stale ones to look for.
	wrote := lastWrites.of(dir)
	// What files use is written before them: a dev server reloads each file
	// as it lands, and a page that arrives before the widget it now uses
	// (the site's first Image) renders with that widget undefined.
	ordered := append([]outFile(nil), files...)
	sort.SliceStable(ordered, func(i, j int) bool { return writeRank(ordered[i].Path) < writeRank(ordered[j].Path) })
	for _, f := range ordered {
		clean := filepath.FromSlash(f.Path)
		if filepath.IsAbs(clean) || strings.HasPrefix(filepath.Clean(clean), "..") {
			return written, fmt.Errorf("the compiler gave a path outside the output: %s", f.Path)
		}
		keep[filepath.ToSlash(filepath.Clean(clean))] = true
		path := filepath.Join(dir, clean)
		sum := sha256.Sum256([]byte(f.Content))
		if known, ok := wrote[f.Path]; ok && known == sum {
			continue
		}
		if old, err := os.ReadFile(path); err == nil && bytes.Equal(old, []byte(f.Content)) {
			wrote[f.Path] = sum
			continue
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return written, err
		}
		if err := os.WriteFile(path, []byte(f.Content), 0o644); err != nil {
			return written, err
		}
		wrote[f.Path] = sum
		written++
	}
	paths := make([]string, 0, len(keep))
	for path := range keep {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	set := strings.Join(paths, "\n")
	if lastWrites.sameSet(dir, set) {
		return written, nil
	}
	// What the generated project makes for itself is its own: its packages,
	// its build output, Flutter's and Vite's caches.
	// And what a host's CLI keeps there (Deploy): .vercel holds the project it's linked to.
	own := map[string]bool{"node_modules": true, "dist": true, ".output": true, ".dart_tool": true, "build": true, ".tanstack": true, ".vinxi": true, ".vercel": true, ".wrangler": true}
	var stale []string
	filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || path == dir {
			return nil
		}
		rel, _ := filepath.Rel(dir, path)
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if own[d.Name()] && !strings.Contains(rel, "/") {
				return filepath.SkipDir
			}
			return nil
		}
		if !keep[rel] && !generatedByTools(rel) {
			stale = append(stale, path)
		}
		return nil
	})
	sort.Strings(stale)
	for _, path := range stale {
		os.Remove(path)
	}
	os.WriteFile(filepath.Join(dir, marker), []byte("Made by duet build: it may replace anything here.\n"), 0o644)
	lastWrites.setSet(dir, set)
	return written, nil
}

// lastWrites is what writeOutput last wrote in each folder, in this process:
// each file's hash, and the set of files.
var lastWrites = writes{files: map[string]map[string][32]byte{}, sets: map[string]string{}}

type writes struct {
	mu    sync.Mutex
	files map[string]map[string][32]byte
	sets  map[string]string
}

func (w *writes) of(dir string) map[string][32]byte {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.files[dir] == nil {
		w.files[dir] = map[string][32]byte{}
	}
	return w.files[dir]
}

func (w *writes) sameSet(dir, set string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.sets[dir] == set
}

func (w *writes) setSet(dir, set string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.sets[dir] = set
}

// writeRank orders a build's files so each lands after what it uses: the
// runtime and shared code, then components, then pages, then the routes
// that load them.
func writeRank(path string) int {
	switch {
	case path == "vite.config.ts":
		// Last: a dev server restarts when it changes (a new page's route),
		// and finds the files it routes to already there.
		return 4
	case strings.HasPrefix(path, "src/routes/"), path == "src/router.tsx":
		return 3
	case strings.HasPrefix(path, "src/pages/"), strings.HasPrefix(path, "lib/pages/"):
		return 2
	case strings.HasPrefix(path, "src/components/"), strings.HasPrefix(path, "lib/components/"):
		return 1
	}
	return 0
}

// generatedByTools are files the generated project's own tools write.
func generatedByTools(rel string) bool {
	switch rel {
	case "package-lock.json", "pubspec.lock", "src/routeTree.gen.ts", ".flutter-plugins", ".flutter-plugins-dependencies", ".metadata":
		return true
	}
	return strings.HasPrefix(rel, ".idea/") || strings.HasPrefix(rel, "android/") || strings.HasPrefix(rel, "ios/") ||
		strings.HasPrefix(rel, "web/") || strings.HasPrefix(rel, "windows/") || strings.HasPrefix(rel, "macos/") || strings.HasPrefix(rel, "linux/")
}
