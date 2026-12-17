package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDeployChanges(t *testing.T) {
	root := t.TempDir()
	write := func(rel, text string) {
		path := filepath.Join(root, filepath.FromSlash(rel))
		os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("duet.json", `{"name": "T"}`)
	write("pages/home.duet", "Page(name: \"Home\")\n")
	write("pages/old.duet", "Page(name: \"Old\")\n")
	write(".env", "SECRET=x\n")
	if baseFor(root, "") != nil {
		t.Fatal("a base before any deploy")
	}
	shipped := captureFiles(root)
	if _, ok := shipped[".env"]; ok {
		t.Fatal(".env is kept with what was deployed")
	}
	addHistory(root, deployRecord{Host: "vercel", When: "2026-12-16T10:00:00Z", State: "done"})
	if err := saveDeployed(root, "vercel", "2026-12-16T10:00:00Z", shipped); err != nil {
		t.Fatal(err)
	}
	base := baseFor(root, "")
	if base == nil || !base.exact || base.host != "vercel" {
		t.Fatalf("base: %+v", base)
	}
	if changes := deployChanges(root, base); len(changes) != 0 {
		t.Fatalf("changes right after a deploy: %+v", changes)
	}
	write("pages/home.duet", "Page(name: \"Home page\")\n")
	write("pages/new.duet", "Page(name: \"New\")\n")
	os.Remove(filepath.Join(root, "pages", "old.duet"))
	write(".env", "SECRET=y\n")
	got := map[string]string{}
	for _, change := range deployChanges(root, base) {
		got[change.Path] = change.State
	}
	want := map[string]string{"pages/home.duet": "changed", "pages/new.duet": "added", "pages/old.duet": "removed"}
	if len(got) != len(want) {
		t.Fatalf("changes: %v, want %v", got, want)
	}
	for path, state := range want {
		if got[path] != state {
			t.Errorf("%s: %q, want %q", path, got[path], state)
		}
	}
	if before, ok := base.read("pages/home.duet"); !ok || string(before) != "Page(name: \"Home\")\n" {
		t.Errorf("before: %q", before)
	}
}
