package main

// duet add, duet install and duet remove: the Duet packages a project uses
// (see project/packages.go). A package comes from a folder or a git
// repository; its files are copied into packages/<name>/, committed
// with the project, and duet.lock pins where each came from: its commit
// and its content's hash.

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	"github.com/iamsinyagepr/duet/project"
)

// lockFile is duet.lock.
type lockFile struct {
	Packages map[string]lockEntry `json:"packages"`
}

// lockEntry is one package as it was installed.
type lockEntry struct {
	// Source is what duet.json's use says: a folder, or a git address with @version.
	Source  string `json:"source"`
	Version string `json:"version,omitempty"`
	// Commit is the git commit the files came from (none for a folder).
	Commit string `json:"commit,omitempty"`
	// Hash is the package's content, as project.PackageHash counts it.
	Hash string `json:"hash"`
}

func readLock(root string) (lockFile, error) {
	lock := lockFile{Packages: map[string]lockEntry{}}
	raw, err := os.ReadFile(filepath.Join(root, project.LockFile))
	if errors.Is(err, os.ErrNotExist) {
		return lock, nil
	}
	if err != nil {
		return lock, err
	}
	if err := json.Unmarshal(raw, &lock); err != nil {
		return lock, fmt.Errorf("%s: %w", project.LockFile, err)
	}
	if lock.Packages == nil {
		lock.Packages = map[string]lockEntry{}
	}
	return lock, nil
}

func writeLock(root string, lock lockFile) error {
	raw, err := json.MarshalIndent(lock, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(root, project.LockFile), append(raw, '\n'), 0o644)
}

// setUse writes duet.json's use: name → source, or name removed when source is "".
func setUse(root, name, source string) error {
	path := project.ConfigIn(root)
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var config project.Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return fmt.Errorf("%s: %w", filepath.Base(path), err)
	}
	use := config.Use
	if use == nil {
		use = map[string]string{}
	}
	if source == "" {
		delete(use, name)
	} else {
		use[name] = source
	}
	value, err := json.Marshal(use)
	if err != nil {
		return err
	}
	next, err := withJSONKey(raw, "use", value)
	if err != nil {
		return fmt.Errorf("%s %w", filepath.Base(path), err)
	}
	return os.WriteFile(path, next, 0o644)
}

// isFolderSource is whether a package source is a folder (else a git address).
func isFolderSource(root, source string) bool {
	if strings.HasPrefix(source, ".") || filepath.IsAbs(source) {
		return true
	}
	info, err := os.Stat(filepath.Join(root, source))
	return err == nil && info.IsDir()
}

// gitAddress splits a git source into what to clone and which version:
// github.com/x/y@v1.2.0 is https://github.com/x/y at v1.2.0.
func gitAddress(source string) (url, version string) {
	url = source
	if at := strings.LastIndex(source, "@"); at > strings.LastIndex(source, "/") && at > 0 {
		url, version = source[:at], source[at+1:]
	}
	if !strings.Contains(url, "://") && !strings.HasPrefix(url, "git@") {
		url = "https://" + url
	}
	return url, version
}

// git runs git in dir, saying what went wrong in git's own words.
func git(dir string, args ...string) (string, error) {
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	if gitQuiet {
		// Asked from the editor: no terminal to answer a password prompt in.
		cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			return "", errors.New("installing a package from git needs git: install it, or add the package from a folder")
		}
		return "", fmt.Errorf("git %s: %s", strings.Join(args, " "), strings.TrimSpace(stderr.String()))
	}
	return strings.TrimSpace(string(out)), nil
}

// fetch puts the package a source names in a folder: the folder itself, or
// a temporary checkout of the git commit (ref: a version, or a commit when
// installing from duet.lock). done removes the checkout.
func fetch(root, source, ref string) (dir, commit string, done func(), err error) {
	done = func() {}
	if isFolderSource(root, source) {
		dir = source
		if !filepath.IsAbs(dir) {
			dir = filepath.Join(root, dir)
		}
		return dir, "", done, nil
	}
	url, version := gitAddress(source)
	if ref == "" {
		ref = version
	}
	if ref == "" {
		ref = "HEAD"
	}
	tmp, err := os.MkdirTemp("", "duet-package-")
	if err != nil {
		return "", "", done, err
	}
	done = func() { os.RemoveAll(tmp) }
	for _, args := range [][]string{
		{"init", "--quiet"},
		{"fetch", "--quiet", "--depth", "1", url, ref},
		{"-c", "advice.detachedHead=false", "checkout", "--quiet", "FETCH_HEAD"},
	} {
		if _, err := git(tmp, args...); err != nil {
			done()
			return "", "", func() {}, err
		}
	}
	commit, err = git(tmp, "rev-parse", "HEAD")
	if err != nil {
		done()
		return "", "", func() {}, err
	}
	return tmp, commit, done, nil
}

// copyPackage replaces packages/<name> with the package's files.
func copyPackage(root, from, name string) error {
	files, err := project.PackageFiles(from)
	if err != nil {
		return err
	}
	into := filepath.Join(root, filepath.FromSlash(project.PackagesDir), name)
	if err := os.RemoveAll(into); err != nil {
		return err
	}
	for _, rel := range files {
		raw, err := os.ReadFile(filepath.Join(from, filepath.FromSlash(rel)))
		if err != nil {
			return err
		}
		to := filepath.Join(into, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(to, raw, 0o644); err != nil {
			return err
		}
	}
	return nil
}

// installPackage fetches a source and copies its package in: its lock entry.
func installPackage(root, source, ref string) (string, lockEntry, error) {
	dir, commit, done, err := fetch(root, source, ref)
	if err != nil {
		return "", lockEntry{}, err
	}
	defer done()
	pkg, err := project.ReadPackage(dir)
	if err != nil {
		return "", lockEntry{}, err
	}
	if same, _ := filepath.Abs(dir); same == root {
		return "", lockEntry{}, errors.New("a project can't use itself as a package")
	}
	if err := copyPackage(root, dir, pkg.Name); err != nil {
		return "", lockEntry{}, err
	}
	hash, err := project.PackageHash(filepath.Join(root, filepath.FromSlash(project.PackagesDir), pkg.Name))
	if err != nil {
		return "", lockEntry{}, err
	}
	if len(pkg.Config.Use) > 0 {
		fmt.Fprintf(os.Stderr, "duet: %s uses packages of its own (%s): add them to this project too\n", pkg.Name, strings.Join(sortedKeys(pkg.Config.Use), ", "))
	}
	version := ""
	if pkg.Config.Package != nil {
		version = pkg.Config.Package.Version
	}
	return pkg.Name, lockEntry{Source: source, Version: version, Commit: commit, Hash: hash}, nil
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// runAdd is duet add <folder | git address[@version]>.
func runAdd(args []string) error {
	flags := flag.NewFlagSet("add", flag.ExitOnError)
	flags.Parse(args)
	if flags.NArg() != 1 {
		return errors.New("duet add <folder | github.com/owner/repo[@version]>: the package to use")
	}
	root, err := project.Find(".")
	if err != nil {
		return err
	}
	name, entry, err := addPackage(root, flags.Arg(0))
	if err != nil {
		return err
	}
	// Loading says now, not at the next build, if its names clash with the project's.
	if _, err := project.Load(root); err != nil {
		fmt.Fprintf(os.Stderr, "duet: added %s, but the project doesn't load with it: %v\n", name, err)
	}
	pinned := entry.Version
	if entry.Commit != "" {
		pinned = strings.TrimSpace(pinned + " " + entry.Commit[:min(12, len(entry.Commit))])
	}
	fmt.Printf("added %s %s, in %s/%s (commit it with the project)\n", name, pinned, project.PackagesDir, name)
	return nil
}

// runInstall is duet install: every package duet.json uses, as duet.lock
// pins it; one that isn't pinned yet is fetched and pinned. --update
// fetches each from its source again and pins what it is now.
func runInstall(args []string) error {
	flags := flag.NewFlagSet("install", flag.ExitOnError)
	update := flags.Bool("update", false, "fetch each package from its source again (its version, or the newest commit) and pin that")
	flags.Parse(args)
	root, err := project.Find(".")
	if err != nil {
		return err
	}
	raw, err := os.ReadFile(project.ConfigIn(root))
	if err != nil {
		return err
	}
	var config project.Config
	if err := json.Unmarshal(raw, &config); err != nil {
		return err
	}
	lock, err := readLock(root)
	if err != nil {
		return err
	}
	next := lockFile{Packages: map[string]lockEntry{}}
	for _, name := range sortedKeys(config.Use) {
		source := config.Use[name]
		pinned, isPinned := lock.Packages[name]
		folder := filepath.Join(root, filepath.FromSlash(project.PackagesDir), name)
		// A folder is copied again every time: it has no commit to pin, and
		// is most often a package being worked on beside the project.
		if isPinned && pinned.Source == source && !*update && !isFolderSource(root, source) {
			if hash, err := project.PackageHash(folder); err == nil && hash == pinned.Hash {
				next.Packages[name] = pinned
				fmt.Printf("%s: as pinned\n", name)
				continue
			}
		}
		ref := ""
		if isPinned && pinned.Source == source && !*update {
			ref = pinned.Commit
		}
		got, entry, err := installPackage(root, source, ref)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		if got != name {
			return fmt.Errorf("%s: %s holds the package %s: fix duet.json's use", name, source, got)
		}
		if isPinned && ref != "" && entry.Hash != pinned.Hash {
			return fmt.Errorf("%s: the files at commit %s aren't the ones duet.lock pinned (its hash differs): run duet install --update to pin what's there now", name, ref)
		}
		next.Packages[name] = entry
		fmt.Printf("%s: installed %s\n", name, entry.Version)
	}
	// Packages the project no longer uses: their folders go too.
	if entries, err := os.ReadDir(filepath.Join(root, filepath.FromSlash(project.PackagesDir))); err == nil {
		for _, entry := range entries {
			if _, used := config.Use[entry.Name()]; entry.IsDir() && !used {
				os.RemoveAll(filepath.Join(root, filepath.FromSlash(project.PackagesDir), entry.Name()))
				fmt.Printf("%s: removed (duet.json doesn't use it)\n", entry.Name())
			}
		}
	}
	return writeLock(root, next)
}

// runRemove is duet remove <name>.
func runRemove(args []string) error {
	if len(args) != 1 {
		return errors.New("duet remove <package>: the package to stop using")
	}
	name := args[0]
	root, err := project.Find(".")
	if err != nil {
		return err
	}
	if err := removePackage(root, name); err != nil {
		return err
	}
	fmt.Printf("removed %s\n", name)
	return nil
}

// addPackage fetches a package and starts using it: its files in
// packages/<name>, pinned in duet.lock, named in duet.json's use (duet add,
// and the editor's Packages).
func addPackage(root, source string) (string, lockEntry, error) {
	name, entry, err := installPackage(root, source, "")
	if err != nil {
		return "", lockEntry{}, err
	}
	lock, err := readLock(root)
	if err != nil {
		return "", lockEntry{}, err
	}
	lock.Packages[name] = entry
	if err := writeLock(root, lock); err != nil {
		return "", lockEntry{}, err
	}
	if err := setUse(root, name, source); err != nil {
		return "", lockEntry{}, err
	}
	return name, entry, nil
}

// removePackage stops using a package: out of duet.json, duet.lock and packages/.
func removePackage(root, name string) error {
	if err := setUse(root, name, ""); err != nil {
		return err
	}
	lock, err := readLock(root)
	if err != nil {
		return err
	}
	delete(lock.Packages, name)
	if err := writeLock(root, lock); err != nil {
		return err
	}
	return os.RemoveAll(filepath.Join(root, filepath.FromSlash(project.PackagesDir), name))
}
