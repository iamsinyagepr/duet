package web

import (
	"strings"
	"testing"
)

func TestWithoutMarks(t *testing.T) {
	code := ".studio-flex.is-horizontal > .studio-text,\n.studio-wrap > .studio-text,\n:is(.studio-flex.is-horizontal, .studio-wrap) > :where([data-duet]) > .studio-text {\n  width: auto;\n}"
	got, ok := withoutMarks(code)
	want := ".studio-flex.is-horizontal > .studio-text,\n.studio-wrap > .studio-text {\n  width: auto;\n}"
	if !ok || got != want {
		t.Errorf("withoutMarks:\n%s\nwant\n%s", got, want)
	}
	if _, ok := withoutMarks("[data-duet] { display: contents; }"); ok {
		t.Error("a rule only for marks is kept")
	}
	// Every rule a site gets is free of marks, and the row's text rule is there.
	idx := runtimeModules()
	css := stylesheet(idx, map[string]bool{"studio-flex": true, "studio-text": true}, false)
	if want := ".studio-flex.is-horizontal > .studio-text"; !strings.Contains(css, want) {
		t.Errorf("a site's stylesheet has no %s", want)
	}
	if strings.Contains(css, "data-duet") {
		t.Error("a site's stylesheet has marks' selectors")
	}
}
