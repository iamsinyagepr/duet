package project

import (
	"os"
	"path/filepath"
	"testing"
)

func TestEnv(t *testing.T) {
	dir := t.TempDir()
	start := "# the site's\nSTOCK_KEY=abc123\nexport QUOTED=\"two words\"\nSPACED = x # a comment\n\nKEEP=1\n"
	if err := os.WriteFile(filepath.Join(dir, ".env"), []byte(start), 0o600); err != nil {
		t.Fatal(err)
	}
	env, err := ReadEnv(dir)
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"STOCK_KEY": "abc123", "QUOTED": "two words", "SPACED": "x", "KEEP": "1"} {
		if env[name] != want {
			t.Errorf("%s = %q, want %q", name, env[name], want)
		}
	}
	if err := SetEnv(dir, map[string]string{"STOCK_KEY": "new value", "SPACED": "", "ADDED": "a#b"}); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, ".env"))
	want := "# the site's\nSTOCK_KEY=\"new value\"\nexport QUOTED=\"two words\"\n\nKEEP=1\nADDED=\"a#b\"\n"
	if string(raw) != want {
		t.Errorf(".env is\n%s\nwant\n%s", raw, want)
	}
	if env, _ = ReadEnv(dir); env["ADDED"] != "a#b" || env["STOCK_KEY"] != "new value" {
		t.Errorf("read back: %v", env)
	}
	if err := SetEnv(dir, map[string]string{"1BAD": "x"}); err == nil {
		t.Error("1BAD is taken as a name")
	}
}

func TestPackageEnvName(t *testing.T) {
	for _, c := range [][3]string{
		{"notifications", "apiKey", "NOTIFICATIONS_API_KEY"},
		{"notifications", "messagingSenderId", "NOTIFICATIONS_MESSAGING_SENDER_ID"},
		{"rasking-ui", "vapidKey", "RASKING_UI_VAPID_KEY"},
	} {
		if got := PackageEnvName(c[0], c[1]); got != c[2] {
			t.Errorf("PackageEnvName(%q, %q) = %q, want %q", c[0], c[1], got, c[2])
		}
	}
}
