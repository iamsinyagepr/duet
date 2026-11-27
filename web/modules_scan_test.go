package web

import (
	"reflect"
	"regexp"
	"testing"
)

// The scanners find what the patterns they replace found, on the runtime's
// own code (thousands of lines of member reads and class names) and edge cases.
func TestScannersMatchTheirPatterns(t *testing.T) {
	corpus := []string{"", "rt.", "xrt.a", "_rt.b", "$rt.c", "rt.$d e rt.f1 rt.9", "studio-", "studio-a studio-B xstudio-c -studio-d", "a.studio-x"}
	for _, m := range runtimeModules().Modules {
		corpus = append(corpus, m.Code)
	}
	class := regexp.MustCompile(`\bstudio-[a-z0-9-]+`)
	for _, alias := range []string{"rt", "W", "s", "b", "React"} {
		member := regexp.MustCompile(`\b` + regexp.QuoteMeta(alias) + `\.([A-Za-z_$][\w$]*)`)
		for _, content := range corpus {
			var want []string
			for _, m := range member.FindAllStringSubmatch(content, -1) {
				want = append(want, m[1])
			}
			if got := members(content, alias); !reflect.DeepEqual(got, want) {
				t.Fatalf("members(%q): %q, the pattern %q", alias, got, want)
			}
		}
	}
	for _, content := range corpus {
		if got, want := studioClasses(content), class.FindAllString(content, -1); !reflect.DeepEqual(got, want) {
			t.Fatalf("studioClasses: %q, the pattern %q", got, want)
		}
	}
}
