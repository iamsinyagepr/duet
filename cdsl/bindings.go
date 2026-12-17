package cdsl

import (
	"regexp"
	"strings"

	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/registry"
)

// Scope is a binding scope: each root name is a type ("Store[]") or a fixed
// list of field names (state, options, viewport…).
type Scope map[string]registry.ScopeEntry

func (s Scope) clone() Scope {
	out := make(Scope, len(s)+2)
	for k, v := range s {
		out[k] = v
	}
	return out
}

var (
	nullable   = regexp.MustCompile(`\s*\|\s*(?:null|undefined)`)
	pageType   = regexp.MustCompile(`^Page<(.+)>$`)
	recordType = regexp.MustCompile(`^Record<string,\s*(.+)>$`)
	typeT      = regexp.MustCompile(`\bT\b`)
)

func nonNull(t string) string {
	return strings.TrimSpace(nullable.ReplaceAllString(t, ""))
}

// BindingFields are a type's fields (Page<T> substituted), or none.
func BindingFields(t string) []registry.Field {
	t = nonNull(t)
	if m := pageType.FindStringSubmatch(t); m != nil {
		fields := make([]registry.Field, len(registry.PageFields))
		for i, f := range registry.PageFields {
			fields[i] = registry.Field{Name: f.Name, Type: typeT.ReplaceAllLiteralString(f.Type, m[1])}
		}
		return fields
	}
	if fields := registry.Schemas[t]; fields != nil {
		return fields
	}
	// The project's own (types.duet).
	return projectSchema(t)
}

func bindingField(t, name string) (registry.Field, bool) {
	for _, f := range BindingFields(t) {
		if f.Name == name {
			return f, true
		}
	}
	return registry.Field{}, false
}

// ElementType is "X" for "X[]", and "" for anything else.
func ElementType(t string) string {
	t = nonNull(t)
	// An external API's answer: its items are as open as it is.
	if t == "json" {
		return "json"
	}
	if strings.HasSuffix(t, "[]") {
		return t[:len(t)-2]
	}
	return ""
}

// ReferenceType is the type a dotted reference resolves to, or "" when it
// doesn't resolve.
func ReferenceType(name string, scope Scope) string {
	parts := strings.Split(name, ".")
	root, fields := parts[0], parts[1:]
	entry, ok := scope[root]
	if !ok || (!entry.IsList && entry.Type == "" && entry.Typed == nil) {
		return ""
	}
	if entry.Typed != nil {
		// Typed fields: the first one picks its type, the rest go on from there.
		if len(fields) == 0 {
			return "unknown"
		}
		t, has := entry.Typed[fields[0]]
		if !has {
			return ""
		}
		fields = fields[1:]
		if t == "unknown" {
			if len(fields) > 0 {
				return ""
			}
			return "unknown"
		}
		entry = registry.ScopeEntry{Type: t}
	}
	if entry.IsList {
		if len(fields) == 0 {
			return "unknown"
		}
		if len(fields) == 1 {
			for _, f := range entry.Fields {
				if f == fields[0] {
					return "unknown"
				}
			}
		}
		return ""
	}
	return FieldsType(entry.Type, fields)
}

// FieldsType is the type of these fields, one inside the next, of a value of
// type t ("" when one isn't there).
func FieldsType(t string, fields []string) string {
	if t == "" {
		return ""
	}
	for _, field := range fields {
		t = nonNull(t)
		// An external API's answer: any field, of any shape.
		if t == "json" {
			return "json"
		}
		if strings.HasSuffix(t, "[]") && field == "length" {
			t = "number"
			continue
		}
		if m := recordType.FindStringSubmatch(t); m != nil {
			t = m[1]
			continue
		}
		f, ok := bindingField(t, field)
		if !ok {
			return ""
		}
		t = f.Type
	}
	return t
}

// LambdaFunctions take x => … as their second argument.
var LambdaFunctions = []string{"map", "filter", "find", "any", "all", "groupBy", "sort", "sum", "unique"}

var lambdaParam = regexp.MustCompile(`^[a-z][A-Za-z0-9]*$`)

// IsLambdaFunction reports whether name takes x => ….
func IsLambdaFunction(name string) bool {
	for _, f := range LambdaFunctions {
		if f == name {
			return true
		}
	}
	return false
}

// LambdaItemType is the type of a list function's x => …'s item: its list's
// items' ("json", any, when that isn't known).
func LambdaItemType(call *Expr, scope Scope) string {
	var list *Expr
	if len(call.Positional) > 0 {
		list = call.Positional[0]
	}
	if t := ElementType(ExpressionType(list, scope)); t != "" {
		return t
	}
	return "json"
}

// ExpressionType is the type of an expression, when it is known ("" otherwise).
func ExpressionType(e *Expr, scope Scope) string {
	if e == nil {
		return ""
	}
	switch e.Kind {
	case Ref:
		return ReferenceType(e.Name, scope)
	case Index:
		// A field by its name (items[0].name), or an item by its number.
		if k := e.IndexExpr; k != nil && k.Kind == Literal && k.Segments == nil && k.Value.Kind() == js.String {
			return FieldsType(ExpressionType(e.Target, scope), []string{k.Value.Str()})
		}
		return ElementType(ExpressionType(e.Target, scope))
	case Conditional:
		if t := ExpressionType(e.Yes, scope); t != "" {
			return t
		}
		return ExpressionType(e.No, scope)
	case Call:
		var first *Expr
		if len(e.Positional) > 0 {
			first = e.Positional[0]
		}
		switch e.Name {
		case "take", "search", "filter", "reverse", "unique", "sort":
			return ExpressionType(first, scope)
		case "first", "last":
			return ElementType(ExpressionType(first, scope))
		case "split":
			return "string[]"
		case "find":
			return ElementType(ExpressionType(first, scope))
		case "map":
			var by *Expr
			if len(e.Positional) > 1 {
				by = e.Positional[1]
			}
			item := LambdaItemType(e, scope)
			t := ""
			switch {
			case by != nil && by.Kind == Lambda:
				inner := scope.clone()
				inner[by.Name] = registry.ScopeEntry{Type: item}
				t = ExpressionType(by.Child, inner)
			case by != nil && by.Kind == Literal && by.Segments == nil && by.Value.Kind() == js.String:
				t = FieldsType(item, strings.Split(by.Value.Str(), "."))
			}
			if t != "" {
				return t + "[]"
			}
			return ""
		case "groupBy":
			// Groups: any field (what they hold isn't typed).
			return "json[]"
		}
	case Record:
		return "json"
	case List:
		var first *Expr
		if len(e.Items) > 0 {
			first = e.Items[0]
		}
		if t := ExpressionType(first, scope); t != "" {
			return t + "[]"
		}
	}
	return ""
}

// rootScope is rootBindingTypes.
func rootScope() Scope {
	scope := Scope{}
	for _, b := range registry.RootBindings {
		scope[b.Name] = b.Entry
	}
	return scope
}
