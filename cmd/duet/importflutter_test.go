package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// newFlutterProject is a new app project with main.dart in its flutter/lib/.
func newFlutterProject(t *testing.T, main string) string {
	t.Helper()
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("duet import flutter runs on Node, which isn't installed")
	}
	dir := filepath.Join(t.TempDir(), "shop")
	if err := runNew([]string{"--template", "app", dir}); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "flutter", "lib"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "flutter", "lib", "main.dart"), []byte(main), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestImportFlutterWritesPagesAndRemovesFlutter(t *testing.T) {
	dir := newFlutterProject(t, `
final router = GoRouter(routes: [
  GoRoute(path: '/menu', builder: (context, state) => const MenuPage()),
]);
class MenuPage extends StatefulWidget {
  const MenuPage({super.key});
  @override
  State<MenuPage> createState() => _MenuPageState();
}
class _MenuPageState extends State<MenuPage> {
  int count = 0;
  @override
  Widget build(BuildContext context) => Column(spacing: 16, children: [
    Text('Count $count'),
    FilledButton(onPressed: () => setState(() => count++), child: const Text('Add')),
  ]);
}
`)
	summary, err := importFlutter(dir, false)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(summary, "pages/menu.duet") {
		t.Fatalf("summary doesn't name the page: %s", summary)
	}
	page, err := os.ReadFile(filepath.Join(dir, "pages", "menu.duet"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(page), `route: Route(path: "/menu")`) || !strings.Contains(string(page), "count: Number(default: 0)") {
		t.Fatalf("unexpected page:\n%s", page)
	}
	if _, err := os.Stat(filepath.Join(dir, "pages", "home.duet")); err != nil {
		t.Fatal("adding removed the project's own home page")
	}
	if _, err := os.Stat(filepath.Join(dir, "flutter")); !os.IsNotExist(err) {
		t.Fatal("flutter/ is still there")
	}
}

func TestImportFlutterRefusedWritesNothing(t *testing.T) {
	dir := newFlutterProject(t, `
class MenuPage extends StatelessWidget {
  Widget build(BuildContext context) => Text('x', style: TextStyle(color: Colors.notAColor));
}
`)
	before, _ := os.ReadFile(filepath.Join(dir, "pages", "home.duet"))
	_, err := importFlutter(dir, true)
	if err == nil || !strings.Contains(err.Error(), "flutter/lib/main.dart:3:") || !strings.Contains(err.Error(), "Colors.notAColor") {
		t.Fatalf("want the refusal with its place, got %v", err)
	}
	after, _ := os.ReadFile(filepath.Join(dir, "pages", "home.duet"))
	if string(before) != string(after) {
		t.Fatal("a refused import changed the project")
	}
	if _, err := os.Stat(filepath.Join(dir, "flutter", "lib", "main.dart")); err != nil {
		t.Fatal("a refused import removed flutter/")
	}
}

func TestImportFlutterThatDoesntCheckIsPutBack(t *testing.T) {
	// The store's actions need the upskale provider, which a new app doesn't name.
	dir := newFlutterProject(t, `
class CartPage extends StatelessWidget {
  Widget build(BuildContext context) => TextButton(onPressed: () => Shop.placeOrder(), child: Text('Order'));
}
`)
	_, err := importFlutter(dir, true)
	if err == nil || !strings.Contains(err.Error(), "PlaceOrder") {
		t.Fatalf("want duet check's error, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "pages", "cart.duet")); !os.IsNotExist(err) {
		t.Fatal("the page that didn't check was left")
	}
	if _, err := os.Stat(filepath.Join(dir, "pages", "home.duet")); err != nil {
		t.Fatal("replacing removed home.duet though the import was put back")
	}
}
