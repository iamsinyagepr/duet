package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// duet migrate renames a Flux project to Duet's names: .flx sources,
// flux.json, and its .flux/ working folder, which .gitignore then names.
func TestMigrateRenamesAFluxProject(t *testing.T) {
	dir := t.TempDir()
	files := map[string]string{
		"flux.json":                     `{"name": "shop"}`,
		"pages/home.flx":                "Build(\n  Text(child: \"Hi\")\n)\n",
		"components/Badge.flx":          "Build(\n  Text(child: \"New\")\n)\n",
		".flux/claude/notes.md":         "kept",
		"node_modules/x/pages/home.flx": "not ours",
	}
	for rel, content := range files {
		path := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	if err := runMigrate([]string{dir}); err != nil {
		t.Fatal(err)
	}

	for _, rel := range []string{"duet.json", "pages/home.duet", "components/Badge.duet", ".duet/claude/notes.md", "node_modules/x/pages/home.flx"} {
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(rel))); err != nil {
			t.Errorf("no %s after migrating", rel)
		}
	}
	for _, rel := range []string{"flux.json", "pages/home.flx", "components/Badge.flx", ".flux"} {
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(rel))); err == nil {
			t.Errorf("%s is still there", rel)
		}
	}
	ignore, _ := os.ReadFile(filepath.Join(dir, ".gitignore"))
	if !strings.Contains(string(ignore), ".duet/") {
		t.Errorf(".gitignore doesn't name .duet/:\n%s", ignore)
	}

	// Run again: nothing left to do, and nothing breaks.
	if err := runMigrate([]string{dir}); err != nil {
		t.Fatal(err)
	}
}
