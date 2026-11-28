package project

import (
	"strings"
	"testing"

	"github.com/iamsinyagepr/duet"
)

// A dev build's studio.css is the same whatever widgets the page uses: the
// site imports it with ?url, and Vite's server-side runner can't hot-update
// one, so a stylesheet that changed with an edit (a widget added or removed)
// left every page answering 500 until duet dev restarted. A build that ships
// still has only the rules it uses.
func TestADevBuildsStylesheetDoesntChangeWithItsWidgets(t *testing.T) {
	styles := func(page string, options duet.WebOptions) string {
		dir := t.TempDir()
		write(t, dir, ConfigFile, `{"name": "shop"}`)
		write(t, dir, "pages/home.duet", page)
		loaded, err := Load(dir)
		if err != nil {
			t.Fatal(err)
		}
		result, ok := duet.CompileWebWith(loaded.Project, "", loaded.Config.Site, options)
		if !ok {
			t.Fatal("no website")
		}
		for _, f := range result.Files {
			if strings.HasSuffix(f.Path, "studio/studio.css") {
				return f.Content
			}
		}
		t.Fatal("no studio.css")
		return ""
	}
	withSwitch := strings.Replace(home, `Text(child: "Hi")`, `Column(children: [Text(child: "Hi"), Switch(label: "On", value: true)])`, 1)
	dev := duet.WebOptions{Marks: true, OverlayURL: "http://127.0.0.1:6173/__duet/overlay.js?t=x"}

	if a, b := styles(home, dev), styles(withSwitch, dev); a != b {
		t.Errorf("a dev build's studio.css changed when a Switch was added (%d bytes, then %d)", len(a), len(b))
	}
	if a, b := styles(home, duet.WebOptions{}), styles(withSwitch, duet.WebOptions{}); a == b || strings.Contains(a, ".studio-switch") {
		t.Error("a build that ships should keep only the rules its widgets use")
	}
}
