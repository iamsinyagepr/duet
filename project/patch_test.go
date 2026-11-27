package project

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// Patched is what Load reads once the file is written: a page (its route,
// data and SEO from its new source), a component and lib.duet.
func TestPatchedIsWhatLoadReads(t *testing.T) {
	dir := t.TempDir()
	write := func(path, text string) {
		full := filepath.Join(dir, filepath.FromSlash(path))
		os.MkdirAll(filepath.Dir(full), 0o755)
		if err := os.WriteFile(full, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("duet.json", `{"name": "patch"}`)
	write("pages/home.duet", "Page(name: \"Home\", route: Route(path: \"/\"))\n\nBuild(Text(child: \"Hi\"))\n")
	write("pages/shop.duet", "Page(name: \"Shop\", route: Route(path: \"/shop\"))\n\nBuild(Card())\n")
	write("components/Card.duet", "Component(id: \"custom/card\", name: \"Card\", kind: Kind.section, description: \"A card\")\n\nBuild(Text(child: \"Card\"))\n")
	write("lib.duet", "Let(\n  vat: 1.15,\n)\n")
	edits := []struct{ path, documentID, source string }{
		{"pages/shop.duet", "shop", "Page(name: \"Store\", route: Route(path: \"/store/$id\"), seo: Seo(title: \"Store\"))\n\nusingClient(\n  items<Json[]>(src: Http(url: \"https://api.example.com/items\")),\n)\n\nBuild(Card())\n"},
		{"pages/home.duet", "home", "Page(name: \"Home\", route: Route(path: 3))\n\nBuild(Text(child: \"Hi\"))\n"},
		{"components/Card.duet", "component:Card", "Component(id: \"custom/card\", name: \"Card\", kind: Kind.section, description: \"A card\")\n\nBuild(Text(child: \"Changed\"))\n"},
		{"lib.duet", "lib", "Let(\n  vat: 1.2,\n)\n"},
	}
	for _, edit := range edits {
		before, err := Load(dir)
		if err != nil {
			t.Fatal(err)
		}
		patched, ok := before.Patched(edit.documentID, edit.source)
		if !ok {
			t.Fatalf("%s: not patched", edit.documentID)
		}
		write(edit.path, edit.source)
		after, err := Load(dir)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := json.Marshal([]any{patched.Project, patched.Files, patched.Problems})
		want, _ := json.Marshal([]any{after.Project, after.Files, after.Problems})
		if string(got) != string(want) {
			t.Errorf("%s:\n patched %s\n loaded  %s", edit.documentID, got, want)
		}
	}
}
