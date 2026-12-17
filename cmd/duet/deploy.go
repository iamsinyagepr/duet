package main

import (
	"bufio"
	"context"
	"embed"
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
	"time"

	"github.com/iamsinyagepr/duet/project"
)

// Deploy: the editor's Deploy puts the website on Vercel, Cloudflare or
// GitHub Pages from this computer, with the host's own CLI (vercel,
// wrangler, gh) as the person has it installed and signed in. No keys are
// made or kept: the CLI's own login does it. The site is built in
// .duet/deploy/web, the host's small adapter is added there (deploykit), and
// the CLI deploys that. GitHub Pages serves files only: there the site is
// rendered into them, and pushed to the repo's gh-pages branch.
//
//go:embed deploykit
var deployKit embed.FS

type deployHost struct {
	ID, Name string
	CLI      string   // the command
	Install  []string // how it's installed here (none: by hand, from Docs)
	Whoami   []string // asks who's signed in
	Login    []string
	Docs     string
}

// deployOrder is the hosts as Deploy shows them.
var deployOrder = []string{"vercel", "cloudflare", "github"}

var deployHosts = map[string]deployHost{
	"vercel": {ID: "vercel", Name: "Vercel", CLI: "vercel", Install: []string{"npm", "install", "-g", "vercel"},
		Whoami: []string{"whoami"}, Login: []string{"login"}, Docs: "https://vercel.com/docs/cli"},
	"cloudflare": {ID: "cloudflare", Name: "Cloudflare", CLI: "wrangler", Install: []string{"npm", "install", "-g", "wrangler"},
		Whoami: []string{"whoami"}, Login: []string{"login"}, Docs: "https://developers.cloudflare.com/workers/wrangler/"},
	"github": {ID: "github", Name: "GitHub Pages", CLI: "gh", Install: ghInstall(),
		Whoami: []string{"api", "user", "--jq", ".login"}, Login: []string{"auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"},
		Docs: "https://cli.github.com"},
}

// ghInstall is how the GitHub CLI is installed on this computer, if Deploy can.
func ghInstall() []string {
	switch runtime.GOOS {
	case "windows":
		return []string{"winget", "install", "--id", "GitHub.cli", "--exact", "--source", "winget", "--accept-source-agreements", "--accept-package-agreements"}
	case "darwin":
		return []string{"brew", "install", "gh"}
	}
	return nil
}

// hostCLI finds a host's CLI: on the PATH, or where its installer puts it
// (an install just now isn't on this process's PATH yet).
func hostCLI(host deployHost) (string, error) {
	if cli, err := exec.LookPath(host.CLI); err == nil {
		return cli, nil
	}
	if host.ID == "github" && runtime.GOOS == "windows" {
		for _, dir := range []string{os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA") + `\Programs`} {
			if cli := filepath.Join(dir, "GitHub CLI", "gh.exe"); dir != "" && fileExists(cli) {
				return cli, nil
			}
		}
	}
	return "", errors.New(host.CLI + " isn't installed: install it first")
}

// deployJob is the one thing Deploy is doing (installing a CLI, signing
// in, or deploying), and its log.
type deployJob struct {
	mu      sync.Mutex
	kind    string // install, login, deploy
	host    string
	state   string // idle, running, done, failed
	problem string
	url     string
	log     []string
	cancel  context.CancelFunc
	// checked is the hosts' CLIs as last asked, and when: kept two minutes
	// (asking takes seconds), forgotten after an install or a sign-in.
	checked   []deployHostState
	checkedAt time.Time
}

// hosts is each host's CLI and login, as asked within the last two minutes
// (fresh: asked now).
func (j *deployJob) hosts(ctx context.Context, fresh bool) []deployHostState {
	j.mu.Lock()
	if !fresh && j.checked != nil && time.Since(j.checkedAt) < 2*time.Minute {
		kept := append([]deployHostState(nil), j.checked...)
		j.mu.Unlock()
		return kept
	}
	j.mu.Unlock()
	states := deployHostStates(ctx)
	j.mu.Lock()
	j.checked, j.checkedAt = states, time.Now()
	j.mu.Unlock()
	return states
}

func (j *deployJob) say(line string) {
	line = strings.TrimRight(ansi.ReplaceAllString(line, ""), "\r\n ")
	if line == "" {
		return
	}
	j.mu.Lock()
	j.log = append(j.log, line)
	if len(j.log) > 400 {
		j.log = j.log[len(j.log)-400:]
	}
	j.mu.Unlock()
}

func (j *deployJob) status() map[string]any {
	j.mu.Lock()
	defer j.mu.Unlock()
	state := j.state
	if state == "" {
		state = "idle"
	}
	return map[string]any{"kind": j.kind, "host": j.host, "state": state, "problem": j.problem, "url": j.url, "log": append([]string{}, j.log...)}
}

// serveDeploy answers the editor's Deploy:
//
//	GET  /__duet/deploy           each host's CLI and login, and the job
//	GET  /__duet/deploy/job       the job alone (cheap, for following it)
//	GET  /__duet/deploy/changes   what changed since the last deploy (deploy_changes.go)
//	GET  /__duet/deploy/diff      a file then and now
//	POST /__duet/deploy           {"action": "install"|"login"|"deploy"|"stop", "host": …}
func (e *editor) serveDeploy(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/deploy":
		reply(w, http.StatusOK, map[string]any{"hosts": e.deploy.hosts(r.Context(), r.URL.Query().Get("fresh") != ""), "job": e.deploy.status()})
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/deploy/history":
		e.serveDeployHistory(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/deploy/changes":
		e.serveDeployChanges(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/deploy/diff":
		e.serveDeployDiff(w, r)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/deploy/job":
		reply(w, http.StatusOK, e.deploy.status())
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/deploy":
		var body struct {
			Action string `json:"action"`
			Host   string `json:"host"`
			// Message: commit what changed first, with it, and push (deploy only).
			Message string `json:"message"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
			problem(w, http.StatusBadRequest, "bad request")
			return
		}
		if body.Action == "stop" {
			e.deploy.mu.Lock()
			if e.deploy.cancel != nil {
				e.deploy.cancel()
			}
			e.deploy.mu.Unlock()
			reply(w, http.StatusOK, e.deploy.status())
			return
		}
		host, ok := deployHosts[body.Host]
		if !ok {
			problem(w, http.StatusBadRequest, "host is vercel, cloudflare or github")
			return
		}
		var work func(ctx context.Context, j *deployJob) error
		switch body.Action {
		case "install":
			if host.Install == nil {
				problem(w, http.StatusBadRequest, host.CLI+" is installed by hand here: "+host.Docs)
				return
			}
			work = func(ctx context.Context, j *deployJob) error {
				j.say(strings.Join(host.Install, " "))
				return runLogged(ctx, j, "", host.Install[0], host.Install[1:]...)
			}
		case "login":
			work = func(ctx context.Context, j *deployJob) error {
				cli, err := hostCLI(host)
				if err != nil {
					return err
				}
				j.say(host.CLI + " " + strings.Join(host.Login, " ") + ": finish signing in in the browser it opens")
				if host.ID == "github" {
					j.say("GitHub asks for the one-time code below: copy it into the page it opens (github.com/login/device).")
				}
				return runLogged(ctx, j, "", cli, host.Login...)
			}
		case "deploy":
			message := strings.TrimSpace(body.Message)
			work = func(ctx context.Context, j *deployJob) error { return e.deployRecorded(ctx, j, host, message) }
		default:
			problem(w, http.StatusBadRequest, "action is install, login, deploy or stop")
			return
		}
		if err := e.deploy.start(body.Action, host.ID, work); err != nil {
			problem(w, http.StatusConflict, err.Error())
			return
		}
		reply(w, http.StatusOK, e.deploy.status())
	default:
		problem(w, http.StatusNotFound, "no such deploy route")
	}
}

// start runs work in the background as the job, one at a time.
func (j *deployJob) start(kind, host string, work func(ctx context.Context, j *deployJob) error) error {
	j.mu.Lock()
	if j.state == "running" {
		j.mu.Unlock()
		return errors.New("Deploy is busy: wait for it, or stop it")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	j.kind, j.host, j.state, j.problem, j.url, j.log, j.cancel = kind, host, "running", "", "", nil, cancel
	j.mu.Unlock()
	go func() {
		err := work(ctx, j)
		// Stopped (Stop, or the half hour), not merely finished: asked before this cancel.
		stopped := ctx.Err() != nil
		cancel()
		j.mu.Lock()
		j.cancel = nil
		switch {
		case stopped:
			j.state, j.problem = "failed", "Stopped."
		case err != nil:
			j.state, j.problem = "failed", err.Error()
		default:
			j.state = "done"
		}
		// An install or a sign-in changes what the CLIs say.
		if kind != "deploy" {
			j.checked = nil
		}
		j.mu.Unlock()
		if err != nil {
			j.say(err.Error())
		}
	}()
	return nil
}

// runLogged runs a command, its output into the job's log.
func runLogged(ctx context.Context, j *deployJob, dir, name string, args ...string) error {
	return runLoggedInput(ctx, j, dir, "", name, args...)
}

// runLoggedInput is runLogged with input (a secret's value, never an argument).
func runLoggedInput(ctx context.Context, j *deployJob, dir, input, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	if input != "" {
		cmd.Stdin = strings.NewReader(input)
	}
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "FORCE_COLOR=0", "NO_COLOR=1", "CI=1")
	cmd.Cancel = func() error {
		killTree(cmd)
		return nil
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	cmd.Stderr = cmd.Stdout
	if err := cmd.Start(); err != nil {
		return err
	}
	scanner := bufio.NewScanner(out)
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)
	for scanner.Scan() {
		j.say(scanner.Text())
	}
	if err := cmd.Wait(); err != nil {
		return fmt.Errorf("%s %s failed (the log says why)", filepath.Base(name), strings.Join(args[:min(len(args), 2)], " "))
	}
	return nil
}

type deployHostState struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CLI       string `json:"cli"`
	Installed bool   `json:"installed"`
	Install   string `json:"install"` // the command Install runs; "" when it's installed by hand
	SignedIn  bool   `json:"signedIn"`
	Account   string `json:"account"`
	Docs      string `json:"docs"`
}

// deployHostStates says, for each host, whether its CLI is here and signed in
// (vercel whoami, wrangler whoami): asked at once, for at most 45 seconds
// (a CLI's first run of the day can be slow).
func deployHostStates(ctx context.Context) []deployHostState {
	states := make([]deployHostState, len(deployOrder))
	var wait sync.WaitGroup
	for i, id := range deployOrder {
		host := deployHosts[id]
		states[i] = deployHostState{ID: id, Name: host.Name, CLI: host.CLI, Install: strings.Join(host.Install, " "), Docs: host.Docs}
		cli, err := hostCLI(host)
		if err != nil {
			continue
		}
		states[i].Installed = true
		wait.Add(1)
		go func(state *deployHostState, args []string) {
			defer wait.Done()
			run, cancel := context.WithTimeout(ctx, 45*time.Second)
			defer cancel()
			cmd := exec.CommandContext(run, cli, args...)
			cmd.Env = append(os.Environ(), "FORCE_COLOR=0", "NO_COLOR=1", "CI=1")
			out, err := cmd.CombinedOutput()
			text := ansi.ReplaceAllString(string(out), "")
			state.SignedIn, state.Account = whoami(state.ID, text, err)
		}(&states[i], host.Whoami)
	}
	wait.Wait()
	return states
}

// whoami reads a CLI's whoami: signed in, and as whom.
func whoami(host, text string, err error) (bool, string) {
	switch host {
	case "vercel":
		if err != nil {
			return false, ""
		}
		// The last line that's a name (the rest is the CLI's banner).
		lines := strings.Split(strings.TrimSpace(text), "\n")
		for i := len(lines) - 1; i >= 0; i-- {
			line := strings.TrimSpace(lines[i])
			if line != "" && !strings.HasPrefix(line, "Vercel CLI") && !strings.Contains(line, " ") {
				return true, line
			}
		}
		return true, ""
	case "cloudflare":
		if err != nil || strings.Contains(text, "not authenticated") {
			return false, ""
		}
		if m := regexp.MustCompile(`associated with the email (\S+?)\.?\s`).FindStringSubmatch(text + " "); m != nil {
			return true, m[1]
		}
		return strings.Contains(text, "You are logged in"), ""
	case "github":
		login := strings.TrimSpace(text)
		if err != nil || login == "" || strings.ContainsAny(login, " \n") {
			return false, ""
		}
		return true, login
	}
	return false, ""
}

// deployTo builds the site for production in .duet/deploy/web, adds the
// host's adapter, and deploys it with the host's CLI.
func (e *editor) deployTo(ctx context.Context, j *deployJob, host deployHost) error {
	cli, err := hostCLI(host)
	if err != nil {
		return err
	}
	loaded, err := load(e.root)
	if err != nil {
		return err
	}
	name := siteName(loaded)
	j.say("Building the website…")
	files, diagnostics, err := compile(loaded, "web")
	if err != nil {
		return err
	}
	if files == nil {
		errs := 0
		for _, d := range diagnostics {
			if d.Severity == "error" {
				errs++
			}
		}
		return fmt.Errorf("not built: %d %s in the project (the code panel lists them)", errs, plural(errs, "error", "errors"))
	}
	dir := filepath.Join(e.root, ".duet", "deploy", "web")
	if _, err := writeOutput(dir, files); err != nil {
		return err
	}
	if host.ID == "github" {
		return e.deployPages(ctx, j, cli, loaded, name, dir, files)
	}
	j.say("npm install…")
	if err := runLogged(ctx, j, dir, "npm", "install", "--no-audit", "--no-fund"); err != nil {
		return err
	}
	j.say("npm run build…")
	if err := runLogged(ctx, j, dir, "npm", "run", "build"); err != nil {
		return err
	}
	switch host.ID {
	case "vercel":
		if err := writeKit(dir, "deploykit/vercel/build-output.mjs", "build-output.mjs", name); err != nil {
			return err
		}
		if err := runLogged(ctx, j, dir, "node", "build-output.mjs"); err != nil {
			return err
		}
		// The project on Vercel, made the first time (kept in .vercel/project.json).
		if _, err := os.Stat(filepath.Join(dir, ".vercel", "project.json")); err != nil {
			j.say("vercel link --project " + name)
			if err := runLogged(ctx, j, dir, cli, "link", "--yes", "--project", name); err != nil {
				return err
			}
		}
		if err := sendSecrets(ctx, j, e.root, dir, host, cli, files); err != nil {
			return err
		}
		j.say("vercel deploy --prebuilt --prod…")
		if err := runLogged(ctx, j, dir, cli, "deploy", "--prebuilt", "--prod", "--yes"); err != nil {
			return err
		}
	case "cloudflare":
		if err := writeKit(dir, "deploykit/cloudflare/worker.mjs", "worker.mjs", name); err != nil {
			return err
		}
		if err := writeKit(dir, "deploykit/cloudflare/wrangler.toml", "wrangler.toml", name); err != nil {
			return err
		}
		j.say("wrangler deploy…")
		if err := runLogged(ctx, j, dir, cli, "deploy"); err != nil {
			return err
		}
		// A new Worker takes secrets only once it's there: after its first deploy.
		if err := sendSecrets(ctx, j, e.root, dir, host, cli, files); err != nil {
			return err
		}
	}
	// The live address, from what the CLI printed.
	j.mu.Lock()
	pattern := regexp.MustCompile(`https://[A-Za-z0-9.-]+\.(vercel\.app|workers\.dev)[^\s"'<>()\[\]]*`)
	for i := len(j.log) - 1; i >= 0 && j.url == ""; i-- {
		if m := pattern.FindString(j.log[i]); m != "" {
			j.url = strings.TrimRight(m, ".,)]")
		}
	}
	j.mu.Unlock()
	j.say("Deployed.")
	return nil
}

// siteName is the project's name as hosts take one: lowercase, dashes.
func siteName(loaded *project.Loaded) string {
	name := strings.Trim(regexp.MustCompile(`[^a-z0-9]+`).ReplaceAllString(strings.ToLower(loaded.Config.Name), "-"), "-")
	if len(name) > 50 {
		name = strings.Trim(name[:50], "-")
	}
	if name == "" {
		name = "duet-site"
	}
	return name
}

// writeKit writes one of the kit's files into the build, filled in.
func writeKit(dir, from, to, name string) error {
	raw, err := deployKit.ReadFile(from)
	if err != nil {
		return err
	}
	text := strings.ReplaceAll(string(raw), "{{name}}", name)
	return os.WriteFile(filepath.Join(dir, to), []byte(text), 0o644)
}
