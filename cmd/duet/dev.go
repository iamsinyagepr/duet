package main

import (
	"crypto/sha256"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/iamsinyagepr/duet"
	"github.com/iamsinyagepr/duet/project"
	"github.com/iamsinyagepr/duet/web"
)

// runDev builds the website into .duet/web, installs its packages, runs its
// dev server and rebuilds as sources change: only changed files are
// written, so Vite reloads just what changed.
func runDev(args []string) error {
	flags := flag.NewFlagSet("dev", flag.ExitOnError)
	port := flags.Int("port", 5173, "the dev server's port")
	noEditor := flags.Bool("no-editor", false, "serve the site without the editor over it")
	// duet code's: the page to open in the browser once it's served (a path and query).
	openAt := flags.String("open-at", "", "open this path in the browser once the site is served")
	flags.Parse(flagsAnywhere(args))
	dir := "."
	if flags.NArg() > 0 {
		dir = flags.Arg(0)
	}
	root, err := project.Find(dir)
	if err != nil {
		return err
	}
	out := filepath.Join(root, ".duet", "web")
	if err := ensureIgnored(root); err != nil {
		return err
	}

	// The editor over the page (cmd/duet/editor.go): its own server, beside
	// the site's, the page marked so it can find each widget's source.
	var edit *editor
	options := duet.WebOptions{}
	if !*noEditor {
		edit = newEditor(root, *port)
		overlay, err := edit.listen(*port + 1000)
		if err != nil {
			return fmt.Errorf("starting the editor: %w", err)
		}
		options = duet.WebOptions{Marks: true, OverlayURL: overlay}
	}
	// Icons by any name their package has: checked against what the site installed.
	options.Icons = web.InstalledIcons(filepath.Join(out, "node_modules"))

	// The full check, once the edits pause: 3s after the latest build (its
	// Flutter compile takes the machine for a second, which would slow the
	// next edit's rebuild and Vite's reload). A newer build makes it moot.
	var checking sync.Mutex
	var builds atomic.Int64
	checkLater := func(loaded *project.Loaded) {
		build := builds.Add(1)
		go func() {
			time.Sleep(3 * time.Second)
			if builds.Load() != build {
				return
			}
			diagnostics := diagnose(loaded)
			checking.Lock()
			defer checking.Unlock()
			if builds.Load() == build {
				report(os.Stderr, loaded, diagnostics)
				if edit != nil {
					// The editor's problems, now the full check's.
					edit.setDiagnostics(diagnostics)
					edit.changed()
				}
			}
		}()
	}

	// Whether the site's dev server is up: until it is, there's no one to push to.
	serving := false
	// given is the project as the editor's save left it (project.Patched),
	// compiled without reading every file again; nil loads it.
	onSandbox := false
	build := func(given *project.Loaded) bool {
		started := time.Now()
		// The editor learns whether the page on screen is this build or the
		// last one that worked (a source with an error keeps it there).
		failed := func(loaded *project.Loaded, diagnostics []diagnostic, err error) bool {
			builds.Add(1) // an earlier build's check is moot now
			if edit != nil {
				edit.buildFailed(loaded, diagnostics, err)
			}
			return false
		}
		loaded := given
		if loaded == nil {
			var err error
			loaded, err = project.Load(root)
			if err != nil {
				fmt.Fprintln(os.Stderr, "duet:", err)
				return failed(nil, nil, err)
			}
		}
		// No API address in duet.json: Tenant.… data is the sandbox's. Said
		// once, and again only if that changes.
		if sandbox := loaded.Config.UsesSandbox(); sandbox != onSandbox {
			onSandbox = sandbox
			if sandbox {
				fmt.Printf("duet: no API address in duet.json (providers.upskale.api): Tenant data comes from the sandbox, %s\n", loaded.Config.API())
			}
		}
		// The website alone, compiled once: the page updates as soon as it's
		// written. The full check (the Flutter app's compile, the slow part)
		// is reported just after, as duet check reports it.
		// Nothing built yet: a clash with a package needn't stop the first
		// build (compileDev); it's still a failure the editor opens on.
		first := !built(out)
		files, diagnostics, err := compileDev(loaded, options, first)
		if edit != nil {
			edit.setDiagnostics(diagnostics)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "duet:", err)
			return failed(loaded, diagnostics, err)
		}
		if files == nil {
			report(os.Stderr, loaded, diagnostics)
			fmt.Fprintln(os.Stderr, "duet: not rebuilt: fix the errors above (the page keeps its last build)")
			return failed(loaded, diagnostics, nil)
		}
		if edit != nil {
			// The editor first learns what the page is now built from, then
			// the page gets it at once (hot.go), before it's written.
			edit.builtFrom(loaded)
			edit.changed()
			if serving {
				pushHot(*port, edit.token, out, files)
			}
		}
		changed, err := writeOutput(out, files)
		if err != nil {
			fmt.Fprintln(os.Stderr, "duet:", err)
			return failed(loaded, nil, err)
		}
		if first && hasErrors(diagnostics) {
			report(os.Stderr, loaded, diagnostics)
			fmt.Fprintln(os.Stderr, "duet: built with the project's own of each name above; fix them to go on")
			return failed(loaded, diagnostics, nil)
		}
		if edit != nil {
			edit.builtFrom(loaded)
		}
		if changed > 0 && edit != nil {
			// The app on a phone, if it's running, reloads too.
			edit.mobileRebuilt()
		}
		if changed > 0 {
			fmt.Printf("duet: rebuilt (%d %s changed) in %dms\n", changed, plural(changed, "file", "files"), time.Since(started).Milliseconds())
		}
		checkLater(loaded)
		return true
	}

	if !build(nil) {
		if !built(out) {
			return errors.New("the first build failed; fix the errors and run duet dev again")
		}
	}
	if err := install(out); err != nil {
		return err
	}

	server := npm(out, "run", "dev", "--", "--port", strconv.Itoa(*port), "--strictPort")
	if edit != nil {
		// duet-hot's token (hot.go): only duet dev can push to the page.
		server.Env = append(os.Environ(), "DUET_HOT_TOKEN="+edit.token)
	} else {
		server.Env = os.Environ()
	}
	// The project's .env, as the site's secrets (SECRET_<NAME>).
	secrets := siteSecrets(root)
	for name, value := range secrets {
		server.Env = append(server.Env, name+"="+value)
	}
	server.Stdout, server.Stderr = os.Stdout, os.Stderr
	if err := server.Start(); err != nil {
		return fmt.Errorf("starting the dev server: %w", err)
	}
	fmt.Printf("duet: serving on http://localhost:%d, watching %s\n", *port, root)
	serving = true
	if *openAt != "" {
		go openWhenServed(fmt.Sprintf("http://localhost:%d", *port), *openAt)
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	exited := make(chan error, 1)
	go func() { exited <- server.Wait() }()

	last := snapshot(root)
	// patched is a save from the editor, compiled from the project it left
	// (nil: whatever's on disk, when it's changed).
	rebuild := func(patched *project.Loaded, path string) {
		if patched == nil {
			now := snapshot(root)
			if maps.Equal(now, last) {
				return
			}
			envFile := project.EnvFile(root)
			if edit != nil && now[envFile] != last[envFile] {
				secrets = pushSecrets(*port, edit.token, root, secrets)
			}
			last = now
		} else {
			// Its file is as the build saw it: the next look doesn't build it
			// again (any other file changed meanwhile still is).
			full := filepath.Join(root, filepath.FromSlash(path))
			if info, err := os.Stat(full); err == nil {
				last[full] = stamp(info)
			}
		}
		before := hashFile(filepath.Join(out, "package.json"))
		// A build that worked has told the editor already; one that failed, now.
		if !build(patched) && edit != nil {
			edit.changed()
		}
		if hashFile(filepath.Join(out, "package.json")) != before {
			// A widget that needs a new package (a map, an animation).
			if err := install(out); err != nil {
				fmt.Fprintln(os.Stderr, "duet:", err)
			}
		}
	}
	// A file the overlay saved is rebuilt at once; one saved anywhere else
	// (an editor) at the next look, every 300ms.
	var saved chan struct{}
	var patches chan patch
	if edit != nil {
		saved = edit.saved
		patches = edit.patches
	}
	tick := time.NewTicker(300 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-stop:
			if server.Process != nil {
				server.Process.Kill()
			}
			if edit != nil {
				edit.stopMobile()
			}
			return nil
		case err := <-exited:
			if err != nil {
				return fmt.Errorf("the dev server stopped: %w", err)
			}
			return nil
		case <-saved:
			rebuild(nil, "")
		case next := <-patches:
			rebuild(next.loaded, next.path)
		case <-tick.C:
			// Not while a save from the editor waits: its build comes first.
			if len(patches) == 0 {
				rebuild(nil, "")
			}
		}
	}
}

// stamp is a file's size and time, as snapshot keeps them.
func stamp(info fs.FileInfo) string {
	return fmt.Sprintf("%d|%d", info.Size(), info.ModTime().UnixNano())
}

// snapshot is a fingerprint of the project's sources: each .duet and
// duet.json, by path, with its size and time.
func snapshot(root string) map[string]string {
	seen := map[string]string{}
	filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			switch d.Name() {
			case ".duet", ".flux", "dist", "node_modules", ".git": // .flux: a Flux project's, before duet migrate
				return filepath.SkipDir
			}
			return nil
		}
		if isProjectFile(root, path) {
			if info, err := d.Info(); err == nil {
				seen[path] = stamp(info)
			}
		}
		return nil
	})
	return seen
}

// isProjectFile is whether a file (outside .duet, dist, node_modules and
// .git) is one of the project's: its sources and config, public/, its own
// widgets' code (custom/), messages, data files, packages, and its .env.
func isProjectFile(root, path string) bool {
	under := func(dir string) bool {
		return strings.HasPrefix(path, filepath.Join(root, dir)+string(filepath.Separator))
	}
	return project.IsSource(path) || project.IsConfig(filepath.Base(path)) ||
		under("public") || under("custom") || under("messages") ||
		under("data") || // data files (File(path: …))
		under(project.PackagesDir) || // its packages' (duet install)
		path == project.EnvFile(root) // its packages' settings, its site's secrets
}

func hashFile(path string) string {
	raw, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(raw)
	return string(sum[:])
}

func npm(dir string, args ...string) *exec.Cmd {
	cmd := exec.Command("npm", args...)
	cmd.Dir = dir
	return cmd
}

// install runs npm install in the build when its packages aren't there yet,
// or have changed since they were installed.
func install(dir string) error {
	stamp := filepath.Join(dir, "node_modules", ".duet-installed")
	want := hashFile(filepath.Join(dir, "package.json"))
	if had, err := os.ReadFile(stamp); err == nil && string(had) == want {
		return nil
	}
	if _, err := exec.LookPath("npm"); err != nil {
		return errors.New("duet dev runs the website with Node.js: install it from https://nodejs.org (npm comes with it)")
	}
	fmt.Println("duet: installing the website's packages (npm install)…")
	cmd := npm(dir, "install", "--no-audit", "--no-fund")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("npm install: %w", err)
	}
	return os.WriteFile(stamp, []byte(want), 0o644)
}

// ensureIgnored keeps .duet/, dist/ and .env (its secrets) out of the project's git.
func ensureIgnored(root string) error {
	path := filepath.Join(root, ".gitignore")
	raw, _ := os.ReadFile(path)
	text := string(raw)
	var add []string
	for _, line := range []string{".duet/", "dist/", ".env"} {
		if !strings.Contains(text, line) {
			add = append(add, line)
		}
	}
	if len(add) == 0 {
		return nil
	}
	if text != "" && !strings.HasSuffix(text, "\n") {
		text += "\n"
	}
	return os.WriteFile(path, []byte(text+strings.Join(add, "\n")+"\n"), 0o644)
}

// openWhenServed opens base+at in the browser once the dev server answers
// (its first page compiles before it does), giving up after three minutes.
func openWhenServed(base, at string) {
	client := http.Client{Timeout: 90 * time.Second}
	for deadline := time.Now().Add(3 * time.Minute); time.Now().Before(deadline); time.Sleep(500 * time.Millisecond) {
		response, err := client.Get(base + "/")
		if err != nil {
			continue
		}
		response.Body.Close()
		if err := openBrowser(base + at); err != nil {
			fmt.Fprintln(os.Stderr, "duet:", err)
		}
		return
	}
	fmt.Fprintf(os.Stderr, "duet: the site didn't answer in time: open %s%s\n", base, at)
}

// built is whether duet dev has built the website before (its output has
// a package.json).
func built(out string) bool {
	_, err := os.Stat(filepath.Join(out, "package.json"))
	return err == nil
}

func hasErrors(diagnostics []diagnostic) bool {
	for _, d := range diagnostics {
		if d.Severity == "error" {
			return true
		}
	}
	return false
}
