package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
)

// duet dev's Claude: the person's own Claude Code, run headless in the
// project's folder for each message (`claude -p`, its reply streamed back to
// the editor), as Duet Studio's desktop app runs it (src-tauri/src/claude.rs).
// Every file it saves is the project's: duet dev sees it and rebuilds the
// page, as it does for any editor. Its instructions and the language's
// reference are written into .duet/claude/, never over the project's files.
type claudeSession struct {
	mu      sync.Mutex
	running *exec.Cmd
	clients map[chan claudeMessage]bool
}

// claudeMessage is one thing the editor hears: a line of Claude Code's
// stream-json output ("event"), or the end of a reply ("end").
type claudeMessage struct {
	kind string
	data []byte
}

// claudeTools are the only tools a message may use: the project's files, no shell, no web.
const claudeTools = "Read,Edit,Write,Glob,Grep"

var (
	claudeModel        = regexp.MustCompile(`^claude-(fable|opus|sonnet|haiku)(-[0-9]{1,2}){1,3}$`)
	claudeConversation = regexp.MustCompile(`^[0-9a-fA-F-]{1,64}$`)
	claudeReference    = regexp.MustCompile(`^docs/[a-z0-9][a-z0-9-]*\.md$`)
	claudeThinking     = map[string]string{"low": "", "medium": "4000", "high": "16000", "max": "31999"}
	claudeModes        = map[string]string{"edit": "acceptEdits", "plan": "plan"}
)

// claudeDir is where a project's session lives: its instructions, the
// language's reference and Claude Code's settings (inside .duet, which duet
// dev already owns and a project ignores).
func (e *editor) claudeDir() string { return filepath.Join(e.root, ".duet", "claude") }

// findClaude is Claude Code on this computer, or "".
func findClaude() string {
	for _, name := range []string{"claude", "claude.exe", "claude.cmd"} {
		if found, err := exec.LookPath(name); err == nil {
			return found
		}
	}
	// Where its installers put it, which the PATH duet dev started with may
	// not have yet (claude.rs's find_claude looks in the same places).
	var places []string
	if home, err := os.UserHomeDir(); err == nil {
		places = append(places, filepath.Join(home, ".local", "bin"), filepath.Join(home, ".claude", "local"))
	}
	if npm := os.Getenv("APPDATA"); npm != "" {
		places = append(places, filepath.Join(npm, "npm"))
	}
	places = append(places, "/opt/homebrew/bin", "/usr/local/bin")
	for _, place := range places {
		for _, name := range []string{"claude.exe", "claude.cmd", "claude"} {
			if info, err := os.Stat(filepath.Join(place, name)); err == nil && !info.IsDir() {
				return filepath.Join(place, name)
			}
		}
	}
	return ""
}

func (e *editor) serveClaude(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/claude/status":
		var found any
		if path := findClaude(); path != "" {
			found = path
		}
		self, _ := os.Executable()
		// "node" is what Studio's checker runs on; here it's duet itself.
		reply(w, http.StatusOK, map[string]any{"claude": found, "node": self, "signedIn": nil})
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/claude/prepare":
		e.claudePrepare(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/claude/send":
		e.claudeSend(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/claude/cancel":
		e.claude.mu.Lock()
		if cmd := e.claude.running; cmd != nil && cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		e.claude.mu.Unlock()
		reply(w, http.StatusOK, map[string]bool{"ok": true})
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/claude/terminal":
		// "Open in a terminal" opens the Upskale terminal (Claude Code agents
		// and an editor) in the project; without it, Claude Code's own.
		if findUpskaleTerminal() != "" {
			e.serveTerminal(w, r)
			return
		}
		if err := e.claudeTerminal(); err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]bool{"ok": true})
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/claude/sign-in":
		// Signing in happens in Claude Code itself.
		if err := e.claudeTerminal(); err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]bool{"ok": true})
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/claude/events":
		e.claudeEvents(w, r)
	default:
		http.NotFound(w, r)
	}
}

// claudePrepare writes the session's instructions (CLAUDE.md), the
// language's reference (docs/) and Claude Code's settings, with duet's own
// checker after every edit.
func (e *editor) claudePrepare(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Context   string `json:"context"`
		Reference []struct {
			Path    string `json:"path"`
			Content string `json:"content"`
		} `json:"reference"`
		Settings json.RawMessage `json:"settings"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&body); err != nil {
		problem(w, http.StatusBadRequest, "expected {context, reference, settings}")
		return
	}
	var settings map[string]any
	if json.Unmarshal(body.Settings, &settings) != nil {
		problem(w, http.StatusBadRequest, "the settings aren't JSON")
		return
	}
	dir := e.claudeDir()
	if err := os.MkdirAll(filepath.Join(dir, "docs"), 0o755); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, file := range body.Reference {
		if !claudeReference.MatchString(file.Path) {
			problem(w, http.StatusBadRequest, "not a reference page: "+file.Path)
			return
		}
		if err := os.WriteFile(filepath.Join(dir, filepath.FromSlash(file.Path)), []byte(file.Content), 0o644); err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "CLAUDE.md"), []byte(body.Context), 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	// The checker: this duet, on this project, after each edit (check --hook).
	self, _ := os.Executable()
	check := `"` + filepath.ToSlash(self) + `" check --hook`
	raw, _ := json.Marshal(settings)
	raw = []byte(strings.ReplaceAll(string(raw), "__DUET_CHECK__", strings.ReplaceAll(check, `"`, `\"`)))
	// A big build Claude wrote as Flutter (flutter/), imported when it stops (import flutter --hook).
	importer := `"` + filepath.ToSlash(self) + `" import flutter --hook`
	raw = []byte(strings.ReplaceAll(string(raw), "__DUET_IMPORT__", strings.ReplaceAll(importer, `"`, `\"`)))
	if err := os.WriteFile(filepath.Join(dir, "settings.json"), raw, 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]string{"folder": e.root})
}

// claudeSend runs one message: `claude -p` in the project's folder, the
// message on stdin, its reply streamed to the editor as it comes.
func (e *editor) claudeSend(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Message string `json:"message"`
		Mode    string `json:"mode"`
		Effort  string `json:"effort"`
		Model   string `json:"model"`
		Resume  string `json:"resume"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil {
		problem(w, http.StatusBadRequest, "expected {message, mode, effort, model, resume}")
		return
	}
	claude := findClaude()
	switch {
	case claude == "":
		problem(w, http.StatusUnprocessableEntity, "Claude Code isn't installed on this computer.")
		return
	case strings.TrimSpace(body.Message) == "" || len(body.Message) > 32<<10:
		problem(w, http.StatusBadRequest, "A message must be some text, under 32 KB.")
		return
	case claudeModes[body.Mode] == "":
		problem(w, http.StatusBadRequest, "Not a mode Claude offers here.")
		return
	case body.Model != "default" && !claudeModel.MatchString(body.Model):
		problem(w, http.StatusBadRequest, "Not a model Claude offers here.")
		return
	case body.Resume != "" && !claudeConversation.MatchString(body.Resume):
		problem(w, http.StatusBadRequest, "Not a conversation id.")
		return
	}
	thinking, ok := claudeThinking[body.Effort]
	if !ok {
		problem(w, http.StatusBadRequest, "Not an effort level.")
		return
	}
	dir := e.claudeDir()
	instructions := filepath.Join(dir, "CLAUDE.md")
	if _, err := os.Stat(instructions); err != nil {
		problem(w, http.StatusConflict, "The session isn't ready: prepare it first.")
		return
	}
	args := []string{"-p", "--output-format", "stream-json", "--verbose", "--permission-mode", claudeModes[body.Mode],
		"--settings", filepath.Join(dir, "settings.json"),
		// Kept to the project's files, and clear of the person's own MCP
		// servers, connectors and skills: each adds to every step.
		"--strict-mcp-config", "--disable-slash-commands", "--tools", claudeTools,
		"--append-system-prompt-file", instructions}
	if body.Resume != "" {
		args = append(args, "--resume", body.Resume)
	}
	if body.Model != "default" {
		args = append(args, "--model", body.Model)
	}
	cmd := exec.Command(claude, args...)
	cmd.Dir = e.root
	cmd.Env = append(os.Environ(), "ENABLE_TOOL_SEARCH=false", "ENABLE_CLAUDEAI_MCP_SERVERS=false", "CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1")
	if thinking != "" {
		cmd.Env = append(cmd.Env, "MAX_THINKING_TOKENS="+thinking)
	}
	hideWindow(cmd)
	cmd.Stdin = strings.NewReader(body.Message)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	e.claude.mu.Lock()
	if e.claude.running != nil {
		e.claude.mu.Unlock()
		problem(w, http.StatusConflict, "Claude is still working on the last message.")
		return
	}
	if err := cmd.Start(); err != nil {
		e.claude.mu.Unlock()
		problem(w, http.StatusInternalServerError, "Couldn't start Claude Code: "+err.Error())
		return
	}
	e.claude.running = cmd
	e.claude.mu.Unlock()

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		lines := bufio.NewScanner(stdout)
		lines.Buffer(make([]byte, 1<<20), 16<<20)
		for lines.Scan() {
			line := lines.Bytes()
			if json.Valid(line) {
				e.claudeBroadcast(claudeMessage{"event", append([]byte(nil), line...)})
			}
		}
	}()
	go func() {
		defer wg.Done()
		lines := bufio.NewScanner(stderr)
		for lines.Scan() {
			text, _ := json.Marshal(map[string]string{"type": "stderr", "text": lines.Text()})
			e.claudeBroadcast(claudeMessage{"event", text})
		}
	}()
	go func() {
		wg.Wait()
		err := cmd.Wait()
		code := 0
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			code = exit.ExitCode()
		} else if err != nil {
			code = -1
		}
		e.claude.mu.Lock()
		e.claude.running = nil
		e.claude.mu.Unlock()
		end, _ := json.Marshal(map[string]int{"code": code})
		e.claudeBroadcast(claudeMessage{"end", end})
		// What it saved, built at once.
		e.nudge()
	}()
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (e *editor) claudeBroadcast(message claudeMessage) {
	e.claude.mu.Lock()
	defer e.claude.mu.Unlock()
	for client := range e.claude.clients {
		select {
		case client <- message:
		default:
			// A client that can't keep up misses a line rather than holding up the reply.
		}
	}
}

// claudeEvents streams Claude's replies to the editor: "event" (a line of
// stream-json) and "end" ({code}).
func (e *editor) claudeEvents(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "no streaming", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	client := make(chan claudeMessage, 256)
	e.claude.mu.Lock()
	if e.claude.clients == nil {
		e.claude.clients = map[chan claudeMessage]bool{}
	}
	e.claude.clients[client] = true
	e.claude.mu.Unlock()
	defer func() {
		e.claude.mu.Lock()
		delete(e.claude.clients, client)
		e.claude.mu.Unlock()
	}()
	fmt.Fprint(w, ": claude\n\n")
	flusher.Flush()
	for {
		select {
		case <-r.Context().Done():
			return
		case message := <-client:
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", message.kind, message.data)
			flusher.Flush()
		}
	}
}

// claudeTerminal opens Claude Code in a terminal in the project's folder:
// to sign in once, or to carry on there.
func (e *editor) claudeTerminal() error {
	claude := findClaude()
	if claude == "" {
		return errors.New("Claude Code isn't installed on this computer: see claude.com/code")
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		if wt, err := exec.LookPath("wt"); err == nil {
			cmd = exec.Command(wt, "-d", e.root, "--title", "Claude Code", "cmd", "/k", claude)
		} else {
			cmd = exec.Command("cmd", "/c", "start", "Claude Code", "/D", e.root, "cmd", "/k", claude)
		}
	case "darwin":
		script := fmt.Sprintf(`tell application "Terminal" to do script "cd %s && %s"`, strings.ReplaceAll(e.root, `"`, `\"`), strings.ReplaceAll(claude, `"`, `\"`))
		cmd = exec.Command("osascript", "-e", script, "-e", `tell application "Terminal" to activate`)
	default:
		cmd = exec.Command("x-terminal-emulator", "-e", claude)
		cmd.Dir = e.root
	}
	return cmd.Start()
}
