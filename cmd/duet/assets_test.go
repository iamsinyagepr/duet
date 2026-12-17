package main

import (
	"encoding/json"
	"image"
	"image/color"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamsinyagepr/duet/appicon"
	"github.com/iamsinyagepr/duet/project"
)

func TestAssets(t *testing.T) {
	root := t.TempDir()
	write := func(rel string, raw []byte) {
		path := filepath.Join(root, filepath.FromSlash(rel))
		os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, raw, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("duet.json", []byte(`{"name": "T", "theme": {"colors": {"background": "#112233"}}}`))
	write("pages/home.duet", []byte(`Page(name: "Home", child: Image(src: "/images/logo.png"))`+"\n"))
	pic := image.NewNRGBA(image.Rect(0, 0, 600, 600))
	for i := range pic.Pix {
		pic.Pix[i] = 200
	}
	pic.SetNRGBA(0, 0, color.NRGBA{1, 2, 3, 255})
	write("public/images/logo.png", appicon.PNG(pic))
	e := &editor{root: root}

	if _, err := publicPath("../secret"); err == nil {
		t.Error("a path out of public/ is taken")
	}
	if err := e.assetAction("rename", "images/logo.png", "brand/logo.png"); err != nil {
		t.Fatal(err)
	}
	page, _ := os.ReadFile(filepath.Join(root, "pages", "home.duet"))
	if !strings.Contains(string(page), `"/brand/logo.png"`) {
		t.Errorf("the page still names the old path: %s", page)
	}
	if err := e.assetAction("rename", "brand/logo.png", "brand/logo.jpg"); err == nil {
		t.Error("a rename changed the file's type")
	}
	if err := e.assetAction("icon", "brand/logo.png", ""); err != nil {
		t.Fatal(err)
	}
	if e.iconPath() != "brand/logo.png" {
		t.Fatalf("icon: %q", e.iconPath())
	}
	loaded := &project.Loaded{Dir: root}
	raw, _ := os.ReadFile(filepath.Join(root, "duet.json"))
	json.Unmarshal(raw, &loaded.Config)
	if !strings.Contains(string(siteSettings(loaded)), `"has_icon":true`) {
		t.Errorf("site settings: %s", siteSettings(loaded))
	}
	icons := webIcons(loaded)
	if len(icons) != 5 || icons[0].Path != "public/favicon.png" {
		t.Fatalf("web icons: %d", len(icons))
	}
	// The app's: Android's, into a Flutter project's folder.
	app := filepath.Join(root, "app")
	os.MkdirAll(filepath.Join(app, "android"), 0o755)
	if made, err := e.appIcons(app); err != nil || made != 5 {
		t.Errorf("app icons: %d, %v", made, err)
	}
	if _, err := os.Stat(filepath.Join(app, "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png")); err != nil {
		t.Error(err)
	}
	if err := e.assetAction("delete", "brand/logo.png", ""); err != nil {
		t.Fatal(err)
	}
	if e.iconPath() != "" {
		t.Error("the icon outlived its file")
	}
}
