package cdsl

// A package's triggers and actions: what it declares in its duet.json's
// package (triggers, actions), and what its custom/<Module>.tsx and
// custom/<Module>.dart carry out. A page reacts to a trigger with
// On(trigger: Notifications.message, do: …) and runs an action as it runs a
// built-in one: Button(onTap: Notifications.enable()). hooks.ts keeps the
// same rules for the editors.

import (
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet/registry"
)

// Hook is one trigger or action a package declares.
type Hook struct {
	Description string `json:"description,omitempty"`
	// Params are what it's given, by name: string, number, boolean or json,
	// "name!" for one it can't do without.
	Params map[string]string `json:"params,omitempty"`
	// Event is what a trigger's event holds, or what an action's onDone
	// gets as event, by field: string, number, boolean or json.
	Event map[string]string `json:"event,omitempty"`
}

// PackageHooks are one package's triggers and actions.
type PackageHooks struct {
	// Package is its name (notifications); Module its name in pages
	// (Notifications), and the name of the custom/ files carrying them out.
	Package, Module string
	Triggers        map[string]Hook
	Actions         map[string]Hook
}

var (
	projectHooksMu sync.RWMutex
	projectHooks   []PackageHooks
)

// SetProjectHooks makes the project's packages' triggers and actions the
// ones its sources are checked and built with (project.Load sets them).
func SetProjectHooks(hooks []PackageHooks) {
	projectHooksMu.Lock()
	defer projectHooksMu.Unlock()
	projectHooks = hooks
}

// ProjectHooksSnapshot is the hooks as they are now: what a compile cache keys on.
func ProjectHooksSnapshot() []PackageHooks {
	projectHooksMu.RLock()
	defer projectHooksMu.RUnlock()
	return projectHooks
}

// ModuleName is a package's name in pages: google-maps is GoogleMaps.
func ModuleName(pkg string) string {
	var out strings.Builder
	for _, word := range strings.Split(pkg, "-") {
		if word != "" {
			out.WriteString(strings.ToUpper(word[:1]) + word[1:])
		}
	}
	return out.String()
}

// HookName is a trigger's or an action's name: lowercase first, letters and digits.
var HookName = regexp.MustCompile(`^[a-z][A-Za-z0-9]{0,39}$`)

// HookType is a param's or an event field's type.
var HookType = map[string]bool{"string": true, "number": true, "boolean": true, "json": true}

// findHook is Module.name's trigger (or action), if a package declares it.
func findHook(name string, action bool) (*PackageHooks, *Hook) {
	module, hook, found := strings.Cut(name, ".")
	if !found || strings.Contains(hook, ".") {
		return nil, nil
	}
	projectHooksMu.RLock()
	defer projectHooksMu.RUnlock()
	for i := range projectHooks {
		pkg := &projectHooks[i]
		if pkg.Module != module {
			continue
		}
		set := pkg.Triggers
		if action {
			set = pkg.Actions
		}
		if h, ok := set[hook]; ok {
			return pkg, &h
		}
	}
	return nil, nil
}

// FindTrigger is a package's trigger by its name in pages (Notifications.message).
func FindTrigger(name string) (*PackageHooks, *Hook) { return findHook(name, false) }

// FindAction is a package's action by its name in pages (Notifications.enable).
func FindAction(name string) (*PackageHooks, *Hook) { return findHook(name, true) }

// IsModule says whether a name is a package's (Notifications), for a
// better problem than an unknown name.
func IsModule(name string) bool {
	projectHooksMu.RLock()
	defer projectHooksMu.RUnlock()
	for _, pkg := range projectHooks {
		if pkg.Module == name {
			return true
		}
	}
	return false
}

// registryType is a hook's param type as the checker knows it.
func registryType(t string) string {
	switch t {
	case "string":
		return "String"
	case "number":
		return "Number"
	case "boolean":
		return "Bool"
	}
	return "Any"
}

// hookEntry is a hook as the checker checks a call of it: its params, and
// for an action onDone and onError.
func hookEntry(name string, hook *Hook, action bool) *registry.Entry {
	entry := &registry.Entry{Name: name, Group: "Actions"}
	if !action {
		entry.Group = "Values"
	}
	names := make([]string, 0, len(hook.Params))
	for key := range hook.Params {
		names = append(names, key)
	}
	sort.Strings(names)
	for _, key := range names {
		param := strings.TrimSuffix(key, "!")
		entry.Params = append(entry.Params, registry.Param{Name: param, Type: registryType(hook.Params[key])})
		if strings.HasSuffix(key, "!") {
			entry.Required = append(entry.Required, param)
		}
	}
	if action {
		entry.Params = append(entry.Params, registry.Param{Name: "onDone", Type: "Action"}, registry.Param{Name: "onError", Type: "Action"})
	}
	return entry
}

// HookParams are a hook's params' names, without the ! of a required one.
func HookParams(hook *Hook) []string {
	var names []string
	for key := range hook.Params {
		names = append(names, strings.TrimSuffix(key, "!"))
	}
	sort.Strings(names)
	return names
}

// eventScope is what event holds where a hook's event is given.
func eventScope(fields map[string]string) registry.ScopeEntry {
	typed := map[string]string{}
	for name, t := range fields {
		if t == "json" || !HookType[t] {
			t = "json"
		}
		typed[name] = t
	}
	return registry.ScopeEntry{Typed: typed}
}

// errorEvent is what onError gets as event.
var errorEvent = map[string]string{"error": "string"}

// TriggerName is On's trigger's name: Notifications.message, as a name or a call.
func TriggerName(trigger *Expr) string { return triggerName(trigger) }

func triggerName(trigger *Expr) string {
	if trigger == nil || (trigger.Kind != Ref && trigger.Kind != Call) {
		return ""
	}
	return trigger.Name
}

// checkTrigger checks On's trigger: a package's, given what it needs.
func checkTrigger(trigger *Expr, scope Scope, visit func(*Expr, Scope, *Expr, string), issue func(*Expr, string)) {
	name := triggerName(trigger)
	if name == "" {
		issue(trigger, "trigger is a package's trigger: On(trigger: Notifications.message, do: …).")
		return
	}
	_, hook := FindTrigger(name)
	if hook == nil {
		module, _, _ := strings.Cut(name, ".")
		if IsModule(module) {
			issue(trigger, module+" has no trigger "+strings.TrimPrefix(name, module+".")+": its package's duet.json lists what it has.")
		} else {
			issue(trigger, name+" isn't a trigger: triggers come with packages (Packages, in the editor's bar).")
		}
		return
	}
	entry := hookEntry(name, hook, false)
	given := map[string]bool{}
	if trigger.Kind == Call {
		if len(trigger.Positional) > 0 {
			issue(trigger, name+"'s values are named: "+name+"(name: value).")
		}
		for _, key := range trigger.Args.Keys() {
			given[key] = true
			value := trigger.Args.Get(key)
			expected, ok := entry.Param(key)
			if !ok {
				issue(value, "Unknown parameter "+key+" on "+name+".")
				continue
			}
			literal := LiteralValue(value)
			if !literal.IsNullish() {
				if expected == "Bool" && literal.TypeOf() != "boolean" {
					issue(value, key+" must be a boolean.")
				}
				if expected == "Number" && literal.TypeOf() != "number" {
					issue(value, key+" must be a number.")
				}
				if expected == "String" && literal.TypeOf() != "string" {
					issue(value, key+" must be text.")
				}
			}
			visit(value, scope, trigger, key)
		}
	}
	for _, required := range entry.Required {
		if !given[required] {
			issue(trigger, name+" requires "+required+": "+name+"("+required+": …).")
		}
	}
}
