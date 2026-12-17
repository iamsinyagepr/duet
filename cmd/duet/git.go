package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// The editor's source control (Deploy's Changes): the project's git, with
// the person's own git and gh. What changed, a commit with a message (one
// Claude Code can write), pushed to GitHub, and a repo there to push to.

type gitChange struct {
	Path   string `json:"path"`
	Status string `json:"status"` // added, changed, removed, renamed
}

type gitCommit struct {
	Sha     string `json:"sha"`
	Message string `json:"message"`
	When    string `json:"when"`
}

type gitState struct {
	Repo    bool        `json:"repo"`
	Branch  string      `json:"branch"`
	GitHub  string      `json:"github"` // owner/repo, when origin is on GitHub
	Remote  string      `json:"remote"` // origin's address, when it isn't
	Changes []gitChange `json:"changes"`
	Ahead   int         `json:"ahead"` // commits not pushed
	Commits []gitCommit `json:"commits"`
	// EnvTracked: .env is in git already (ignoring it now doesn't take it out).
	EnvTracked bool `json:"envTracked"`
	Claude     bool `json:"claude"` // Claude Code is here, to write a message
}

// gitOutput runs git in the project, its output trimmed.
func gitOutput(root string, args ...string) (string, error) {
	cmd := exec.Command("git", append([]string{"-C", root}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "LC_ALL=C")
	hideWindow(cmd)
	out, err := cmd.Output()
	return strings.TrimRight(string(out), "\r\n "), err
}

func readGitState(root string) gitState {
	state := gitState{Changes: []gitChange{}, Commits: []gitCommit{}, Claude: findClaude() != ""}
	if top, err := gitOutput(root, "rev-parse", "--show-toplevel"); err != nil || !samePath(top, root) {
		return state // no repo, or the project is inside another's
	}
	state.Repo = true
	state.Branch, _ = gitOutput(root, "branch", "--show-current")
	if owner, repo, ok := githubOrigin(root); ok {
		state.GitHub = owner + "/" + repo
	} else {
		state.Remote, _ = gitOutput(root, "remote", "get-url", "origin")
	}
	if out, err := gitOutput(root, "status", "--porcelain=v1", "--untracked-files=all"); err == nil && out != "" {
		for _, line := range strings.Split(out, "\n") {
			if len(line) < 4 {
				continue
			}
			code, path := line[:2], strings.Trim(line[3:], `"`)
			status := "changed"
			switch {
			case code == "??" || strings.Contains(code, "A"):
				status = "added"
			case strings.Contains(code, "D"):
				status = "removed"
			case strings.Contains(code, "R"):
				status = "renamed"
				if _, to, ok := strings.Cut(path, " -> "); ok {
					path = strings.Trim(to, `"`)
				}
			}
			state.Changes = append(state.Changes, gitChange{Path: path, Status: status})
		}
	}
	if out, err := gitOutput(root, "rev-list", "--count", "@{upstream}..HEAD"); err == nil {
		state.Ahead = atoiOr(out, 0)
	} else if state.GitHub != "" || state.Remote != "" {
		// Never pushed: every commit is ahead.
		if out, err := gitOutput(root, "rev-list", "--count", "HEAD"); err == nil {
			state.Ahead = atoiOr(out, 0)
		}
	}
	if out, err := gitOutput(root, "log", "-15", "--format=%h%x1f%s%x1f%cI"); err == nil && out != "" {
		for _, line := range strings.Split(out, "\n") {
			if parts := strings.Split(line, "\x1f"); len(parts) == 3 {
				state.Commits = append(state.Commits, gitCommit{Sha: parts[0], Message: parts[1], When: parts[2]})
			}
		}
	}
	if out, _ := gitOutput(root, "ls-files", ".env"); out != "" {
		state.EnvTracked = true
	}
	return state
}

func samePath(a, b string) bool {
	clean := func(p string) string { return strings.ToLower(filepath.Clean(filepath.FromSlash(p))) }
	return clean(a) == clean(b)
}

func atoiOr(text string, or int) int {
	n := 0
	for _, r := range strings.TrimSpace(text) {
		if r < '0' || r > '9' {
			return or
		}
		n = n*10 + int(r-'0')
	}
	return n
}

// serveGit answers the editor's source control:
//
//	GET  /__duet/git    gitState
//	POST /__duet/git    {"action": "commit", "message", "push"} | {"action": "message"} | {"action": "setup", "private"}
func (e *editor) serveGit(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		reply(w, http.StatusOK, readGitState(e.root))
		return
	}
	if r.Method != http.MethodPost {
		problem(w, http.StatusMethodNotAllowed, "GET or POST")
		return
	}
	var body struct {
		Action  string `json:"action"`
		Message string `json:"message"`
		Push    bool   `json:"push"`
		Private bool   `json:"private"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(&body); err != nil {
		problem(w, http.StatusBadRequest, "bad request")
		return
	}
	switch body.Action {
	case "message":
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
		defer cancel()
		message, err := e.writeCommitMessage(ctx)
		if err != nil {
			problem(w, http.StatusBadGateway, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]string{"message": message})
	case "commit":
		// Committing (and pushing) is the job's, so its log shows the push.
		message := strings.TrimSpace(body.Message)
		if message == "" {
			problem(w, http.StatusBadRequest, "a commit needs a message")
			return
		}
		push := body.Push
		if err := e.deploy.start("commit", "", func(ctx context.Context, j *deployJob) error {
			_, err := e.commitChanges(ctx, j, message, push)
			return err
		}); err != nil {
			problem(w, http.StatusConflict, err.Error())
			return
		}
		reply(w, http.StatusOK, e.deploy.status())
	case "setup":
		private := body.Private
		if err := e.deploy.start("setup", "", func(ctx context.Context, j *deployJob) error {
			return e.setupGitHub(ctx, j, private)
		}); err != nil {
			problem(w, http.StatusConflict, err.Error())
			return
		}
		reply(w, http.StatusOK, e.deploy.status())
	default:
		problem(w, http.StatusBadRequest, "action is commit, message or setup")
	}
}

// commitChanges commits everything that changed (.env stays out: it's
// ignored), and pushes when asked and there's somewhere to push. It gives
// the commit's short sha ("" when nothing had changed).
func (e *editor) commitChanges(ctx context.Context, j *deployJob, message string, push bool) (string, error) {
	state := readGitState(e.root)
	if !state.Repo {
		return "", errors.New("the project isn't in git yet: set up GitHub first")
	}
	if err := ensureIgnored(e.root); err != nil {
		return "", err
	}
	sha := ""
	if len(readGitState(e.root).Changes) > 0 {
		j.say("git commit: " + firstLine(message))
		if err := runLogged(ctx, j, e.root, "git", "add", "-A"); err != nil {
			return "", err
		}
		if err := runLogged(ctx, j, e.root, "git", "commit", "-q", "-m", message); err != nil {
			return "", err
		}
		sha, _ = gitOutput(e.root, "rev-parse", "--short", "HEAD")
	}
	if push && (state.GitHub != "" || state.Remote != "") {
		j.say("git push…")
		args := []string{"push", "-u", "origin", "HEAD"}
		if state.GitHub != "" {
			// Signed in with gh: it answers for git too.
			if gh, err := hostCLI(deployHosts["github"]); err == nil {
				args = append([]string{"-c", "credential.helper=", "-c", "credential.helper=!\"" + filepath.ToSlash(gh) + "\" auth git-credential"}, args...)
			}
		}
		if err := runLogged(ctx, j, e.root, "git", args...); err != nil {
			return sha, err
		}
	}
	return sha, nil
}

func firstLine(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	return line
}

// setupGitHub puts the project in git, and on GitHub: a repo named after
// it in the person's account (gh repo create), private unless asked, its
// first commit pushed there.
func (e *editor) setupGitHub(ctx context.Context, j *deployJob, private bool) error {
	gh, err := hostCLI(deployHosts["github"])
	if err != nil {
		return errors.New("the GitHub CLI (gh) isn't installed: Deploy's GitHub Pages tab installs it")
	}
	if login, err := ghOut(ctx, gh, "", "api", "user", "--jq", ".login"); err != nil || login == "" {
		return errors.New("gh isn't signed in: sign in on Deploy's GitHub Pages tab first")
	}
	if err := ensureIgnored(e.root); err != nil {
		return err
	}
	if !readGitState(e.root).Repo {
		j.say("git init")
		if err := runLogged(ctx, j, e.root, "git", "init", "-q", "-b", "main"); err != nil {
			return err
		}
	}
	state := readGitState(e.root)
	if len(state.Commits) == 0 || len(state.Changes) > 0 {
		message := "The project"
		if len(state.Commits) > 0 {
			message = "Changes before GitHub"
		}
		if _, err := e.commitChanges(ctx, j, message, false); err != nil {
			return err
		}
	}
	if state.GitHub != "" || state.Remote != "" {
		j.say("It has a remote already: pushing there.")
		_, err := e.commitChanges(ctx, j, "-", true)
		return err
	}
	loaded, err := load(e.root)
	if err != nil {
		return err
	}
	visibility := "--public"
	if private {
		visibility = "--private"
	}
	name := siteName(loaded)
	j.say("gh repo create " + name + " " + visibility)
	return runLogged(ctx, j, e.root, gh, "repo", "create", name, visibility, "--source", ".", "--remote", "origin", "--push")
}

// writeCommitMessage has Claude Code (the person's own) write a commit
// message for what changed: one short call, no tools, nothing kept.
func (e *editor) writeCommitMessage(ctx context.Context) (string, error) {
	claude := findClaude()
	if claude == "" {
		return "", errors.New("Claude Code isn't installed here")
	}
	state := readGitState(e.root)
	if !state.Repo || len(state.Changes) == 0 {
		return "", errors.New("nothing has changed since the last commit")
	}
	var what strings.Builder
	what.WriteString("Files:\n")
	for _, c := range state.Changes {
		what.WriteString("  " + c.Status + " " + c.Path + "\n")
	}
	diff, _ := gitOutput(e.root, "diff", "HEAD", "--no-color", "--no-ext-diff", "--", ".", ":(exclude).env")
	if diff == "" {
		diff, _ = gitOutput(e.root, "diff", "--no-color", "--no-ext-diff", "--", ".", ":(exclude).env")
	}
	// New files aren't in the diff: their start is.
	for _, c := range state.Changes {
		if c.Status == "added" && c.Path != ".env" && what.Len() < 12000 {
			if raw, err := os.ReadFile(filepath.Join(e.root, filepath.FromSlash(c.Path))); err == nil && len(raw) < 200000 {
				head := string(raw)
				if len(head) > 1500 {
					head = head[:1500] + "\n…"
				}
				what.WriteString("\nNew file " + c.Path + ":\n" + head + "\n")
			}
		}
	}
	if len(diff) > 30000 {
		diff = diff[:30000] + "\n… (cut)"
	}
	what.WriteString("\nDiff:\n" + diff)

	prompt := "Write a git commit message for these changes to a Duet project (an app and website written in .duet files). " +
		"A subject line of at most 72 characters, in the imperative, saying what changed for the people using the app; " +
		"then, only if it helps, a blank line and a few short lines. Reply with the message only: no quotes, no code fences."
	cmd := exec.CommandContext(ctx, claude, "-p", prompt, "--model", "haiku", "--tools", "", "--no-session-persistence",
		"--strict-mcp-config", "--disable-slash-commands", "--output-format", "text")
	cmd.Dir = e.root
	cmd.Env = append(os.Environ(), "ENABLE_CLAUDEAI_MCP_SERVERS=false", "CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1")
	cmd.Stdin = strings.NewReader(what.String())
	hideWindow(cmd)
	out, err := cmd.Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) && len(exit.Stderr) > 0 {
			return "", errors.New("Claude Code: " + firstLine(string(exit.Stderr)))
		}
		return "", errors.New("Claude Code didn't answer: " + err.Error())
	}
	message := strings.TrimSpace(strings.Trim(strings.TrimSpace(strings.ReplaceAll(string(out), "\r\n", "\n")), "`"))
	if message == "" {
		return "", errors.New("Claude Code wrote no message")
	}
	return message, nil
}
