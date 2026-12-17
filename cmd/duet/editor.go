package main

import (
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet/config"
	"github.com/iamsinyagepr/duet/docs"
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/project"
)

// The editor duet dev puts over the site it serves (editor/, built into
// overlay/overlay.js): Studio's context menu and properties panel, editing
// the project's .duet files through this server.
//
//go:embed overlay/overlay.js
var overlayScript []byte

// overlayVersion names this build's overlay in its address, so the browser
// keeps it (and the code it compiled from it) until duet itself changes: it
// isn't parsed again for every page and every device's frame.
var overlayVersion = func() string {
	sum := sha256.Sum256(overlayScript)
	return hex.EncodeToString(sum[:6])
}()

// editor is duet dev's editing server: on 127.0.0.1 only, and every request
// carries the session's token (in the overlay's own address), so no other
// site open in the browser can read or write the project.
type editor struct {
	root    string
	token   string
	origins map[string]bool // the dev site's, the only one the overlay runs on
	mu      sync.Mutex
	clients map[chan struct{}]bool
	// built is each source as the page was last built from it (its marks
	// point into these), and failing the errors that stopped the latest
	// build: while there are any, the page shows that last build.
	built   map[string]string
	failing []editorProblem
	// saved is nudged when the overlay writes a file, so duet dev rebuilds
	// at once rather than at its next look at the sources.
	saved chan struct{}
	// claude is the editor's Claude: one reply at a time, and who hears it (claude.go).
	claude claudeSession
	// paths is each document's file, as the last build found them: a save
	// writes straight there, without loading the whole project first.
	paths map[string]string
	// loaded is the project as the last build read it, and patches the
	// saves made here, each that project with the one file changed
	// (project.Patched): duet dev compiles them without reading every file.
	loaded  *project.Loaded
	patches chan patch
	// diagnostics are the latest the dev loop found: the website compile's
	// on each rebuild, then the full check's. The project the overlay reads
	// carries these, rather than checking everything again on each read.
	diagnostics []diagnostic
	diagnosed   bool
	// sitePort is the dev server's, and lan the proxy that shares it on the network (lan.go).
	sitePort int
	lan      lanShare
	// mobile is the app running on a phone, if it is (mobile.go).
	mobile mobileRun
	// deploy is what Deploy is doing: installing a host's CLI, signing in, or deploying (deploy.go).
	deploy deployJob
}

// setDiagnostics keeps the dev loop's latest diagnostics for the overlay.
func (e *editor) setDiagnostics(diagnostics []diagnostic) {
	e.mu.Lock()
	e.diagnostics, e.diagnosed = diagnostics, true
	e.mu.Unlock()
}

// nudge asks for a rebuild now (one waiting is enough).
func (e *editor) nudge() {
	select {
	case e.saved <- struct{}{}:
	default:
	}
}

// editorProblem is an error that stops the build, where it is.
type editorProblem struct {
	Path    string `json:"path"`
	Line    int    `json:"line"`
	Column  int    `json:"column"`
	Message string `json:"message"`
	// From and To are where it is in the file (UTF-16), for the code
	// panel to open at; DocumentID is the file's, when it's a source.
	From       int    `json:"from"`
	To         int    `json:"to"`
	DocumentID string `json:"documentId,omitempty"`
}

// builtFrom records a build that succeeded: the sources the page now shows.
func (e *editor) builtFrom(loaded *project.Loaded) {
	built := map[string]string{}
	paths := map[string]string{}
	for _, f := range loaded.Files {
		built[f.DocumentID] = f.Source
		paths[f.DocumentID] = f.Path
	}
	e.mu.Lock()
	first := e.loaded == nil
	e.built, e.failing = built, nil
	e.paths = paths
	e.loaded = loaded
	e.mu.Unlock()
	// What changed since the last deploy, worked out now (the deployed
	// commit read from git, once): the bar asks as soon as the page is up.
	if first {
		go func() {
			if base := baseFor(e.root, ""); base != nil {
				deployChanges(e.root, base)
			}
		}()
	}
}

// patch is a save made here: the project with it (project.Patched), and
// the file it wrote (from the project's folder).
type patch struct {
	loaded *project.Loaded
	path   string
}

// patch hands duet dev a save's project to compile, in place of one it
// hasn't taken yet (each is made on the one before, so it has that too).
func (e *editor) patch(next patch) {
	for {
		select {
		case e.patches <- next:
			return
		default:
			select {
			case <-e.patches:
			default:
			}
		}
	}
}

// pathOf is where a document's source is, as the last build found it ("" when it doesn't know).
func (e *editor) pathOf(documentID string) string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.paths[documentID]
}

// buildFailed records a build stopped by errors: the page keeps the last one.
func (e *editor) buildFailed(loaded *project.Loaded, diagnostics []diagnostic, err error) {
	if loaded != nil {
		// The project as it now is, for the next save to patch.
		e.mu.Lock()
		e.loaded = loaded
		e.mu.Unlock()
	}
	var problems []editorProblem
	if err != nil {
		problems = append(problems, editorProblem{Path: filepath.Base(project.ConfigIn(e.root)), Message: err.Error()})
	}
	for _, d := range diagnostics {
		if d.Severity != "error" {
			continue
		}
		p := editorProblem{Path: d.File, Message: d.Message, From: d.From, To: d.To}
		if p.Path == "" {
			p.Path = filepath.Base(project.ConfigIn(e.root))
		}
		if loaded != nil {
			for _, f := range loaded.Files {
				if f.Path == d.File {
					p.Line, p.Column = project.Position(f.Source, d.From)
					p.DocumentID = f.DocumentID
				}
			}
		}
		problems = append(problems, p)
	}
	e.mu.Lock()
	e.failing = problems
	e.mu.Unlock()
}

func newEditor(root string, sitePort int) *editor {
	return &editor{
		root:     root,
		token:    sessionToken(root),
		sitePort: sitePort,
		origins: map[string]bool{
			fmt.Sprintf("http://localhost:%d", sitePort): true,
			fmt.Sprintf("http://127.0.0.1:%d", sitePort): true,
		},
		clients: map[chan struct{}]bool{},
		saved:   make(chan struct{}, 1),
		patches: make(chan patch, 1),
	}
}

// sessionToken is the editor's token, kept in .duet/ from one duet dev to
// the next: a page still showing the last build (while the project has an
// error) asks for the editor with it, and the editor is what fixes it.
func sessionToken(root string) string {
	file := filepath.Join(root, ".duet", "editor-token")
	if raw, err := os.ReadFile(file); err == nil {
		if token := strings.TrimSpace(string(raw)); len(token) == 32 {
			if _, err := hex.DecodeString(token); err == nil {
				return token
			}
		}
	}
	raw := make([]byte, 16)
	rand.Read(raw)
	token := hex.EncodeToString(raw)
	if os.MkdirAll(filepath.Dir(file), 0o755) == nil {
		_ = os.WriteFile(file, []byte(token+"\n"), 0o600)
	}
	return token
}

// listen starts the server, on port if it's free or the next one that is.
func (e *editor) listen(port int) (string, error) {
	var listener net.Listener
	var err error
	for try := 0; try < 20; try++ {
		listener, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port+try))
		if err == nil {
			break
		}
	}
	if err != nil {
		return "", err
	}
	go http.Serve(listener, e)
	return fmt.Sprintf("http://127.0.0.1:%d/__duet/overlay.js?t=%s&v=%s", listener.Addr().(*net.TCPAddr).Port, e.token, overlayVersion), nil
}

// changed tells every open overlay to read the project again.
func (e *editor) changed() {
	e.mu.Lock()
	defer e.mu.Unlock()
	for client := range e.clients {
		select {
		case client <- struct{}{}:
		default:
		}
	}
}

func (e *editor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if origin := r.Header.Get("Origin"); origin != "" {
		if !e.origins[origin] {
			http.Error(w, "not the dev site", http.StatusForbidden)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Duet-Token, X-Duet-Name")
		w.Header().Set("Access-Control-Allow-Methods", "GET, PUT, POST")
		w.Header().Set("Vary", "Origin")
	}
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	token := r.Header.Get("X-Duet-Token")
	if token == "" {
		token = r.URL.Query().Get("t")
	}
	if token != e.token {
		http.Error(w, "this isn't duet dev's session", http.StatusUnauthorized)
		return
	}
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/overlay.js":
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		// Its address carries its version (overlayVersion): kept until that changes.
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		w.Write(overlayScript)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/project":
		e.project(w)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/elsewhere":
		e.elsewhere(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/docs":
		// The guides (docs/), for the editor's Docs panel: asked for when it opens.
		pages, err := docs.Pages()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "private, max-age=3600")
		json.NewEncoder(w).Encode(pages)
	case r.Method == http.MethodPut && r.URL.Path == "/__duet/source":
		e.save(w, r)
	case r.Method == http.MethodPut && r.URL.Path == "/__duet/config":
		e.saveConfig(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/upload":
		e.upload(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/events":
		e.events(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/terminal":
		e.serveTerminal(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/file":
		e.createFile(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/lan":
		e.serveLAN(w)
	case r.URL.Path == "/__duet/assets" || strings.HasPrefix(r.URL.Path, "/__duet/assets/"):
		e.serveAssets(w, r)
	case r.URL.Path == "/__duet/packages" || strings.HasPrefix(r.URL.Path, "/__duet/packages/"):
		e.servePackages(w, r)
	case r.URL.Path == "/__duet/env":
		e.serveEnv(w, r)
	case r.URL.Path == "/__duet/git":
		e.serveGit(w, r)
	case r.URL.Path == "/__duet/deploy" || strings.HasPrefix(r.URL.Path, "/__duet/deploy/"):
		e.serveDeploy(w, r)
	case r.URL.Path == "/__duet/mobile" || strings.HasPrefix(r.URL.Path, "/__duet/mobile/"):
		e.serveMobile(w, r)
	case strings.HasPrefix(r.URL.Path, "/__duet/claude/"):
		e.serveClaude(w, r)
	default:
		http.NotFound(w, r)
	}
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

func problem(w http.ResponseWriter, status int, message string) {
	reply(w, status, map[string]string{"error": message})
}

type editorFile struct {
	Path       string `json:"path"`
	DocumentID string `json:"documentId"`
	Source     string `json:"source"`
	// Language: tsx or dart for a custom widget's code (custom:<file>), "" for Duet.
	Language string `json:"language,omitempty"`
}

// customPrefix starts a custom widget's file's documentId: custom:Confetti.tsx.
const customPrefix = "custom:"

// customName is a custom/ file's name the editor opens: a capitalised name, .tsx or .dart.
var customName = regexp.MustCompile(`^[A-Z][A-Za-z0-9_]{0,63}\.(tsx|dart)$`)

// customFiles are the project's custom widgets' code (custom/*.tsx, *.dart), as the editor edits them.
func customFiles(root string) []editorFile {
	entries, err := os.ReadDir(filepath.Join(root, "custom"))
	if err != nil {
		return nil
	}
	var files []editorFile
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !customName.MatchString(name) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(root, "custom", name))
		if err != nil || len(raw) > 256<<10 {
			continue
		}
		files = append(files, editorFile{"custom/" + name, customPrefix + name, strings.ReplaceAll(string(raw), "\r\n", "\n"), strings.TrimPrefix(filepath.Ext(name), ".")})
	}
	return files
}

type editorPage struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
}

type editorDiagnostic struct {
	Code     string `json:"code"`
	Severity string `json:"severity"`
	Message  string `json:"message"`
	From     int    `json:"from"`
	To       int    `json:"to"`
}

// project is the sources as they are on disk, the pages, the theme, and
// each source's problems.
func (e *editor) project(w http.ResponseWriter) {
	loaded, err := project.Load(e.root)
	if err != nil {
		problem(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	files := make([]editorFile, len(loaded.Files))
	byPath := map[string]string{}
	for i, f := range loaded.Files {
		files[i] = editorFile{Path: f.Path, DocumentID: f.DocumentID, Source: f.Source}
		byPath[f.Path] = f.DocumentID
	}
	files = append(files, customFiles(e.root)...)
	// The packages it uses: their components and types, for the editor's
	// completions (their files are theirs, never edited here).
	packages := make([]map[string]any, 0, len(loaded.Packages))
	for _, pkg := range loaded.Packages {
		version := ""
		if pkg.Config.Package != nil {
			version = pkg.Config.Package.Version
		}
		item := map[string]any{"name": pkg.Name, "version": version, "components": pkg.Components, "types": pkg.Types}
		for _, hooks := range loaded.Hooks {
			if hooks.Package == pkg.Name {
				item["module"], item["triggers"], item["actions"] = hooks.Module, hooks.Triggers, hooks.Actions
			}
		}
		packages = append(packages, item)
	}
	pages := make([]editorPage, len(loaded.Project.Pages))
	for i, p := range loaded.Project.Pages {
		pages[i] = editorPage{p.ID, p.Name, p.Path}
	}
	diagnostics := map[string][]editorDiagnostic{}
	e.mu.Lock()
	known, diagnosed := e.diagnostics, e.diagnosed
	e.mu.Unlock()
	if !diagnosed {
		known = diagnose(loaded)
	}
	for _, d := range known {
		if id, ok := byPath[d.File]; ok {
			diagnostics[id] = append(diagnostics[id], editorDiagnostic{d.Code, d.Severity, d.Message, d.From, d.To})
		}
	}
	e.mu.Lock()
	built, failing := e.built, e.failing
	e.mu.Unlock()
	if failing == nil {
		failing = []editorProblem{}
	}
	reply(w, http.StatusOK, map[string]any{
		"name":        loaded.Config.Name,
		"description": loaded.Config.Description,
		"files":       files,
		"pages":       pages,
		"dataFiles":   dataFiles(e.root),
		"packages":    packages,
		"config":      loaded.Project.Config,
		"diagnostics": diagnostics,
		// What the page on screen was built from, and what stops a new build.
		"built":   built,
		"failing": failing,
	})
}

// save writes an edited source, unless the file changed on disk since the
// edit was made (before), which is a conflict: nothing is written.
func (e *editor) save(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DocumentID string `json:"documentId"`
		Source     string `json:"source"`
		Before     string `json:"before"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		problem(w, http.StatusBadRequest, "expected {documentId, source, before}")
		return
	}
	// The document's file: as the last build found it, else from the project.
	rel := e.pathOf(body.DocumentID)
	if name, custom := strings.CutPrefix(body.DocumentID, customPrefix); custom {
		if !customName.MatchString(name) {
			problem(w, http.StatusBadRequest, "there's no custom file "+name)
			return
		}
		rel = "custom/" + name
	}
	if rel == "" {
		loaded, err := project.Load(e.root)
		if err != nil {
			problem(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		file := loaded.FileFor(body.DocumentID)
		if file == nil {
			problem(w, http.StatusNotFound, "there's no source "+body.DocumentID)
			return
		}
		rel = file.Path
	}
	full := filepath.Join(e.root, filepath.FromSlash(rel))
	raw, err := os.ReadFile(full)
	if err != nil {
		problem(w, http.StatusNotFound, "there's no source "+body.DocumentID)
		return
	}
	// As project.Load reads it: Windows line endings as Unix ones.
	if strings.ReplaceAll(string(raw), "\r\n", "\n") != body.Before {
		problem(w, http.StatusConflict, rel+" changed on disk since that edit was made")
		return
	}
	source := body.Source
	// A file written with Windows line endings keeps them.
	if strings.Contains(string(raw), "\r\n") {
		source = strings.ReplaceAll(source, "\n", "\r\n")
	}
	if err := os.WriteFile(full, []byte(source), 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	// Compiled from the project as the last build read it, this file changed;
	// else (a file it can't patch, no build yet) from disk.
	e.mu.Lock()
	var patched *project.Loaded
	if e.loaded != nil {
		patched, _ = e.loaded.Patched(body.DocumentID, body.Source)
	}
	if patched != nil {
		// The next save is made on this one, built or not yet.
		e.loaded = patched
	}
	e.mu.Unlock()
	if patched != nil {
		e.patch(patch{patched, rel})
	} else {
		e.nudge()
	}
	reply(w, http.StatusOK, map[string]string{"path": rel})
}

var (
	uploadName  = regexp.MustCompile(`[^a-z0-9._-]+`)
	uploadTypes = map[string]bool{".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".svg": true, ".avif": true}
)

// upload saves an image into the project's public/uploads, served at /uploads/<name>.
func (e *editor) upload(w http.ResponseWriter, r *http.Request) {
	given, _ := url.QueryUnescape(r.Header.Get("X-Duet-Name"))
	name := uploadName.ReplaceAllString(strings.ToLower(path.Base(given)), "-")
	ext := path.Ext(name)
	if !uploadTypes[ext] {
		problem(w, http.StatusUnsupportedMediaType, "duet dev takes images: png, jpg, gif, webp, svg or avif")
		return
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, 10<<20+1))
	if err != nil || len(data) > 10<<20 {
		problem(w, http.StatusRequestEntityTooLarge, "an image is at most 10 MB")
		return
	}
	dir := filepath.Join(e.root, "public", "uploads")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	stem := strings.TrimSuffix(name, ext)
	for n := 1; ; n++ {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			break
		}
		name = fmt.Sprintf("%s-%d%s", stem, n, ext)
	}
	if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]string{"url": "/uploads/" + name})
}

// events is a stream with a "changed" event after every rebuild.
func (e *editor) events(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "no streaming", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	client := make(chan struct{}, 1)
	e.mu.Lock()
	e.clients[client] = true
	e.mu.Unlock()
	defer func() {
		e.mu.Lock()
		delete(e.clients, client)
		e.mu.Unlock()
	}()
	fmt.Fprint(w, ": duet\n\n")
	flusher.Flush()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-client:
			fmt.Fprint(w, "event: changed\ndata: {}\n\n")
			flusher.Flush()
		}
	}
}

// configOrder is duet.json's keys in the order a project writes them; any
// other key keeps its place after these.
var configOrder = []string{"name", "description", "entry", "theme", "transitions", "site", "providers"}

// saveConfig writes the theme dialog's changes into duet.json: its theme,
// and the project's name and description. Everything else in it stays.
func (e *editor) saveConfig(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Theme       json.RawMessage `json:"theme"`
		Name        *string         `json:"name"`
		Description *string         `json:"description"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil || len(body.Theme) == 0 {
		problem(w, http.StatusBadRequest, "expected {theme, name, description}")
		return
	}
	path := project.ConfigIn(e.root)
	raw, err := os.ReadFile(path)
	if err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	var keys []string
	values := map[string]json.RawMessage{}
	decoder := json.NewDecoder(strings.NewReader(string(raw)))
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		problem(w, http.StatusUnprocessableEntity, filepath.Base(project.ConfigIn(e.root))+" isn't a JSON object")
		return
	}
	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			problem(w, http.StatusUnprocessableEntity, filepath.Base(project.ConfigIn(e.root))+": "+err.Error())
			return
		}
		key := token.(string)
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			problem(w, http.StatusUnprocessableEntity, filepath.Base(project.ConfigIn(e.root))+": "+err.Error())
			return
		}
		keys = append(keys, key)
		values[key] = value
	}
	set := func(key string, value json.RawMessage) {
		if _, ok := values[key]; !ok {
			keys = append(keys, key)
		}
		values[key] = value
	}
	// A theme Studio's own checks refuse would stop every build: not written.
	var theme struct {
		Config *js.JSON `json:"config"`
	}
	if err := json.Unmarshal([]byte(`{"config":`+string(body.Theme)+`}`), &theme); err != nil || !config.Valid(theme.Config) {
		problem(w, http.StatusUnprocessableEntity, "that theme isn't one Duet can build with")
		return
	}
	set("theme", body.Theme)
	if body.Name != nil && *body.Name != "" {
		name, _ := json.Marshal(*body.Name)
		set("name", name)
	}
	if body.Description != nil {
		description, _ := json.Marshal(*body.Description)
		set("description", description)
	}
	// The known keys first, in their order; the rest as they were.
	ordered := make([]string, 0, len(keys))
	for _, key := range configOrder {
		if _, ok := values[key]; ok {
			ordered = append(ordered, key)
		}
	}
	for _, key := range keys {
		known := false
		for _, k := range configOrder {
			known = known || k == key
		}
		if !known {
			ordered = append(ordered, key)
		}
	}
	var out strings.Builder
	out.WriteString("{\n")
	for i, key := range ordered {
		var indented strings.Builder
		var value any
		json.Unmarshal(values[key], &value)
		text, _ := json.MarshalIndent(value, "  ", "  ")
		indented.Write(text)
		name, _ := json.Marshal(key)
		fmt.Fprintf(&out, "  %s: %s", name, indented.String())
		if i < len(ordered)-1 {
			out.WriteString(",")
		}
		out.WriteString("\n")
	}
	out.WriteString("}\n")
	// Written whole or not at all: to a file beside it, then put in its place.
	if err := os.WriteFile(path+".next", []byte(out.String()), 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := os.Rename(path+".next", path); err != nil {
		os.Remove(path + ".next")
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	e.nudge()
	reply(w, http.StatusOK, map[string]string{"path": filepath.Base(project.ConfigIn(e.root))})
}

// elsewhere is where a tab goes when the editor opens in a newer one
// (oneTab.ts): a page that holds nothing open (no rebuilds, no saves), with
// a button back to the page it was on.
func (e *editor) elsewhere(w http.ResponseWriter, r *http.Request) {
	back := "/"
	if u, err := url.Parse(r.URL.Query().Get("back")); err == nil && e.origins[u.Scheme+"://"+u.Host] {
		back = u.String()
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	fmt.Fprintf(w, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Duet: open in another tab</title>
<style>
:root { color-scheme: dark; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0d10; color: #e8eaed; font: 15px/1.5 "Plus Jakarta Sans", system-ui, sans-serif; }
main { max-width: 420px; padding: 32px; text-align: center; }
h1 { font-size: 18px; margin: 0 0 8px; }
p { color: #9aa0a6; margin: 0 0 20px; }
a { display: inline-block; padding: 9px 16px; border-radius: 8px; background: #00d4aa; color: #04110d; font-weight: 600; text-decoration: none; }
</style></head>
<body><main>
<h1>Duet is open in another tab</h1>
<p>One tab edits a project at a time, so the two don't save over each other. You can close this one.</p>
<a href="%s">Use this tab instead</a>
</main></body></html>
`, html.EscapeString(back))
}
