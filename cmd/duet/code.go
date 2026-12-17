package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"

	"github.com/iamsinyagepr/duet/project"
)

// duet code opens the project in the browser with Duet Studio's code editor
// and Claude panel open beside the page (duet dev, with ?duet=code): the
// editor with Duet's highlighting, completion and errors, and Claude Code
// working in the project's folder. --terminal opens it in the Upskale
// terminal (foreman) instead.
//
//	duet code              the project around the current folder
//	duet code pages/x.duet that file, in its project
//	duet code --port 5180  the dev server's port (duet dev's)
//	duet code --terminal   in the Upskale terminal (--here: in this terminal)
func runCode(args []string) error {
	flags := flag.NewFlagSet("code", flag.ExitOnError)
	terminal := flags.Bool("terminal", false, "open the project in the Upskale terminal (foreman) instead of the browser")
	here := flags.Bool("here", false, "with --terminal: run in this terminal instead of opening a new window")
	port := flags.Int("port", 5173, "the dev server's port")
	flags.Parse(args)

	cwd, err := os.Getwd()
	if err != nil {
		return err
	}
	target := cwd
	if flags.NArg() > 0 {
		target, err = filepath.Abs(flags.Arg(0))
		if err != nil {
			return err
		}
	}
	file := ""
	dir := target
	if st, err := os.Stat(target); err == nil && !st.IsDir() || errors.Is(err, os.ErrNotExist) && filepath.Ext(target) != "" {
		file, dir = target, filepath.Dir(target)
	}
	root, err := project.Find(dir)
	if !*terminal {
		if err != nil {
			return err
		}
		at := "/?duet=code"
		if file != "" {
			if rel, err := filepath.Rel(root, file); err == nil && !strings.HasPrefix(rel, "..") {
				at += "&file=" + url.QueryEscape(filepath.ToSlash(rel))
			}
		}
		// The editor's own page, opening the site on a device: the page loads
		// once, in the device's frame (web.devicesHostHTML).
		at = "/__duet/devices.html?at=" + url.QueryEscape(at)
		return runDev([]string{"--port", strconv.Itoa(*port), "--open-at", at, root})
	}
	if err != nil {
		root = dir // not in a project: open the folder itself
	}
	exe := findUpskaleTerminal()
	if exe == "" {
		return errors.New(upskaleMissing)
	}
	if *here {
		cmd := exec.Command(exe, upskaleArgs(root, file, 0)...)
		cmd.Dir, cmd.Stdin, cmd.Stdout, cmd.Stderr = root, os.Stdin, os.Stdout, os.Stderr
		return cmd.Run()
	}
	focused, err := showInUpskaleTerminal(exe, root, file, 0, "")
	if err != nil {
		return err
	}
	if focused {
		fmt.Printf("duet: shown in the Upskale terminal already open for %s\n", root)
	} else {
		fmt.Printf("duet: opened %s in the Upskale terminal\n", root)
	}
	return nil
}

// serveTerminal is the editor's Code and Claude: the project in the Upskale
// terminal, with {"path": "pages/home.duet", "line": 12} open when given.
func (e *editor) serveTerminal(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
		Line int    `json:"line"`
		// "Prompt at…": a request for the project's agent, with where it's about.
		Prompt string `json:"prompt"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&body)
	file := ""
	if body.Path != "" {
		file = filepath.Join(e.root, filepath.FromSlash(body.Path))
		if rel, err := filepath.Rel(e.root, file); err != nil || strings.HasPrefix(rel, "..") {
			problem(w, http.StatusBadRequest, "that file isn't in this project")
			return
		}
	}
	exe := findUpskaleTerminal()
	if exe == "" {
		problem(w, http.StatusInternalServerError, upskaleMissing)
		return
	}
	if len(body.Prompt) > 32<<10 {
		problem(w, http.StatusBadRequest, "a prompt must be under 32 KB")
		return
	}
	focused, err := showInUpskaleTerminal(exe, e.root, file, body.Line, body.Prompt)
	if err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]bool{"ok": true, "focused": focused})
}

// showInUpskaleTerminal hands the file (or a prompt) to the project's
// terminal when its window is already open (foreman reads its inbox and comes
// to the front), and opens a new window otherwise. It reports which. A
// prompt goes in the inbox either way: a window that's just starting reads
// it as it opens, and sends it to the agent working in the project.
func showInUpskaleTerminal(exe, root, file string, line int, prompt string) (bool, error) {
	dir := upskaleDataDir()
	name := upskaleProfile(filepath.Base(root))
	request := map[string]any{"open": file, "line": line}
	if prompt != "" {
		request = map[string]any{"prompt": prompt, "dir": root, "build": true}
	}
	inbox := filepath.Join(dir, "inbox-"+name+".json")
	send := func() bool {
		b, _ := json.Marshal(request)
		return os.MkdirAll(dir, 0o755) == nil && os.WriteFile(inbox+".tmp", b, 0o644) == nil && os.Rename(inbox+".tmp", inbox) == nil
	}
	if b, err := os.ReadFile(filepath.Join(dir, "profile-"+name+".lock")); err == nil {
		if pid, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil && processRunning(pid) && send() {
			return true, nil
		}
	}
	if prompt != "" {
		if !send() {
			return false, errors.New("couldn't leave the prompt for the Upskale terminal")
		}
		file, line = "", 0
	}
	return false, openUpskaleTerminal(exe, root, file, line)
}

// upskaleDataDir and upskaleProfile follow upskale-agents (store.go,
// profile.go): its folder, and the profile -project names after a folder.
func upskaleDataDir() string {
	for _, v := range []string{"FOREMAN_HOME", "UPSKALE_AGENTS_HOME"} {
		if d := os.Getenv(v); d != "" {
			return d
		}
	}
	home, _ := os.UserHomeDir()
	// foreman's folder, unless only the one from before its rename is there.
	if _, err := os.Stat(filepath.Join(home, ".foreman")); err != nil {
		if _, err := os.Stat(filepath.Join(home, ".upskale-agents")); err == nil {
			return filepath.Join(home, ".upskale-agents")
		}
	}
	return filepath.Join(home, ".foreman")
}

func upskaleProfile(folder string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(folder) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case b.Len() > 0 && !strings.HasSuffix(b.String(), "-"):
			b.WriteRune('-')
		}
	}
	return strings.Trim(b.String(), "-")
}

func processRunning(pid int) bool {
	p, err := os.FindProcess(pid)
	if err != nil {
		return false
	}
	if runtime.GOOS == "windows" {
		return true // FindProcess opens the process on Windows: it exists
	}
	return p.Signal(syscall.Signal(0)) == nil
}

const upskaleMissing = "the Upskale terminal (foreman) isn't installed: get it from https://iamsinyagepr.github.io/foreman/, or set FOREMAN to its path"

// findUpskaleTerminal is foreman (the Upskale terminal) on this computer, or
// "": where it's set, on PATH, where its installer puts it, then under its
// former name, upskale-agents.
func findUpskaleTerminal() string {
	for _, v := range []string{"FOREMAN", "UPSKALE_AGENTS"} {
		if p := os.Getenv(v); p != "" && fileExists(p) {
			return p
		}
	}
	if p, err := exec.LookPath("foreman"); err == nil {
		return p
	}
	if local := os.Getenv("LOCALAPPDATA"); local != "" {
		if p := filepath.Join(local, "Programs", "foreman", "foreman.exe"); fileExists(p) {
			return p
		}
	}
	if p, err := exec.LookPath("upskale-agents"); err == nil {
		return p
	}
	if home, err := os.UserHomeDir(); err == nil {
		name := "upskale-agents"
		if runtime.GOOS == "windows" {
			name += ".exe"
		}
		for _, dir := range []string{filepath.Join(home, ".local", "bin"), filepath.Join(home, "go", "bin")} {
			if p := filepath.Join(dir, name); fileExists(p) {
				return p
			}
		}
	}
	return ""
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// upskaleArgs opens root with its own saved tabs (-project), and file in
// the editor beside an agent.
func upskaleArgs(root, file string, line int) []string {
	args := []string{"-dir", root, "-project"}
	if file != "" {
		args = append(args, "-open", file)
		if line > 0 {
			args = append(args, "-line", strconv.Itoa(line))
		}
	}
	return args
}

// openUpskaleTerminal starts upskale-agents in a new terminal window.
func openUpskaleTerminal(exe, root, file string, line int) error {
	args := upskaleArgs(root, file, line)
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		if wt, err := exec.LookPath("wt"); err == nil {
			cmd = exec.Command(wt, append([]string{"-d", root, "--title", "upskale agents", exe}, args...)...)
		} else {
			// A maximized console window: the terminal lays itself out to fit.
			cmd = exec.Command("cmd", append([]string{"/c", "start", "upskale agents", "/max", exe}, args...)...)
			cmd.Dir = root
		}
	case "darwin":
		quoted := []string{shellQuote(exe)}
		for _, a := range args {
			quoted = append(quoted, shellQuote(a))
		}
		script := fmt.Sprintf(`tell application "Terminal" to do script "cd %s && %s"`,
			strings.ReplaceAll(shellQuote(root), `"`, `\"`), strings.ReplaceAll(strings.Join(quoted, " "), `"`, `\"`))
		cmd = exec.Command("osascript", "-e", script, "-e", `tell application "Terminal" to activate`)
	default:
		cmd = exec.Command("x-terminal-emulator", append([]string{"-e", exe}, args...)...)
		cmd.Dir = root
	}
	return cmd.Start()
}

func shellQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }
