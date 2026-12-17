package cdsl

import (
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/registry"
)

// Source is one named Duet source (a project component).
type Source struct {
	Name   string
	Source string
}

var optionTypes = map[string]string{
	"StringOption": "String", "NumberOption": "Number", "BoolOption": "Bool",
	"ColorOption": "Color", "ComponentOption": "String", "ActionOption": "Action",
}

// ComponentReferences describes each project component as a registry entry:
// its options as parameters (plus variant), and its variants.
func ComponentReferences(sources []Source) map[string]*registry.Entry {
	entries := make(map[string]*registry.Entry, len(sources))
	for _, s := range sources {
		root := ParseSource(s.Source).Root
		entry := &registry.Entry{
			Name: s.Name, Group: "Components", Required: []string{}, Variants: []registry.Choice{},
			Params: []registry.Param{{Name: "variant", Type: "String"}},
		}
		// A layout, a frame: what it's given goes where its Outlet is.
		if DrawsOutlet(root) {
			entry.Params = append(entry.Params, registry.Param{Name: "child", Type: "Widget"})
		}
		var variants []*Expr
		for _, item := range ListItems(root.Arg("variants")) {
			if item.IsCall("Variant") {
				variants = append(variants, item)
			}
		}
		options := append([]*Expr{}, ListItems(root.Arg("options"))...)
		for _, variant := range variants {
			options = append(options, ListItems(variant.Arg("options"))...)
		}
		declared := map[string]bool{"variant": true}
		for _, option := range options {
			if option.Kind != Call {
				continue
			}
			key := LiteralValue(option.Arg("name"))
			if key.Kind() != js.String || declared[key.Str()] {
				continue
			}
			declared[key.Str()] = true
			t, ok := optionTypes[option.Name]
			if !ok {
				t = "Value"
				// Data passed in: its type (Product, Store[]…).
				if dt := dataOptionType(option); option.Name == "DataOption" && dt != "" {
					t = dt
				}
			}
			entry.Params = append(entry.Params, registry.Param{Name: key.Str(), Type: t})
			if option.Name == "DataOption" && js.StrictEquals(LiteralValue(option.Arg("required")), js.BoolValue(true)) {
				entry.Required = append(entry.Required, key.Str())
			}
		}
		for _, variant := range variants {
			id := LiteralValue(variant.Arg("id"))
			label := LiteralValue(variant.Arg("label"))
			if label.IsNullish() {
				label = id
			}
			entry.Variants = append(entry.Variants, registry.Choice{ID: valueOrEmpty(id), Label: valueOrEmpty(label)})
		}
		entries[s.Name] = entry
	}
	return entries
}

// DrawsOutlet reports whether a component's source draws what it's given
// (an Outlet).
func DrawsOutlet(node *Expr) bool {
	if node == nil {
		return false
	}
	if node.IsCall("Outlet") {
		return true
	}
	for _, child := range Children(node) {
		if DrawsOutlet(child) {
			return true
		}
	}
	return false
}

func valueOrEmpty(v js.Value) string {
	if v.IsNullish() {
		return ""
	}
	return v.String()
}

// AnalyzeComponents analyses every project component against the others and
// reports component cycles.
func AnalyzeComponents(sources []Source, customTokens func(string) []string, lib *Lib) (map[string]*Analysis, map[string]*registry.Entry) {
	components := ComponentReferences(sources)
	analyses := make(map[string]*Analysis, len(sources))
	for _, s := range sources {
		analyses[s.Name] = AnalyzeSource(s.Source, Context{Components: components, Current: s.Name, CustomTokens: customTokens, Lib: lib})
	}
	for _, s := range sources {
		name, analysis := s.Name, analyses[s.Name]
		visited := map[string]bool{}
		var check func(current string, path []string) bool
		check = func(current string, path []string) bool {
			if contains(path, current) {
				return true
			}
			if visited[current] {
				return false
			}
			visited[current] = true
			definition := analyses[current]
			cyclic := false
			var walk func(node *Expr)
			walk = func(node *Expr) {
				if node.Kind == Call {
					// `cyclic ||= check(…)`: once cyclic, check is not called again.
					if _, ok := analyses[node.Name]; ok && !(node.Name == current && registry.Constructors[current] != nil) && !cyclic {
						cyclic = check(node.Name, append(append([]string{}, path...), current))
					}
				}
				for _, child := range Children(node) {
					walk(child)
				}
			}
			if definition != nil && definition.Root != nil {
				walk(definition.Root)
			}
			return cyclic
		}
		if check(name, nil) {
			analysis.Diagnostics = append(analysis.Diagnostics, Diagnostic{
				Code: "component-cycle", Severity: "error",
				Message: "Cyclic component reference involving " + name + ".",
				From:    0, To: min(js.Len(analysis.Source), 9),
			})
		}
	}
	return analyses, components
}

// Lib is a project's lib.duet: lets every page and component can read.
type Lib struct {
	Lets        NamedExprs
	Types       map[string]string
	Diagnostics []Diagnostic
}

const libHeader = "Page(name: \"lib\")\n"

// AnalyzeLib checks a project's lib.duet (a Let(...) block) on its own: its
// lets can read the built-ins and each other, not a page's data or state.
// Nil without one (languageService.ts's analyzeLib).
func AnalyzeLib(source string) *Lib {
	if js.Trim(source) == "" {
		return nil
	}
	analysis := AnalyzeSource(libHeader+source+"\nBuild(Empty())", Context{})
	shift := js.Len(libHeader)
	length := js.Len(source)
	diagnostics := make([]Diagnostic, len(analysis.Diagnostics))
	for i, issue := range analysis.Diagnostics {
		issue.From = max(0, issue.From-shift)
		issue.To = max(0, min(length, issue.To-shift))
		diagnostics[i] = issue
	}
	return &Lib{Lets: analysis.Lets, Types: analysis.LetTypes, Diagnostics: diagnostics}
}

// FragmentBuild reports whether a component's every variant builds a
// Fragment, and it has no state of its own: in a parent's children list its
// Fragment's widgets are then the list's own, spread into it (a component
// with state keeps them together, in a stack, as a Fragment on its own is).
// The compilers also keep one that fetches its own data in a stack.
func FragmentBuild(a *Analysis) bool {
	if a == nil || len(a.Variants) == 0 || a.States.Len() > 0 {
		return false
	}
	for _, variant := range a.Variants {
		if !variant.Arg("build").IsCall("Fragment") {
			return false
		}
	}
	return true
}
