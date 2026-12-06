package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFindStudio(t *testing.T) {
	touch := func(t *testing.T, p string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, nil, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	t.Run("nowhere", func(t *testing.T) {
		t.Setenv("DUET_STUDIO", "")
		t.Setenv("LOCALAPPDATA", t.TempDir())
		if got := findStudio(); got != "" {
			t.Fatalf("findStudio() = %q, want nothing", got)
		}
	})

	t.Run("DUET_STUDIO first", func(t *testing.T) {
		local := t.TempDir()
		touch(t, filepath.Join(local, studioPackID, studioExe))
		own := filepath.Join(t.TempDir(), "studio.exe")
		touch(t, own)
		t.Setenv("DUET_STUDIO", own)
		t.Setenv("LOCALAPPDATA", local)
		if got := findStudio(); got != own {
			t.Fatalf("findStudio() = %q, want %q", got, own)
		}
	})

	t.Run("DUET_STUDIO missing falls through", func(t *testing.T) {
		local := t.TempDir()
		want := filepath.Join(local, studioPackID, studioExe)
		touch(t, want)
		t.Setenv("DUET_STUDIO", filepath.Join(t.TempDir(), "gone.exe"))
		t.Setenv("LOCALAPPDATA", local)
		if got := findStudio(); got != want {
			t.Fatalf("findStudio() = %q, want %q", got, want)
		}
	})

	t.Run("Velopack's stub before current", func(t *testing.T) {
		local := t.TempDir()
		stub := filepath.Join(local, studioPackID, studioExe)
		touch(t, stub)
		touch(t, filepath.Join(local, studioPackID, "current", studioExe))
		t.Setenv("DUET_STUDIO", "")
		t.Setenv("LOCALAPPDATA", local)
		if got := findStudio(); got != stub {
			t.Fatalf("findStudio() = %q, want %q", got, stub)
		}
	})

	t.Run("only current", func(t *testing.T) {
		local := t.TempDir()
		want := filepath.Join(local, studioPackID, "current", studioExe)
		touch(t, want)
		t.Setenv("DUET_STUDIO", "")
		t.Setenv("LOCALAPPDATA", local)
		if got := findStudio(); got != want {
			t.Fatalf("findStudio() = %q, want %q", got, want)
		}
	})
}
