package project

import (
	"path/filepath"
	"strings"
	"testing"
)

// A project from when Duet was Flux (flux.json, .flx sources) still loads
// as it is, its files named as they are on disk.
func TestAFluxProjectStillLoads(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, LegacyConfigFile, `{"name": "shop"}`)
	write(t, dir, "pages/home.flx", home)
	write(t, dir, "components/Badge.flx", "Build(\n  Text(child: \"New\")\n)\n")
	write(t, dir, "shell.flx", "Build(\n  Slot()\n)\n")

	found, err := Find(filepath.Join(dir, "pages"))
	if err != nil || found != dir {
		t.Fatalf("Find = %q, %v; want %q", found, err, dir)
	}
	loaded, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	paths := map[string]bool{}
	for _, f := range loaded.Files {
		paths[f.Path] = true
	}
	for _, want := range []string{"pages/home.flx", "components/Badge.flx", "shell.flx"} {
		if !paths[want] {
			t.Errorf("no %s in %v", want, paths)
		}
	}
	if loaded.Config.Name != "shop" {
		t.Errorf("name = %q", loaded.Config.Name)
	}
	if got := filepath.Base(ConfigIn(dir)); got != LegacyConfigFile {
		t.Errorf("ConfigIn = %s", got)
	}
}

// duet.json wins over a leftover flux.json, and a source can't be both.
func TestDuetNamesWinAndASourceIsOneFile(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, ConfigFile, `{"name": "new"}`)
	write(t, dir, LegacyConfigFile, `{"name": "old"}`)
	write(t, dir, "pages/home.duet", home)
	loaded, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Config.Name != "new" {
		t.Errorf("read %q's settings, want duet.json's", loaded.Config.Name)
	}

	write(t, dir, "pages/home.flx", home)
	if _, err := Load(dir); err == nil || !strings.Contains(err.Error(), "the same source") {
		t.Errorf("home.duet and home.flx both loaded: %v", err)
	}
}
