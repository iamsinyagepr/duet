package main

import (
	"bytes"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/iamsinyagepr/duet/project"
)

// What changed since a deploy, and each file as it was then and as it is
// now: Deploy's "changes" and "diff". A deploy that worked keeps a copy of
// the project's files as it shipped them, in .duet/deployed/<host>/ (this
// computer's: .duet is out of git). Before the first such copy, a deploy
// recorded with a commit is compared with that commit, in git.

// deployedFile is a file as one deploy shipped it: in files/ under its
// host's folder, unless it was over keepLimit (its hash alone, then).
const keepLimit = 4 << 20

type deployedManifest struct {
	When  string            `json:"when"`
	Files map[string]string `json:"files"` // slash path → sha256 hex
}

func deployedDir(root, host string) string { return filepath.Join(root, ".duet", "deployed", host) }

// projectFiles is the project's files (isProjectFile), by slash path,
// without its .env: its secrets aren't shown, or copied.
func projectFiles(root string) map[string]string {
	files := map[string]string{}
	for path := range snapshot(root) {
		if path == project.EnvFile(root) {
			continue
		}
		if rel, err := filepath.Rel(root, path); err == nil {
			files[filepath.ToSlash(rel)] = path
		}
	}
	return files
}

// captureFiles is the project's files as they are now: what a deploy
// starting now ships.
func captureFiles(root string) map[string][]byte {
	captured := map[string][]byte{}
	for rel, path := range projectFiles(root) {
		if raw, err := os.ReadFile(path); err == nil {
			captured[rel] = raw
		}
	}
	return captured
}

func sha256Hex(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// saveDeployed keeps what a deploy that worked shipped, as its host's copy.
func saveDeployed(root, host, when string, files map[string][]byte) error {
	dir := deployedDir(root, host)
	next := dir + ".new"
	os.RemoveAll(next)
	manifest := deployedManifest{When: when, Files: map[string]string{}}
	for rel, raw := range files {
		manifest.Files[rel] = sha256Hex(raw)
		if len(raw) > keepLimit {
			continue
		}
		target := filepath.Join(next, "files", filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(target, raw, 0o644); err != nil {
			return err
		}
	}
	raw, _ := json.MarshalIndent(manifest, "", "  ")
	if err := os.MkdirAll(next, 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(next, "manifest.json"), raw, 0o644); err != nil {
		return err
	}
	os.RemoveAll(dir)
	return os.Rename(next, dir)
}

// deployBase is what a deploy shipped: its files' hashes, and each one's
// content (before), read on demand.
type deployBase struct {
	host  string
	when  string
	exact bool // a copy of what shipped; else a commit's files (it may have had changes not committed)
	files map[string]string
	same  func(rel string, now []byte) bool
	read  func(rel string) ([]byte, bool)
}

// baseFor is the last deploy to host that worked ("": the last to any host).
func baseFor(root, host string) *deployBase {
	var record *deployRecord
	for _, each := range readHistory(root) {
		if each.State == "done" && (host == "" || each.Host == host) {
			each := each
			record = &each
			break
		}
	}
	if record == nil {
		return nil
	}
	host = record.Host
	if raw, err := os.ReadFile(filepath.Join(deployedDir(root, host), "manifest.json")); err == nil {
		var manifest deployedManifest
		if json.Unmarshal(raw, &manifest) == nil && manifest.Files != nil {
			dir := filepath.Join(deployedDir(root, host), "files")
			return &deployBase{
				host: host, when: manifest.When, exact: true, files: manifest.Files,
				same: func(rel string, now []byte) bool { return sha256Hex(now) == manifest.Files[rel] },
				read: func(rel string) ([]byte, bool) {
					raw, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(rel)))
					return raw, err == nil
				},
			}
		}
	}
	return gitBase(root, record)
}

// gitBase is a deploy's commit, as git has it, for a deploy made before
// Deploy kept copies. A commit never changes: its files and their contents
// are read once (gitCommits), so comparing again is quick.
func gitBase(root string, record *deployRecord) *deployBase {
	if record.Commit == "" {
		return nil
	}
	commit := gitCommitFiles(root, record.Commit)
	if commit == nil {
		return nil
	}
	return &deployBase{
		host: record.Host, when: record.When, exact: !record.Dirty, files: commit.files,
		same: func(rel string, now []byte) bool {
			// As committed, or checked out with Windows line endings (core.autocrlf).
			return gitBlob(now) == commit.files[rel] || gitBlob(bytes.ReplaceAll(now, []byte("\r\n"), []byte("\n"))) == commit.files[rel]
		},
		read: commit.read,
	}
}

type deployedCommit struct {
	root, sha string
	files     map[string]string // slash path → blob sha
	mu        sync.Mutex
	contents  map[string][]byte
}

var gitCommits = struct {
	sync.Mutex
	byKey map[string]*deployedCommit
}{byKey: map[string]*deployedCommit{}}

// gitCommitFiles is a commit's project files (isProjectFile, no .env), read once.
func gitCommitFiles(root, sha string) *deployedCommit {
	key := root + "|" + sha
	gitCommits.Lock()
	defer gitCommits.Unlock()
	if kept, ok := gitCommits.byKey[key]; ok {
		return kept
	}
	if top, err := gitOutput(root, "rev-parse", "--show-toplevel"); err != nil || !samePath(top, root) {
		return nil // no repo, or the project is inside another's
	}
	listing, err := gitOutput(root, "ls-tree", "-r", "--full-name", sha)
	if err != nil {
		return nil
	}
	commit := &deployedCommit{root: root, sha: sha, files: map[string]string{}, contents: map[string][]byte{}}
	for _, line := range strings.Split(listing, "\n") {
		meta, rel, ok := strings.Cut(line, "\t")
		fields := strings.Fields(meta)
		if !ok || len(fields) != 3 || fields[1] != "blob" {
			continue
		}
		path := filepath.Join(root, filepath.FromSlash(rel))
		if isProjectFile(root, path) && path != project.EnvFile(root) {
			commit.files[rel] = fields[2]
		}
	}
	gitCommits.byKey[key] = commit
	return commit
}

// read is a file as the commit has it, asked of git once.
func (c *deployedCommit) read(rel string) ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if raw, ok := c.contents[rel]; ok {
		return raw, true
	}
	cmd := exec.Command("git", "-C", c.root, "cat-file", "blob", c.files[rel])
	hideWindow(cmd)
	out, err := cmd.Output()
	if err != nil || c.files[rel] == "" {
		return nil, false
	}
	c.contents[rel] = out
	return out, true
}

func gitBlob(raw []byte) string {
	h := sha1.New()
	fmt.Fprintf(h, "blob %d\x00", len(raw))
	h.Write(raw)
	return hex.EncodeToString(h.Sum(nil))
}

func isBinary(raw []byte) bool {
	head := raw
	if len(head) > 8000 {
		head = head[:8000]
	}
	return bytes.IndexByte(head, 0) >= 0 || !utf8.Valid(raw)
}

type deployChange struct {
	Path   string `json:"path"`
	State  string `json:"state"` // added, changed, removed
	Binary bool   `json:"binary,omitempty"`
}

// deployChanges is what changed since base: each file added, changed or removed.
func deployChanges(root string, base *deployBase) []deployChange {
	changes := []deployChange{}
	now := projectFiles(root)
	for rel, path := range now {
		raw, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		if _, was := base.files[rel]; !was {
			changes = append(changes, deployChange{Path: rel, State: "added", Binary: isBinary(raw)})
		} else if !base.same(rel, raw) {
			changes = append(changes, deployChange{Path: rel, State: "changed", Binary: isBinary(raw)})
		}
	}
	for rel := range base.files {
		if _, still := now[rel]; !still {
			changes = append(changes, deployChange{Path: rel, State: "removed"})
		}
	}
	sort.Slice(changes, func(a, b int) bool { return changes[a].Path < changes[b].Path })
	return changes
}

// changesCache is the last answer for each host asked, kept while the
// project's files and the deploy history are as they were: the bar asks
// after every edit, and the answer is the same until something changes.
var changesCache = struct {
	sync.Mutex
	byHost map[string]cachedChanges
}{byHost: map[string]cachedChanges{}}

type cachedChanges struct {
	key    string
	answer map[string]any
}

// changesKey fingerprints what an answer depends on: each file's size and
// time, and the history's.
func changesKey(root string) string {
	seen := snapshot(root)
	paths := make([]string, 0, len(seen))
	for path := range seen {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	h := sha256.New()
	for _, path := range paths {
		fmt.Fprintf(h, "%s\x00%s\n", path, seen[path])
	}
	if info, err := os.Stat(historyFile(root)); err == nil {
		fmt.Fprintf(h, "history %d %d", info.Size(), info.ModTime().UnixNano())
	}
	return hex.EncodeToString(h.Sum(nil))
}

// serveDeployChanges is GET /__duet/deploy/changes?host=: what changed
// since the last deploy (to host, or to any) that worked.
func (e *editor) serveDeployChanges(w http.ResponseWriter, r *http.Request) {
	host := r.URL.Query().Get("host")
	key := changesKey(e.root)
	changesCache.Lock()
	kept, ok := changesCache.byHost[host]
	changesCache.Unlock()
	if ok && kept.key == key {
		reply(w, http.StatusOK, kept.answer)
		return
	}
	answer := map[string]any{"deployed": false, "files": []deployChange{}}
	if base := baseFor(e.root, host); base != nil {
		answer = map[string]any{"deployed": true, "host": base.host, "when": base.when, "exact": base.exact, "files": deployChanges(e.root, base)}
	}
	changesCache.Lock()
	changesCache.byHost[host] = cachedChanges{key: key, answer: answer}
	changesCache.Unlock()
	reply(w, http.StatusOK, answer)
}

// serveDeployDiff is GET /__duet/deploy/diff?host=&path=: a file as the
// last deploy shipped it (before) and as it is now (after).
func (e *editor) serveDeployDiff(w http.ResponseWriter, r *http.Request) {
	rel := filepath.ToSlash(filepath.Clean(filepath.FromSlash(r.URL.Query().Get("path"))))
	if rel == "." || strings.HasPrefix(rel, "../") || rel == ".." || filepath.IsAbs(rel) || strings.Contains(rel, ":") {
		problem(w, http.StatusBadRequest, "path is one of the project's files")
		return
	}
	base := baseFor(e.root, r.URL.Query().Get("host"))
	now := projectFiles(e.root)
	path, isNow := now[rel]
	wasThen := false
	if base != nil {
		_, wasThen = base.files[rel]
	}
	if !isNow && !wasThen {
		problem(w, http.StatusNotFound, rel+" isn't one of the project's files")
		return
	}
	answer := map[string]any{"path": rel, "before": "", "after": "", "binary": false, "added": !wasThen, "removed": !isNow}
	if wasThen {
		before, ok := base.read(rel)
		if !ok {
			answer["tooLarge"] = true
		} else if isBinary(before) {
			answer["binary"] = true
		} else {
			answer["before"] = string(before)
		}
	}
	if isNow {
		if after, err := os.ReadFile(path); err == nil {
			if isBinary(after) {
				answer["binary"] = true
			} else if len(after) > keepLimit {
				answer["tooLarge"] = true
			} else {
				answer["after"] = string(after)
			}
		}
	}
	if answer["binary"] == true {
		answer["before"], answer["after"] = "", ""
	}
	reply(w, http.StatusOK, answer)
}
