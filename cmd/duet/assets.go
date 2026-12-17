package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/iamsinyagepr/duet/appicon"
	"github.com/iamsinyagepr/duet/project"
)

// The editor's Assets: the website's files (public/, served as they are:
// public/images/logo.png at /images/logo.png) and the project's icon
// (duet.json's icon), which the website's favicon and manifest icons and
// the app's launcher icons are made from.
//
//	GET  /__duet/assets               the files, where each is used, and the icon
//	POST /__duet/assets/upload        a file (X-Duet-Name, ?folder=), its bytes the body
//	POST /__duet/assets               {"action": "rename"|"delete"|"folder"|"icon", "path", "to"}
//	GET  /__duet/assets/icon.png      the icon at ?size=, with ?padding= and ?background=1

// assetTypes are what public/ takes, by extension.
var assetTypes = map[string]string{
	".png": "image", ".jpg": "image", ".jpeg": "image", ".gif": "image", ".webp": "image", ".svg": "image", ".avif": "image", ".ico": "image",
	".woff": "font", ".woff2": "font", ".ttf": "font", ".otf": "font",
	".pdf": "document", ".txt": "document", ".json": "document", ".xml": "document", ".webmanifest": "document", ".csv": "document",
	".mp4": "media", ".webm": "media", ".mp3": "media", ".wav": "media", ".ogg": "media",
}

const assetLimit = 25 << 20

var assetName = regexp.MustCompile(`[^a-z0-9._-]+`)

// publicPath is a path under public/, made safe: slashes, no .., none absolute.
func publicPath(given string) (string, error) {
	given = strings.TrimPrefix(strings.ReplaceAll(strings.TrimSpace(given), "\\", "/"), "/")
	clean := path.Clean(given)
	if given == "" || clean == "." || clean == ".." || strings.HasPrefix(clean, "../") || strings.Contains(clean, ":") {
		return "", errors.New("a path in public/")
	}
	return clean, nil
}

func (e *editor) publicDir() string { return filepath.Join(e.root, "public") }

func (e *editor) serveAssets(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/assets":
		e.listAssets(w)
	case r.Method == http.MethodGet && r.URL.Path == "/__duet/assets/icon.png":
		e.iconPreview(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/assets/upload":
		e.uploadAsset(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/__duet/assets":
		var body struct {
			Action string `json:"action"`
			Path   string `json:"path"`
			To     string `json:"to"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 8192)).Decode(&body); err != nil {
			problem(w, http.StatusBadRequest, "bad request")
			return
		}
		if err := e.assetAction(body.Action, body.Path, body.To); err != nil {
			problem(w, http.StatusBadRequest, err.Error())
			return
		}
		e.listAssets(w)
	default:
		problem(w, http.StatusNotFound, "no such assets route")
	}
}

type assetFile struct {
	Path     string   `json:"path"`
	Kind     string   `json:"kind"` // image, font, document, media, other
	Size     int64    `json:"size"`
	Modified string   `json:"modified"`
	UsedIn   []string `json:"usedIn"`
}

type iconState struct {
	Path    string   `json:"path"`
	Problem string   `json:"problem,omitempty"`
	Advice  []string `json:"advice"`
	Width   int      `json:"width,omitempty"`
	Height  int      `json:"height,omitempty"`
	// Background is what a maskable or an iOS icon is drawn on: the theme's background.
	Background string `json:"background"`
}

// sourceTexts is the project's own files a public path can be named in:
// its .duet sources, duet.json, its widgets' code, its messages and data.
func (e *editor) sourceTexts() map[string]string {
	texts := map[string]string{}
	for path := range snapshot(e.root) {
		if path == project.EnvFile(e.root) || strings.HasPrefix(path, e.publicDir()+string(filepath.Separator)) {
			continue
		}
		if info, err := os.Stat(path); err != nil || info.Size() > 2<<20 {
			continue
		}
		if raw, err := os.ReadFile(path); err == nil {
			rel, _ := filepath.Rel(e.root, path)
			texts[filepath.ToSlash(rel)] = string(raw)
		}
	}
	return texts
}

// mentions is whether text names a public file: "/images/a.png", or
// "images/a.png" in quotes (an icon setting, a File path).
func mentions(text, rel string) bool {
	return strings.Contains(text, "/"+rel) || strings.Contains(text, `"`+rel+`"`)
}

func (e *editor) listAssets(w http.ResponseWriter) {
	files := []assetFile{}
	folders := []string{}
	texts := e.sourceTexts()
	dir := e.publicDir()
	filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == dir {
			return nil
		}
		rel, _ := filepath.Rel(dir, p)
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			folders = append(folders, rel)
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		kind := assetTypes[strings.ToLower(path.Ext(rel))]
		if kind == "" {
			kind = "other"
		}
		used := []string{}
		for source, text := range texts {
			if mentions(text, rel) {
				used = append(used, source)
			}
		}
		sort.Strings(used)
		files = append(files, assetFile{Path: rel, Kind: kind, Size: info.Size(), Modified: info.ModTime().UTC().Format(time.RFC3339), UsedIn: used})
		return nil
	})
	sort.Slice(files, func(a, b int) bool { return files[a].Path < files[b].Path })
	sort.Strings(folders)
	reply(w, http.StatusOK, map[string]any{"files": files, "folders": folders, "icon": e.iconState()})
}

// iconPath is duet.json's icon, as it is on disk now ("" without one).
func (e *editor) iconPath() string {
	raw, err := os.ReadFile(project.ConfigIn(e.root))
	if err != nil {
		return ""
	}
	var config project.Config
	json.Unmarshal(raw, &config)
	return config.Icon
}

// themeBackground is the theme's background colour (white without one).
func themeBackground(theme json.RawMessage) color.Color {
	var t struct {
		Colors map[string]string `json:"colors"`
	}
	json.Unmarshal(theme, &t)
	if c := t.Colors["background"]; c != "" {
		return appicon.ParseColor(c)
	}
	return color.White
}

func hexColor(c color.Color) string {
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("#%02x%02x%02x", r>>8, g>>8, b>>8)
}

func (e *editor) iconState() iconState {
	state := iconState{Path: e.iconPath(), Advice: []string{}, Background: "#ffffff"}
	if raw, err := os.ReadFile(project.ConfigIn(e.root)); err == nil {
		var config project.Config
		json.Unmarshal(raw, &config)
		state.Background = hexColor(themeBackground(config.Theme))
	}
	if state.Path == "" {
		return state
	}
	img, err := loadIcon(e.root, state.Path)
	if err != nil {
		state.Problem = err.Error()
		return state
	}
	state.Width, state.Height = img.Bounds().Dx(), img.Bounds().Dy()
	state.Advice = append(state.Advice, appicon.Advice(img)...)
	return state
}

// appIconsMade is what each Flutter folder's launcher icons were last made from.
var appIconsMade = struct {
	sync.Mutex
	byDir map[string]string
}{byDir: map[string]string{}}

// iconCache is the icon as last read, while its file is as it was: duet dev
// rebuilds on every edit, and the icon seldom changes.
var iconCache = struct {
	sync.Mutex
	key string
	img image.Image
	err error
}{}

// loadIcon is the project's icon (a path in public/), decoded.
func loadIcon(root, rel string) (image.Image, error) {
	clean, err := publicPath(rel)
	if err != nil {
		return nil, fmt.Errorf("the icon %q isn't a path in public/", rel)
	}
	file := filepath.Join(root, "public", filepath.FromSlash(clean))
	info, err := os.Stat(file)
	if err != nil {
		return nil, fmt.Errorf("the icon public/%s isn't there", clean)
	}
	key := file + "|" + stamp(info)
	iconCache.Lock()
	defer iconCache.Unlock()
	if iconCache.key != key {
		img, err := appicon.Load(file)
		iconCache.key, iconCache.img, iconCache.err = key, img, err
	}
	return iconCache.img, iconCache.err
}

// siteSettings is the website's settings, saying the icon comes with the
// build when the project has one that reads (its manifest and head link it).
func siteSettings(loaded *project.Loaded) json.RawMessage {
	if loaded.Config.Icon == "" {
		return loaded.Config.Site
	}
	if _, err := loadIcon(loaded.Dir, loaded.Config.Icon); err != nil {
		return loaded.Config.Site
	}
	site := map[string]json.RawMessage{}
	json.Unmarshal(loaded.Config.Site, &site)
	site["has_icon"] = json.RawMessage("true")
	raw, _ := json.Marshal(site)
	return raw
}

// webIconCache is the website's icons as last made, by icon and background.
var webIconCache = struct {
	sync.Mutex
	key   string
	files []outFile
}{}

// webIcons is the website's icons, made from the project's (none without one).
func webIcons(loaded *project.Loaded) []outFile {
	if loaded.Config.Icon == "" {
		return nil
	}
	img, err := loadIcon(loaded.Dir, loaded.Config.Icon)
	if err != nil {
		return nil
	}
	background := themeBackground(loaded.Config.Theme)
	iconCache.Lock()
	key := iconCache.key + "|" + hexColor(background)
	iconCache.Unlock()
	webIconCache.Lock()
	defer webIconCache.Unlock()
	if webIconCache.key != key {
		var files []outFile
		for _, f := range appicon.Web(img, background) {
			files = append(files, outFile{f.Path, string(f.PNG)})
		}
		webIconCache.key, webIconCache.files = key, files
	}
	return webIconCache.files
}

// appIcons writes the app's launcher icons (Android's, and iOS's set) into
// its Flutter project at dir, from the project's icon: how many were made.
func (e *editor) appIcons(dir string) (int, error) {
	rel := e.iconPath()
	if rel == "" {
		return 0, nil
	}
	img, err := loadIcon(e.root, rel)
	if err != nil {
		return 0, err
	}
	raw, _ := os.ReadFile(project.ConfigIn(e.root))
	var config project.Config
	json.Unmarshal(raw, &config)
	background := themeBackground(config.Theme)
	// Each Flutter build asks: drawn again only when the picture, the
	// background or the folders there changed.
	_, android := os.Stat(filepath.Join(dir, "android"))
	_, ios := os.Stat(filepath.Join(dir, "ios"))
	changed := ""
	if info, err := os.Stat(filepath.Join(e.root, "public", filepath.FromSlash(rel))); err == nil {
		changed = stamp(info)
	}
	key := fmt.Sprint(rel, "|", changed, "|", hexColor(background), "|", android == nil, ios == nil)
	appIconsMade.Lock()
	defer appIconsMade.Unlock()
	if appIconsMade.byDir[dir] == key {
		return 0, nil
	}
	files := appicon.Android(img)
	if _, err := os.Stat(filepath.Join(dir, "android")); err != nil {
		files = nil
	}
	if ios, err := appicon.IOS(img, background, dir); err == nil {
		files = append(files, ios...)
	}
	for _, f := range files {
		target := filepath.Join(dir, filepath.FromSlash(f.Path))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return 0, err
		}
		if err := os.WriteFile(target, f.PNG, 0o644); err != nil {
			return 0, err
		}
	}
	appIconsMade.byDir[dir] = key
	return len(files), nil
}

func (e *editor) iconPreview(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	if rel == "" {
		rel = e.iconPath()
	}
	if rel == "" {
		problem(w, http.StatusNotFound, "the project has no icon")
		return
	}
	img, err := loadIcon(e.root, rel)
	if err != nil {
		problem(w, http.StatusBadRequest, err.Error())
		return
	}
	size, _ := strconv.Atoi(r.URL.Query().Get("size"))
	size = min(max(size, 16), 1024)
	if size == 16 && r.URL.Query().Get("size") == "" {
		size = 192
	}
	padding, _ := strconv.ParseFloat(r.URL.Query().Get("padding"), 64)
	options := appicon.Options{Padding: min(max(padding, 0), 0.3)}
	if r.URL.Query().Get("background") != "" {
		raw, _ := os.ReadFile(project.ConfigIn(e.root))
		var config project.Config
		json.Unmarshal(raw, &config)
		options.Background = themeBackground(config.Theme)
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(appicon.PNG(appicon.Render(img, size, options)))
}

func (e *editor) uploadAsset(w http.ResponseWriter, r *http.Request) {
	given, _ := url.QueryUnescape(r.Header.Get("X-Duet-Name"))
	name := strings.Trim(assetName.ReplaceAllString(strings.ToLower(path.Base(strings.ReplaceAll(given, "\\", "/"))), "-"), "-.")
	ext := path.Ext(name)
	if name == "" || assetTypes[ext] == "" {
		problem(w, http.StatusUnsupportedMediaType, "Assets takes images, fonts, documents (pdf, txt, json, csv) and audio or video")
		return
	}
	folder := ""
	if given := r.URL.Query().Get("folder"); given != "" {
		clean, err := publicPath(given)
		if err != nil {
			problem(w, http.StatusBadRequest, err.Error())
			return
		}
		folder = clean
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, assetLimit+1))
	if err != nil || len(data) > assetLimit {
		problem(w, http.StatusRequestEntityTooLarge, "a file is at most 25 MB")
		return
	}
	dir := filepath.Join(e.publicDir(), filepath.FromSlash(folder))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	stem := strings.TrimSuffix(name, ext)
	for n := 1; ; n++ {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			break
		}
		name = fmt.Sprintf("%s-%d%s", stem, n, ext)
	}
	if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	reply(w, http.StatusOK, map[string]string{"path": strings.TrimPrefix(folder+"/"+name, "/")})
}

// assetAction renames (and moves), deletes or makes a folder in public/, or
// sets (or, with no path, clears) the project's icon.
func (e *editor) assetAction(action, given, to string) error {
	if action == "icon" && given == "" {
		return e.setIcon("")
	}
	rel, err := publicPath(given)
	if err != nil {
		return err
	}
	file := filepath.Join(e.publicDir(), filepath.FromSlash(rel))
	switch action {
	case "folder":
		return os.MkdirAll(file, 0o755)
	case "delete":
		info, err := os.Stat(file)
		if err != nil {
			return errors.New(rel + " isn't there")
		}
		if info.IsDir() {
			if entries, _ := os.ReadDir(file); len(entries) > 0 {
				return errors.New(rel + " isn't empty")
			}
		}
		if err := os.Remove(file); err != nil {
			return err
		}
		if e.iconPath() == rel {
			return e.setIcon("")
		}
		return nil
	case "rename":
		next, err := publicPath(to)
		if err != nil {
			return err
		}
		if strings.ToLower(path.Ext(next)) != strings.ToLower(path.Ext(rel)) {
			return errors.New("a file keeps its type: " + path.Ext(rel))
		}
		target := filepath.Join(e.publicDir(), filepath.FromSlash(next))
		if _, err := os.Stat(target); err == nil {
			return errors.New(next + " is there already")
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		if err := os.Rename(file, target); err != nil {
			return err
		}
		return e.renameMentions(rel, next)
	case "icon":
		if _, err := loadIcon(e.root, rel); err != nil {
			return err
		}
		return e.setIcon(rel)
	}
	return errors.New("action is rename, delete, folder or icon")
}

// renameMentions points what named a renamed file at its new path: in the
// project's sources and duet.json (its icon too).
func (e *editor) renameMentions(from, to string) error {
	replacer := strings.NewReplacer(`"/`+from+`"`, `"/`+to+`"`, `'/`+from+`'`, `'/`+to+`'`, `"`+from+`"`, `"`+to+`"`, `(/`+from+`)`, `(/`+to+`)`)
	for rel, text := range e.sourceTexts() {
		if !mentions(text, from) {
			continue
		}
		next := replacer.Replace(text)
		if next == text {
			continue
		}
		if err := os.WriteFile(filepath.Join(e.root, filepath.FromSlash(rel)), []byte(next), 0o644); err != nil {
			return err
		}
	}
	return nil
}

// setIcon sets duet.json's icon ("" removes it), the rest as it was.
func (e *editor) setIcon(rel string) error {
	file := project.ConfigIn(e.root)
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	var next []byte
	if rel == "" {
		next, err = withoutJSONKey(raw, "icon")
	} else {
		value, _ := json.Marshal(rel)
		next, err = withJSONKey(raw, "icon", value)
	}
	if err != nil {
		return err
	}
	return os.WriteFile(file, next, 0o644)
}
