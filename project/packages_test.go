package project

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamsinyagepr/duet/cdsl"
)

func writeFiles(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for rel, text := range files {
		path := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

const packageCard = `Component(dsl: 1, id: "ui/menu-card", name: "MenuCard", kind: Kind.section, description: "A dish",
  options: [TextOption(name: "title", label: "Title", default: "Dish")],
  variants: [Variant(id: "default", label: "Default", build: Text(child: shout(options.title)))])`

func packageProject(t *testing.T, project map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	writeFiles(t, dir, map[string]string{
		"packages/ui/duet.json":                `{"name": "UI", "package": {"name": "ui", "version": "0.1.0"}, "packages": {"npm": {"left-pad": "1.3.0"}}}`,
		"packages/ui/components/MenuCard.duet": packageCard,
		"packages/ui/lib.duet":                 "Let(\n  shout: text => upper(text),\n)",
		"packages/ui/types.duet":               `Type(name: "Dish", fields: { name: "string" })`,
		"packages/ui/custom/Map.tsx":           "export default function Map() { return null }",
	})
	writeFiles(t, dir, project)
	return dir
}

func TestPackagesJoinTheProject(t *testing.T) {
	lib := "Let(\n  vat: 0.15\n)"
	dir := packageProject(t, map[string]string{
		"duet.json":       `{"name": "Shop", "use": {"ui": "../ui"}}`,
		"lib.duet":        lib,
		"types.duet":      `Type(name: "Special", fields: { dish: "Dish" })`,
		"pages/home.duet": `Page(name: "Home") Build(MenuCard(title: "Pizza"))`,
	})
	loaded, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	if !loaded.Project.ComponentSources.Has("MenuCard") {
		t.Fatal("the package's component isn't the project's")
	}
	if _, ok := loaded.Project.CustomWeb["Map"]; !ok {
		t.Fatal("the package's custom widget isn't the project's")
	}
	if got := loaded.Project.NPMPackages["left-pad"]; got != "1.3.0" {
		t.Fatalf("npm left-pad = %q", got)
	}
	merged := loaded.Project.LibSource
	if !strings.HasPrefix(merged, strings.TrimSuffix(lib, ")")) || !strings.Contains(merged, "shout: text => upper(text)") {
		t.Fatalf("lib = %q", merged)
	}
	if analysis := cdsl.AnalyzeLib(merged); analysis == nil || len(analysis.Diagnostics) > 0 {
		t.Fatalf("the merged lib has problems: %+v", analysis)
	}
	if problems := loaded.Problems["types"]; len(problems) > 0 {
		t.Fatalf("the project's types can't name the package's: %+v", problems)
	}
	if path, _, ok := loaded.PackageSource("component:MenuCard"); !ok || path != "packages/ui/components/MenuCard.duet" {
		t.Fatalf("PackageSource = %q %v", path, ok)
	}
	if loaded.FileFor("component:MenuCard") != nil {
		t.Fatal("a package's component is a file of the project's (it would be edited and saved)")
	}
	// An edit to lib.duet may make or end a clash with a package's lets: read in full.
	if _, ok := loaded.Patched("lib", "Let(shout: 0.2)"); ok {
		t.Fatal("lib.duet was patched, so a clash it makes goes unseen")
	}
	// A page's edit is patched, and keeps the packages' lets.
	if patched, ok := loaded.Patched("home", `Page(name: "Home") Build(Text(child: shout("x")))`); !ok || !strings.Contains(patched.Project.LibSource, "shout") {
		t.Fatal("a page's edit isn't patched, or loses the packages' lets")
	}
}

// A name the project and a package both give: the project's own is used,
// and the clash is a problem of its file, at the name, to fix there.
func TestPackageNamesClash(t *testing.T) {
	for name, c := range map[string]struct {
		files    map[string]string
		document string
		at       string
	}{
		"component": {map[string]string{"components/MenuCard.duet": strings.ReplaceAll(packageCard, "ui/menu-card", "mine/menu-card")}, "component:MenuCard", `"MenuCard"`},
		"lib let":   {map[string]string{"lib.duet": "Let(shout: 1)"}, "lib", "shout"},
		"type":      {map[string]string{"types.duet": `Type(name: "Dish", fields: { id: "string" })`}, "types", `"Dish"`},
		"npm":       {map[string]string{"duet.json": `{"name": "Shop", "use": {"ui": "../ui"}, "packages": {"npm": {"left-pad": "1.0.0"}}}`}, ConfigDocument, `"left-pad"`},
	} {
		t.Run(name, func(t *testing.T) {
			project := map[string]string{"duet.json": `{"name": "Shop", "use": {"ui": "../ui"}}`, "pages/home.duet": `Page(name: "Home") Build(Text(child: "hi"))`}
			for rel, text := range c.files {
				project[rel] = text
			}
			loaded, err := Load(packageProject(t, project))
			if err != nil {
				t.Fatalf("a clash stops the project loading: %v", err)
			}
			problems := loaded.Problems[c.document]
			if len(problems) != 1 || !strings.Contains(problems[0].Message, "ui") {
				t.Fatalf("problems of %s: %+v (all: %+v)", c.document, problems, loaded.Problems)
			}
			source := ""
			if file := loaded.FileFor(c.document); file != nil {
				source = file.Source
			} else {
				source = project["duet.json"]
				if text, ok := c.files["duet.json"]; ok {
					source = text
				}
			}
			if got := source[problems[0].From:problems[0].To]; got != c.at {
				t.Fatalf("the problem is at %q, not the name %q", got, c.at)
			}
		})
	}
	// The project's own is the one used.
	loaded, _ := Load(packageProject(t, map[string]string{
		"duet.json": `{"name": "Shop", "use": {"ui": "../ui"}}`, "pages/home.duet": `Page(name: "Home") Build(Text(child: "hi"))`, "lib.duet": "Let(shout: 1)",
	}))
	if !strings.HasPrefix(loaded.Project.LibSource, "Let(shout: 1)") || strings.Contains(loaded.Project.LibSource, "upper(text)") {
		t.Fatalf("lib = %q", loaded.Project.LibSource)
	}
}

func TestMissingPackage(t *testing.T) {
	dir := t.TempDir()
	writeFiles(t, dir, map[string]string{
		"duet.json":       `{"name": "Shop", "use": {"ui": "../ui"}}`,
		"pages/home.duet": `Page(name: "Home") Build(Text(child: "hi"))`,
	})
	if _, err := Load(dir); err == nil || !strings.Contains(err.Error(), "duet install") {
		t.Fatalf("err = %v", err)
	}
}

func TestPackageHashIgnoresLineEndings(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	writeFiles(t, a, map[string]string{"duet.json": "{\"package\": {\"name\": \"ui\"}}\n", "components/A.duet": "x\ny\n", "pages/home.duet": "not a package's"})
	writeFiles(t, b, map[string]string{"duet.json": "{\"package\": {\"name\": \"ui\"}}\r\n", "components/A.duet": "x\r\ny\r\n"})
	ha, _ := PackageHash(a)
	hb, _ := PackageHash(b)
	if ha != hb || !strings.HasPrefix(ha, "sha256-") {
		t.Fatalf("%s != %s", ha, hb)
	}
}
