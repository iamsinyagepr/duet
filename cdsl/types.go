package cdsl

import (
	"regexp"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/registry"
)

// A project's own types (types.duet), beside the API's (bindings.json): the
// shape of data the project brings itself (a data file, another API's
// answer), so a page that declares dish<Dish> is checked, and completed, as
// it is for the API's.
//
//	Type(name: "Dish", fields: {
//	  id: "string",
//	  name: "string",
//	  price_cents: "Cents",
//	  sides: "Side[]",
//	  note: "string | null",
//	})
//
// A field's type is string, number, boolean, Cents or json, one of the
// API's types (Store, Product…) or another of the project's, with [] for a
// list and | null when it may be missing. dataBindings.ts's projectTypes
// holds the same rules for the editors.

// TypesFile is the file a project's types are in, beside duet.json.
const TypesFile = "types"

var (
	projectTypesMu sync.RWMutex
	projectTypes   map[string][]registry.Field
)

// SetProjectTypes makes a project's types the ones its sources are checked
// with, from now on (project.Load sets them as it reads the project).
func SetProjectTypes(types map[string][]registry.Field) {
	projectTypesMu.Lock()
	defer projectTypesMu.Unlock()
	projectTypes = types
}

func projectSchema(name string) []registry.Field {
	projectTypesMu.RLock()
	defer projectTypesMu.RUnlock()
	return projectTypes[name]
}

var (
	typeName      = regexp.MustCompile(`^[A-Z][A-Za-z0-9]{0,63}$`)
	fieldName     = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,63}$`)
	primitiveType = map[string]bool{"string": true, "number": true, "boolean": true, "Cents": true, "json": true}
)

// AnalyzeTypes reads types.duet: each Type(...) in it, by name, and what's
// wrong with any.
func AnalyzeTypes(source string) (types map[string][]registry.Field, diagnostics []Diagnostic) {
	types = map[string][]registry.Field{}
	if js.Trim(source) == "" {
		return types, nil
	}
	items, problem := ParseExpressions(source)
	if problem != nil {
		return types, []Diagnostic{*problem}
	}
	report := func(e *Expr, message string) {
		diagnostics = append(diagnostics, Diagnostic{Code: "type", Severity: "error", Message: message, From: e.From, To: e.To})
	}
	type pending struct {
		expr  *Expr
		field string
		t     string
	}
	var references []pending
	for _, item := range items {
		if !item.IsCall("Type") {
			report(item, `types.duet holds Type(name: "Dish", fields: { name: "string", … }) declarations, one after another.`)
			continue
		}
		name := Text(item.Arg("name"))
		switch {
		case !typeName.MatchString(name):
			report(orExpr(item.Arg("name"), item), `A type's name starts with a capital letter: Type(name: "Dish", …).`)
			continue
		case len(registry.Schemas[name]) > 0 || primitiveType[name]:
			report(item.Arg("name"), name+" is one of the API's types already: give yours another name.")
			continue
		case types[name] != nil:
			report(item.Arg("name"), "There's another type named "+name+" above.")
			continue
		}
		given := item.Arg("fields")
		if given == nil || given.Kind != Record || given.Args.Len() == 0 {
			report(orExpr(given, item), `A type's fields are a record of each field's type: fields: { name: "string", price_cents: "Cents" }.`)
			continue
		}
		fields := make([]registry.Field, 0, given.Args.Len())
		for _, key := range given.Args.Keys() {
			value := given.Args.Get(key)
			t := Text(value)
			switch {
			case !fieldName.MatchString(key):
				report(value, key+" isn't a field name: letters, digits and _.")
				continue
			case LiteralValue(value).Kind() != js.String || strings.TrimSpace(t) == "":
				report(value, `A field's type is text: "string", "number", "boolean", "Cents", a type's name, with [] for a list.`)
				continue
			}
			t = strings.TrimSpace(t)
			fields = append(fields, registry.Field{Name: key, Type: t})
			references = append(references, pending{value, key, t})
		}
		types[name] = fields
	}
	// Each field's type is one there is: a primitive, the API's, or the project's.
	for _, ref := range references {
		base := strings.TrimSpace(nullable.ReplaceAllString(ref.t, ""))
		for strings.HasSuffix(base, "[]") {
			base = strings.TrimSuffix(base, "[]")
		}
		if primitiveType[base] || len(registry.Schemas[base]) > 0 || types[base] != nil {
			continue
		}
		report(ref.expr, "There's no type "+base+": a field is string, number, boolean, Cents, json, one of the API's types or one declared here.")
	}
	return types, diagnostics
}

func orExpr(e, fallback *Expr) *Expr {
	if e != nil {
		return e
	}
	return fallback
}

// ParseExpressions parses a file of expressions one after another (commas
// between them optional): types.duet's declarations.
func ParseExpressions(source string) (items []*Expr, problem *Diagnostic) {
	length := js.Len(source)
	defer func() {
		if r := recover(); r != nil {
			issue, ok := r.(*SourceError)
			if !ok {
				issue = &SourceError{"Unable to parse this file.", 0, 1}
			}
			items, problem = nil, &Diagnostic{Code: "syntax", Severity: "error", Message: issue.Message,
				From: issue.From, To: min(length, issue.To)}
		}
	}()
	if js.Bytes(source) > MaxSourceBytes {
		fail("Source exceeds 64 KB.", 0, length)
	}
	p := &parser{tokens: lex(js.Units(source), 0)}
	for p.peek().Kind != EndToken {
		items = append(items, p.expression(0))
		p.accept(",")
		if len(items) > 500 {
			fail("Too many declarations in one file.", p.peek().From, p.peek().To)
		}
	}
	return items, nil
}

// ProjectTypesSnapshot is the project's types as they are now: what a
// compile cache keys on, so a change to types.duet checks every source again.
func ProjectTypesSnapshot() map[string][]registry.Field {
	projectTypesMu.RLock()
	defer projectTypesMu.RUnlock()
	return projectTypes
}
