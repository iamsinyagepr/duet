package main

import (
	"bufio"
	"context"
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
	"strconv"
	"strings"
	"sync"
	"time"
)

// The app on a phone: "Run on mobile" in the overlay's bar lists the phones
// plugged in (or emulators running), and runs the project's Flutter app on
// one with flutter run. It's built into .duet/flutter (Android and iOS
// folders made once, with flutter create), and each save after that
// rebuilds it there and hot reloads the phone.
type mobileRun struct {
	mu     sync.Mutex
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	device string
	name   string
	// state: idle, building, starting (flutter run, until the app is up),
	// running, or failed (problem says why).
	state   string
	problem string
	log     []string
	// reloading: a rebuild for hot reload is under way, and again: another
	// save came in meanwhile, so one more after it.
	reloading, again bool
}

const mobileLogLines = 300

// mobileDevice is a phone (or emulator) flutter can run the app on.
type mobileDevice struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Platform string `json:"platform"`
	Emulator bool   `json:"emulator"`
}

func (e *editor) flutterDir() string { return filepath.Join(e.root, ".duet", "flutter") }

// flutterTool finds flutter: on the PATH, else in FLUTTER_ROOT or where
// Flutter's install guide puts it.
func flutterTool() (string, error) {
	if path, err := exec.LookPath("flutter"); err == nil {
		return path, nil
	}
	name := "flutter"
	if runtime.GOOS == "windows" {
		name = "flutter.bat"
	}
	home, _ := os.UserHomeDir()
	candidates := []string{}
	if root := os.Getenv("FLUTTER_ROOT"); root != "" {
		candidates = append(candidates, filepath.Join(root, "bin", name))
	}
	candidates = append(candidates,
		filepath.Join(home, "flutter", "bin", name),
		filepath.Join(home, "development", "flutter", "bin", name),
		filepath.Join(home, "src", "flutter", "bin", name),
	)
	if runtime.GOOS == "windows" {
		candidates = append(candidates, `C:\src\flutter\bin\flutter.bat`, `C:\flutter\bin\flutter.bat`)
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, nil
		}
	}
	return "", errors.New("Flutter isn't installed on this computer, or isn't on its PATH: install it from flutter.dev, then try again")
}

// serveMobile answers the overlay's Run on mobile (app):
//
//	GET  /__duet/mobile          what's running, and its log
//	GET  /__duet/mobile/devices  the phones and emulators to run on
//	POST /__duet/mobile/run      {"device": id}: build and run there
//	POST /__duet/mobile/stop     stop it
func (e *editor) serveMobile(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/mobile":
		reply(w, http.StatusOK, e.mobile.status())
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/mobile/devices":
		devices, err := mobileDevices(r.Context())
		if err != nil {
			problem(w, http.StatusServiceUnavailable, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]any{"devices": devices})
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/mobile/run":
		var body struct {
			Device string `json:"device"`
			Name   string `json:"name"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil || body.Device == "" {
			problem(w, http.StatusBadRequest, "say which device")
			return
		}
		if err := e.runOnMobile(body.Device, body.Name); err != nil {
			problem(w, http.StatusConflict, err.Error())
			return
		}
		reply(w, http.StatusOK, e.mobile.status())
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/mobile/stop":
		e.mobile.stop()
		reply(w, http.StatusOK, e.mobile.status())
	default:
		problem(w, http.StatusNotFound, "no such mobile route")
	}
}

// mobileDevices are the phones and emulators flutter sees (not the
// computer itself, nor a browser: the website has its own way on).
func mobileDevices(parent context.Context) ([]mobileDevice, error) {
	flutter, err := flutterTool()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(parent, 90*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, flutter, "devices", "--machine").Output()
	if err != nil {
		return nil, fmt.Errorf("flutter devices failed: %v", err)
	}
	// Flutter may print a notice before the JSON.
	start := strings.Index(string(out), "[")
	if start < 0 {
		return nil, errors.New("flutter devices gave no list")
	}
	var found []struct {
		ID             string `json:"id"`
		Name           string `json:"name"`
		TargetPlatform string `json:"targetPlatform"`
		Emulator       bool   `json:"emulator"`
		IsSupported    *bool  `json:"isSupported"`
	}
	if err := json.Unmarshal(out[start:], &found); err != nil {
		return nil, fmt.Errorf("flutter devices: %v", err)
	}
	devices := []mobileDevice{}
	for _, d := range found {
		platform := ""
		switch {
		case strings.HasPrefix(d.TargetPlatform, "android"):
			platform = "android"
		case strings.HasPrefix(d.TargetPlatform, "ios"):
			platform = "ios"
		}
		if platform == "" || (d.IsSupported != nil && !*d.IsSupported) {
			continue
		}
		devices = append(devices, mobileDevice{ID: d.ID, Name: d.Name, Platform: platform, Emulator: d.Emulator})
	}
	return devices, nil
}

func (m *mobileRun) status() map[string]any {
	m.mu.Lock()
	defer m.mu.Unlock()
	state := m.state
	if state == "" {
		state = "idle"
	}
	return map[string]any{"state": state, "device": m.device, "name": m.name, "problem": m.problem, "log": append([]string{}, m.log...)}
}

// ansi is a terminal's colour codes, which the overlay's log doesn't draw.
var ansi = regexp.MustCompile(`\x1b\[[0-9;?]*[A-Za-z]`)

func (m *mobileRun) say(line string) {
	line = strings.TrimRight(ansi.ReplaceAllString(line, ""), "\r\n ")
	if line == "" {
		return
	}
	m.mu.Lock()
	m.log = append(m.log, line)
	if len(m.log) > mobileLogLines {
		m.log = m.log[len(m.log)-mobileLogLines:]
	}
	// flutter run's "is up" lines.
	if m.state == "starting" && (strings.Contains(line, "Flutter run key commands") || strings.HasPrefix(line, "Syncing files to device")) {
		m.state = "running"
	}
	m.mu.Unlock()
}

func (m *mobileRun) set(state, problem string) {
	m.mu.Lock()
	m.state, m.problem = state, problem
	m.mu.Unlock()
}

// runOnMobile builds the app and starts flutter run on the device, in the
// background: the overlay follows it through status. One at a time.
func (e *editor) runOnMobile(device, name string) error {
	flutter, err := flutterTool()
	if err != nil {
		return err
	}
	m := &e.mobile
	m.mu.Lock()
	if m.cmd != nil || m.state == "building" {
		m.mu.Unlock()
		return errors.New("the app is already running on " + m.name + ": stop it first")
	}
	m.device, m.name, m.state, m.problem, m.log = device, name, "building", "", nil
	m.mu.Unlock()

	go func() {
		m.say("Building the Flutter app in .duet/flutter…")
		dir, err := e.buildFlutter()
		if err != nil {
			m.say(err.Error())
			m.set("failed", err.Error())
			return
		}
		if err := ensureNativeFolders(flutter, dir, m.say); err != nil {
			m.say(err.Error())
			m.set("failed", err.Error())
			return
		}
		// The project's icon, as the app's launcher icons (appicon).
		if made, err := e.appIcons(dir); err != nil {
			m.say("The app's icon couldn't be made: " + err.Error())
		} else if made > 0 {
			m.say(fmt.Sprintf("App icon: %d launcher icons, from %s", made, e.iconPath()))
		}
		m.say("flutter run --debug -d " + device + " (the first run on a phone takes a few minutes)")
		cmd := exec.Command(flutter, "run", "--debug", "-d", device)
		cmd.Dir = dir
		stdin, err := cmd.StdinPipe()
		if err != nil {
			m.set("failed", err.Error())
			return
		}
		out, err := cmd.StdoutPipe()
		if err != nil {
			m.set("failed", err.Error())
			return
		}
		cmd.Stderr = cmd.Stdout
		if err := cmd.Start(); err != nil {
			m.say(err.Error())
			m.set("failed", "flutter run couldn't start: "+err.Error())
			return
		}
		m.mu.Lock()
		m.cmd, m.stdin, m.state = cmd, stdin, "starting"
		m.mu.Unlock()
		scanner := bufio.NewScanner(out)
		scanner.Buffer(make([]byte, 64*1024), 1024*1024)
		for scanner.Scan() {
			m.say(scanner.Text())
		}
		err = cmd.Wait()
		m.mu.Lock()
		stopped := m.state == "stopping"
		m.cmd, m.stdin = nil, nil
		switch {
		case stopped:
			m.state, m.problem = "idle", ""
		case err != nil:
			m.state, m.problem = "failed", "flutter run stopped: "+err.Error()+" (the log says why)"
		default:
			m.state, m.problem = "idle", ""
		}
		m.mu.Unlock()
	}()
	return nil
}

// buildFlutter writes the project's Flutter app to .duet/flutter, as
// duet build --target flutter would: what the phone runs.
func (e *editor) buildFlutter() (string, error) {
	loaded, err := load(e.root)
	if err != nil {
		return "", err
	}
	files, diagnostics, err := compile(loaded, "flutter")
	if err != nil {
		return "", err
	}
	if files == nil {
		errors := 0
		for _, d := range diagnostics {
			if d.Severity == "error" {
				errors++
			}
		}
		return "", fmt.Errorf("the app wasn't built: %d %s in the project (the code panel lists them)", errors, plural(errors, "error", "errors"))
	}
	dir := e.flutterDir()
	if _, err := writeOutput(dir, files); err != nil {
		return "", err
	}
	// The launcher icons follow the project's icon too (once the Android and
	// iOS folders are there): the phone shows a new one when the app is next
	// installed, a hot reload doesn't change it.
	if _, err := e.appIcons(dir); err != nil {
		e.mobile.say("The app's icon couldn't be made: " + err.Error())
	}
	return dir, nil
}

// ensureNativeFolders makes the app's Android and iOS projects once (flutter
// create only adds what's missing), and fetches its packages.
func ensureNativeFolders(flutter, dir string, say func(string)) error {
	// Only ever in the app duet built (flutter create . writes a whole app).
	if _, err := os.Stat(filepath.Join(dir, marker)); err != nil {
		return fmt.Errorf("%s isn't duet's Flutter build", dir)
	}
	_, android := os.Stat(filepath.Join(dir, "android"))
	_, ios := os.Stat(filepath.Join(dir, "ios"))
	if android != nil || ios != nil {
		name := "duet_app"
		if pubspec, err := os.ReadFile(filepath.Join(dir, "pubspec.yaml")); err == nil {
			if m := regexp.MustCompile(`(?m)^name:\s*([a-z_][a-z0-9_]*)`).FindSubmatch(pubspec); m != nil {
				name = string(m[1])
			}
		}
		say("Adding the Android and iOS projects (flutter create, once)…")
		create := exec.Command(flutter, "create", ".", "--project-name", name, "--platforms=android,ios")
		create.Dir = dir
		out, err := create.CombinedOutput()
		if err != nil {
			return fmt.Errorf("flutter create failed: %v\n%s", err, lastLines(string(out), 12))
		}
	}
	say("flutter pub get…")
	cmd := exec.Command(flutter, "pub", "get")
	cmd.Dir = dir
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("flutter pub get failed: %v\n%s", err, lastLines(string(out), 12))
	}
	return nil
}

func lastLines(text string, n int) string {
	lines := strings.Split(strings.TrimSpace(text), "\n")
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return strings.Join(lines, "\n")
}

// stop asks flutter run to quit (q), and ends it if it hasn't in a few seconds.
func (m *mobileRun) stop() {
	m.mu.Lock()
	cmd, stdin := m.cmd, m.stdin
	if cmd == nil {
		if m.state != "building" {
			m.state, m.problem = "idle", ""
		}
		m.mu.Unlock()
		return
	}
	m.state = "stopping"
	m.mu.Unlock()
	if stdin != nil {
		io.WriteString(stdin, "q")
	}
	go func() {
		time.Sleep(6 * time.Second)
		m.mu.Lock()
		still := m.cmd == cmd
		m.mu.Unlock()
		if still {
			killTree(cmd)
		}
	}()
}

// killTree ends a process and what it started (flutter.bat starts Dart).
func killTree(cmd *exec.Cmd) {
	if cmd.Process == nil {
		return
	}
	if runtime.GOOS == "windows" {
		exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid)).Run()
		return
	}
	cmd.Process.Kill()
}

// mobileRebuilt is told of each rebuild duet dev makes: with the app
// running, it's built again and the phone hot reloads (one at a time; a
// save during one makes one more after it).
func (e *editor) mobileRebuilt() {
	m := &e.mobile
	m.mu.Lock()
	if m.cmd == nil || m.state != "running" {
		m.mu.Unlock()
		return
	}
	if m.reloading {
		m.again = true
		m.mu.Unlock()
		return
	}
	m.reloading = true
	m.mu.Unlock()
	go func() {
		for {
			_, err := e.buildFlutter()
			m.mu.Lock()
			stdin := m.stdin
			m.mu.Unlock()
			if err != nil {
				m.say("Not reloaded: " + err.Error())
			} else if stdin != nil {
				m.say("Hot reload…")
				io.WriteString(stdin, "r")
			}
			m.mu.Lock()
			if !m.again {
				m.reloading = false
				m.mu.Unlock()
				return
			}
			m.again = false
			m.mu.Unlock()
		}
	}()
}

// stopMobile ends a run when duet dev exits.
func (e *editor) stopMobile() {
	e.mobile.mu.Lock()
	cmd := e.mobile.cmd
	e.mobile.mu.Unlock()
	if cmd != nil {
		killTree(cmd)
	}
}
