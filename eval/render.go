package eval

import (
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/registry"
)

// Components are a project's components, by name, as Render reads them.
type Components map[string]*cdsl.Analysis

// texts is what a widget shows as words: a Text's child, a Button's or a
// Badge's label… (the first of these a widget has).
var texts = []string{"child", "label", "title", "message", "text", "placeholder", "helperText"}

// Render is the words a widget tree shows, in order, as duet test reads
// them: each Text, label and message, with If, ForEach, parts, variants
// and the project's components worked out (their options' defaults under
// what they're given, their state's defaults and their lets).
func Render(node *cdsl.Expr, scope Scope, components Components) []string {
	var out []string
	render(node, scope, components, nil, &out, 0)
	return out
}

func render(node *cdsl.Expr, scope Scope, components Components, analysis *cdsl.Analysis, out *[]string, depth int) {
	if node == nil || depth > 60 {
		return
	}
	switch node.Kind {
	case cdsl.List:
		for _, item := range node.Items {
			render(item, scope, components, analysis, out, depth+1)
		}
		return
	case cdsl.Conditional:
		if Truthy(Eval(node.Condition, scope)) {
			render(node.Yes, scope, components, analysis, out, depth+1)
		} else {
			render(node.No, scope, components, analysis, out, depth+1)
		}
		return
	case cdsl.Call:
	default:
		return
	}
	a := node.Args
	if custom := components[node.Name]; custom != nil {
		renderComponent(node, custom, scope, components, out, depth)
		return
	}
	switch node.Name {
	case "If":
		if Truthy(Eval(a.Get("condition"), scope)) {
			render(a.Get("then"), scope, components, analysis, out, depth+1)
		} else {
			render(a.Get("else"), scope, components, analysis, out, depth+1)
		}
		return
	case "ForEach":
		list, _ := Eval(a.Get("items"), scope).([]any)
		limit := 50
		if n, ok := Eval(a.Get("limit"), scope).(float64); ok {
			limit = int(n)
		}
		if len(list) == 0 {
			render(a.Get("empty"), scope, components, analysis, out, depth+1)
			return
		}
		as := cdsl.LiteralValue(a.Get("as")).String()
		index := cdsl.LiteralValue(a.Get("indexAs")).String()
		for i, item := range list {
			if i >= limit || i >= 1000 {
				break
			}
			inner := with(scope, as, item)
			if a.Has("indexAs") {
				inner[index] = float64(i)
			}
			render(a.Get("child"), inner, components, analysis, out, depth+1)
		}
		return
	case "Use":
		if analysis != nil {
			render(analysis.Parts.Get(cdsl.LiteralValue(a.Get("part")).String()), scope, components, analysis, out, depth+1)
		}
		return
	case "Outlet":
		if outlet, ok := scope["#outlet"].(func() []string); ok {
			*out = append(*out, outlet()...)
		}
		return
	case "Markdown":
		*out = append(*out, String(Eval(a.Get("text"), scope)))
		return
	}
	entry := registry.Constructors[node.Name]
	for _, key := range texts {
		if value := a.Get(key); value != nil {
			if t, ok := param(entry, key); ok && !strings.Contains(t, "Widget") && !strings.Contains(t, "Action") {
				if s := String(Eval(value, scope)); s != "" {
					*out = append(*out, s)
				}
				break
			}
		}
	}
	// What it draws inside: its widget-typed arguments, in order (never its actions).
	for _, key := range a.Keys() {
		t, ok := param(entry, key)
		if !ok || !strings.Contains(t, "Widget") && !strings.Contains(t, "List<Layer>") && !strings.Contains(t, "List<Tab>") {
			continue
		}
		render(a.Get(key), scope, components, analysis, out, depth+1)
	}
}

func param(entry *registry.Entry, name string) (string, bool) {
	if entry == nil {
		return "", false
	}
	return entry.Param(name)
}

func with(scope Scope, name string, value any) Scope {
	inner := make(Scope, len(scope)+1)
	for k, v := range scope {
		inner[k] = v
	}
	inner[name] = value
	return inner
}

// renderComponent is a project component placed: its options (defaults
// under what it's given), state and lets, then its variant's build.
func renderComponent(node *cdsl.Expr, custom *cdsl.Analysis, caller Scope, components Components, out *[]string, depth int) {
	scope := Scope{}
	for k, v := range caller {
		if k != "options" && k != "state" {
			scope[k] = v
		}
	}
	options := map[string]any{}
	for _, option := range custom.Options {
		if option.Arg("default") != nil {
			options[cdsl.LiteralValue(option.Arg("name")).String()] = Eval(option.Arg("default"), scope)
		}
	}
	for _, key := range node.Args.Keys() {
		if key != "child" && key != "variant" {
			options[key] = Eval(node.Args.Get(key), caller)
		}
	}
	scope["options"] = options
	state := map[string]any{}
	for _, name := range custom.States.Keys() {
		state[name] = Eval(custom.States.Get(name), scope)
	}
	scope["state"] = state
	for _, name := range custom.Lets.Keys() {
		scope[name] = Eval(custom.Lets.Get(name), scope)
	}
	if child := node.Args.Get("child"); child != nil {
		scope["#outlet"] = func() []string {
			var inner []string
			render(child, caller, components, nil, &inner, depth+1)
			return inner
		}
	}
	if len(custom.Variants) == 0 {
		return
	}
	chosen := custom.Variants[0]
	want := String(Eval(node.Args.Get("variant"), caller))
	if want == "" && custom.Root != nil {
		want = String(Eval(custom.Root.Arg("defaultVariant"), scope))
	}
	for _, variant := range custom.Variants {
		if want != "" && cdsl.LiteralValue(variant.Arg("id")).String() == want {
			chosen = variant
		}
	}
	render(chosen.Arg("build"), scope, components, custom, out, depth+1)
}
