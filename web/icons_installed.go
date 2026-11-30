package web

import (
	"os"
	"path/filepath"
	"regexp"
	"sync"
)

// Icons says whether the site's installed react-icons has a glyph (MdLocalPizza
// in react-icons/md), and whether it could tell: with nothing installed yet,
// it can't, and the name is taken as written (the bundler says if it's not).
type Icons func(pkg, glyph string) (has, known bool)

var exported = regexp.MustCompile(`export declare const (\w+): IconType;`)

// InstalledIcons reads react-icons where a site installs it (its
// node_modules), each set once, the first time it's asked about: the whole
// of what the package has, not a list of Duet's.
func InstalledIcons(nodeModules string) Icons {
	var mu sync.Mutex
	sets := map[string]map[string]bool{}
	return func(pkg, glyph string) (bool, bool) {
		mu.Lock()
		defer mu.Unlock()
		set, read := sets[pkg]
		if !read {
			// Not installed yet (npm install runs after the first build): asked again next time.
			raw, err := os.ReadFile(filepath.Join(nodeModules, filepath.FromSlash(pkg), "index.d.ts"))
			if err == nil {
				set = map[string]bool{}
				for _, m := range exported.FindAllSubmatch(raw, -1) {
					set[string(m[1])] = true
				}
				sets[pkg] = set
			}
		}
		if set == nil {
			return false, false
		}
		return set[glyph], true
	}
}
