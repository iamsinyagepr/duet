package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRunNewStorefrontTemplate(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "bean-and-bloom")
	if err := runNew([]string{"--template", "bean-and-bloom", dir}); err != nil {
		t.Fatal(err)
	}

	var config struct {
		Name      string `json:"name"`
		Entry     string `json:"entry"`
		Providers struct {
			Upskale struct {
				API string `json:"api"`
			} `json:"upskale"`
		} `json:"providers"`
	}
	raw, err := os.ReadFile(filepath.Join(dir, "duet.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &config); err != nil {
		t.Fatal(err)
	}
	if config.Name != "bean-and-bloom" || config.Entry != "location" {
		t.Fatalf("unexpected project config: name=%q entry=%q", config.Name, config.Entry)
	}
	if _, err := os.Stat(filepath.Join(dir, "pages", "location.duet")); err != nil {
		t.Fatalf("entry page was not created: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "components", "CafeHeader.duet")); err != nil {
		t.Fatalf("template component was not created: %v", err)
	}
	if config.Providers.Upskale.API != "" {
		t.Fatalf("new template should use sample data, got API %q", config.Providers.Upskale.API)
	}
}

func TestRunNewRejectsUnknownStorefrontTemplate(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "unknown")
	err := runNew([]string{"--template", "not-a-template", dir})
	if err == nil || !strings.Contains(err.Error(), "bean-and-bloom") {
		t.Fatalf("expected unknown-template error with available slugs, got %v", err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("unknown template unexpectedly created project directory: %v", err)
	}
}
