package project

import (
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/pagedata"
)

// Patched is the project with one source changed, as Load would read it
// after that file is written: duet dev compiles an edit made in its editor
// straight from it, without reading every file again. Only a page's, a
// component's or lib.duet's source is patched this way (ok false for
// anything else: Load it). The project it's made from is left as it was.
func (l *Loaded) Patched(documentID, source string) (patched *Loaded, ok bool) {
	file := l.FileFor(documentID)
	// A clash with a package may be what changed: read in full, to see.
	if file == nil || l.clashed[documentID] || (len(l.Packages) > 0 && (documentID == "lib" || documentID == "types")) {
		return nil, false
	}
	next := *l
	next.Files = append([]File(nil), l.Files...)
	next.Problems = make(map[string][]pagedata.Problem, len(l.Problems))
	for id, problems := range l.Problems {
		next.Problems[id] = problems
	}
	for i := range next.Files {
		if next.Files[i].DocumentID == documentID {
			next.Files[i].Source = source
		}
	}
	switch {
	case documentID == "lib":
		lib, _ := withPackageLib(source, l.packageLets)
		next.Project.LibSource = lib
	case len(documentID) > len("component:") && documentID[:len("component:")] == "component:":
		name := documentID[len("component:"):]
		if l.Project.ComponentSources == nil || !l.Project.ComponentSources.Has(name) {
			return nil, false
		}
		components := js.NewObject[string]()
		for _, key := range l.Project.ComponentSources.Keys() {
			value, _ := l.Project.ComponentSources.Get(key)
			components.Set(key, value)
		}
		components.Set(name, source)
		next.Project.ComponentSources = components
	default:
		index := -1
		for i, page := range l.Project.Pages {
			if page.ID == documentID {
				index = i
			}
		}
		if index < 0 {
			return nil, false
		}
		next.Project.Pages = append(next.Project.Pages[:0:0], l.Project.Pages...)
		// A page's name, route, data and SEO are its source's, as Load reads them.
		fields := pageFields(source)
		page := next.Project.Pages[index]
		page.Source, page.Name, page.Path, page.Data, page.SEO = source, fields.Name, fields.Path, fields.Data, fields.SEO
		if page.Name == "" {
			page.Name = page.ID
		}
		if page.Path == "" {
			page.Path = "/" + page.ID
			if page.ID == "home" {
				page.Path = "/"
			}
		}
		next.Project.Pages[index] = page
		delete(next.Problems, documentID)
		if len(fields.Problems) > 0 {
			next.Problems[documentID] = fields.Problems
		}
		next.readDataFiles(documentID)
	}
	return &next, true
}
