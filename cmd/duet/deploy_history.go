package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/iamsinyagepr/duet/project"
)

// secretUse finds a secret the site's server sends, in its compiled specs.
var secretUse = regexp.MustCompile(`"secret":\s*"([A-Za-z_][A-Za-z0-9_]*)"`)

// A deploy, as Deploy's History lists it: kept in .duet/deploys.json, this
// computer's (.duet is out of git), newest first, the last 100.
type deployRecord struct {
	Host    string `json:"host"`
	When    string `json:"when"`
	Took    int    `json:"took"`  // seconds
	State   string `json:"state"` // done, failed
	URL     string `json:"url,omitempty"`
	Problem string `json:"problem,omitempty"`
	// Commit is what was deployed: HEAD's short sha and subject, and Dirty
	// when the project had changes not committed.
	Commit  string `json:"commit,omitempty"`
	Message string `json:"message,omitempty"`
	Dirty   bool   `json:"dirty,omitempty"`
}

var historyMu sync.Mutex

func historyFile(root string) string { return filepath.Join(root, ".duet", "deploys.json") }

func readHistory(root string) []deployRecord {
	historyMu.Lock()
	defer historyMu.Unlock()
	var records []deployRecord
	if raw, err := os.ReadFile(historyFile(root)); err == nil {
		json.Unmarshal(raw, &records)
	}
	if records == nil {
		records = []deployRecord{}
	}
	return records
}

func addHistory(root string, record deployRecord) {
	records := readHistory(root)
	historyMu.Lock()
	defer historyMu.Unlock()
	records = append([]deployRecord{record}, records...)
	if len(records) > 100 {
		records = records[:100]
	}
	raw, _ := json.MarshalIndent(records, "", "  ")
	os.MkdirAll(filepath.Dir(historyFile(root)), 0o755)
	os.WriteFile(historyFile(root), raw, 0o644)
}

// serveDeployHistory is GET /__duet/deploy/history.
func (e *editor) serveDeployHistory(w http.ResponseWriter, r *http.Request) {
	reply(w, http.StatusOK, readHistory(e.root))
}

// deployRecorded is a deploy, after committing (and pushing) what changed
// when there's a message, kept in the history.
func (e *editor) deployRecorded(ctx context.Context, j *deployJob, host deployHost, message string) error {
	started := time.Now()
	record := deployRecord{Host: host.ID, When: started.UTC().Format(time.RFC3339)}
	err := func() error {
		if message != "" {
			if _, err := e.commitChanges(ctx, j, message, true); err != nil {
				return err
			}
		}
		if state := readGitState(e.root); state.Repo {
			record.Dirty = len(state.Changes) > 0
			if len(state.Commits) > 0 {
				record.Commit, record.Message = state.Commits[0].Sha, state.Commits[0].Message
			}
		}
		// What ships: kept once it's live, for what changes after (deploy_changes.go).
		shipped := captureFiles(e.root)
		if err := e.deployTo(ctx, j, host); err != nil {
			return err
		}
		if err := saveDeployed(e.root, host.ID, record.When, shipped); err != nil {
			j.say("(What was deployed couldn't be kept, for comparing later: " + err.Error() + ")")
		}
		return nil
	}()
	record.Took = int(time.Since(started).Seconds())
	j.mu.Lock()
	record.URL = j.url
	j.mu.Unlock()
	record.State = "done"
	if err != nil {
		record.State, record.Problem = "failed", err.Error()
		if ctx.Err() != nil {
			record.Problem = "Stopped."
		}
	}
	addHistory(e.root, record)
	return err
}

// sendSecrets gives the host the .env values the site's server sends
// (Http(secret: "NAME"), as SECRET_<NAME>): Vercel's
// production environment (vercel env add, sensitive), the Worker's secrets
// (wrangler secret bulk). Values go on the CLI's input, never its arguments.
func sendSecrets(ctx context.Context, j *deployJob, root, dir string, host deployHost, cli string, files []outFile) error {
	used := map[string]bool{}
	for _, f := range files {
		if strings.HasSuffix(f.Path, ".server.ts") {
			for _, m := range secretUse.FindAllStringSubmatch(f.Content, -1) {
				used[m[1]] = true
			}
		}
	}
	env, err := project.ReadEnv(root)
	if err != nil || len(used) == 0 {
		return err
	}
	var names, missing []string
	for name := range used {
		if env[name] != "" {
			names = append(names, name)
		} else {
			missing = append(missing, name)
		}
	}
	sort.Strings(names)
	sort.Strings(missing)
	if len(missing) > 0 {
		j.say("Not in .env (the site sends them): " + strings.Join(missing, ", ") + " — add them in Secrets (.env), or on " + host.Name + " as SECRET_<NAME>.")
	}
	if len(names) == 0 {
		return nil
	}
	switch host.ID {
	case "vercel":
		for _, name := range names {
			j.say("vercel env add SECRET_" + name + " (from .env)")
			if err := runLoggedInput(ctx, j, dir, env[name], cli, "env", "add", "SECRET_"+name, "production", "--force", "--sensitive", "--yes"); err != nil {
				return err
			}
		}
	case "cloudflare":
		secrets := map[string]string{}
		for _, name := range names {
			secrets["SECRET_"+name] = env[name]
		}
		raw, _ := json.Marshal(secrets)
		file := filepath.Join(root, ".duet", "deploy", "secrets.json")
		if err := os.WriteFile(file, raw, 0o600); err != nil {
			return err
		}
		defer os.Remove(file)
		j.say(fmt.Sprintf("wrangler secret bulk: %d from .env", len(names)))
		if err := runLogged(ctx, j, dir, cli, "secret", "bulk", file); err != nil {
			return err
		}
	}
	return nil
}
