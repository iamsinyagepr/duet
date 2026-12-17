package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamsinyagepr/duet/docs"
)

// The guides' files are Duet that checks: each page's code blocks titled as
// a project's file (```duet title="pages/home.duet") are one project, which
// duet check passes. A snippet without a file's title is a fragment of one,
// and isn't checked.
func TestDocsExamplesCheck(t *testing.T) {
	pages, err := docs.Pages()
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) == 0 {
		t.Fatal("no docs pages")
	}
	for _, page := range pages {
		var files []docs.Block
		for _, block := range docs.Blocks(page.Body) {
			if block.Lang == "duet" && strings.HasSuffix(block.Title, ".duet") {
				files = append(files, block)
			}
		}
		if len(files) == 0 {
			continue
		}
		t.Run(page.File, func(t *testing.T) {
			dir := t.TempDir()
			write := func(name, text string) {
				path := filepath.Join(dir, filepath.FromSlash(name))
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(text+"\n"), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			// The Upskale provider named, as the guides' own projects do.
			write("duet.json", `{"name": "Docs", "providers": {"upskale": {"api": "https://api.example.com"}}}`)
			hasPage := false
			for _, block := range files {
				write(block.Title, block.Code)
				hasPage = hasPage || strings.HasPrefix(block.Title, "pages/")
			}
			// A component on its own: a page for the project to have one.
			if !hasPage {
				write("pages/home.duet", `Page(name: "Home", route: Route(path: "/"))`+"\n"+`Build(Text(child: "Home"))`)
			}
			loaded, err := load(dir)
			if err != nil {
				t.Fatalf("%s: %v", page.File, err)
			}
			for _, d := range diagnose(loaded) {
				if d.Severity == "error" {
					t.Errorf("docs/%s, %s: %s", page.File, d.File, d.Message)
				}
			}
		})
	}
}
