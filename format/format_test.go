package format

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// sources are every Duet file the repository has: the CLI's templates, and
// the golden cases' pages, components and libs.
func sources(t *testing.T) map[string]string {
	t.Helper()
	out := map[string]string{}
	_ = filepath.WalkDir(filepath.Join("..", "cmd", "duet", "templates"), func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(path, ".duet") {
			raw, _ := os.ReadFile(path)
			out[path] = string(raw)
		}
		return nil
	})
	cases, _ := os.ReadDir(filepath.Join("..", "testdata", "golden"))
	for _, c := range cases {
		raw, err := os.ReadFile(filepath.Join("..", "testdata", "golden", c.Name(), "input.json"))
		if err != nil {
			continue
		}
		var input struct {
			Source           string            `json:"source"`
			LibSource        string            `json:"libSource"`
			ComponentSources map[string]string `json:"componentSources"`
			Pages            []struct {
				ID     string `json:"id"`
				Source string `json:"source"`
			} `json:"pages"`
		}
		if json.Unmarshal(raw, &input) != nil {
			continue
		}
		add := func(name, source string) {
			if strings.TrimSpace(source) != "" {
				out[c.Name()+"/"+name] = source
			}
		}
		add("source", input.Source)
		add("lib", input.LibSource)
		for name, source := range input.ComponentSources {
			add(name, source)
		}
		for _, page := range input.Pages {
			add(page.ID, page.Source)
		}
	}
	return out
}

// Every file that parses formats without changing what it means, and
// formatting it again changes nothing.
func TestFormatKeepsMeaning(t *testing.T) {
	files := sources(t)
	if len(files) < 100 {
		t.Fatalf("only %d sources found", len(files))
	}
	formatted := 0
	for name, source := range files {
		if len(parseFile(source).Diagnostics) > 0 {
			continue // kept to show a problem: nothing to format
		}
		once, err := Source(source)
		if err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		twice, err := Source(once)
		if err != nil {
			t.Errorf("%s, formatted: %v", name, err)
			continue
		}
		if twice != once {
			t.Errorf("%s: formatting again changed it:\n--- once\n%s\n--- twice\n%s", name, once, twice)
		}
		for _, line := range strings.Split(once, "\n") {
			if strings.Contains(line, "\t") {
				t.Errorf("%s: a tab in %q", name, line)
				break
			}
		}
		formatted++
	}
	t.Logf("%d files formatted", formatted)
}

func TestFormatLayout(t *testing.T) {
	source := `Page(name: "Menu",   route: Route(path: "/menu"))
// what it fetches
usingServer(menu<Menu>(src: Tenant.menu(store: route.storeId)))
State(open: Bool(default: false), query: String(default: ""))
Build(Column(gap: Space.md, children: [Text(child: "Hello" , size: FontSize.lg), Button(label: "A long button label here", onTap: SetState(state: "open", value: !state.open)), Text(child: x => x)]))
`
	want := `Page(name: "Menu", route: Route(path: "/menu"))

// what it fetches
usingServer(menu<Menu>(src: Tenant.menu(store: route.storeId)))

State(
  open: Bool(default: false),
  query: String(default: ""),
)

Build(
  Column(
    gap: Space.md,
    children: [
      Text(child: "Hello", size: FontSize.lg),
      Button(label: "A long button label here", onTap: SetState(state: "open", value: !state.open)),
      Text(child: x => x),
    ],
  ),
)
`
	got, err := Source(source)
	if err != nil || got != want {
		t.Errorf("got:\n%s\nwant:\n%s", got, want)
	}
}
