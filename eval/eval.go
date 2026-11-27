// Package eval works out Flux expressions in Go, for flux test: the Studio
// preview's evaluator (upskaleapp's evaluator.ts) and its function library
// (fluxFunctions.ts), ported. Values are nil, bool, float64, string, []any,
// map[string]any and Func (a lambda).
//
// What depends on the device or the store (isMobile(), formatMoney(),
// currentRoute()…) isn't here: a test gives such values itself.
package eval

import (
	"math"
	"strings"
	"unicode/utf16"

	"github.com/iamsinyagepr/flux/cdsl"
	"github.com/iamsinyagepr/flux/js"
)

// Func is a lambda's value: x => … called on one value.
type Func func(any) any

// Scope is the names an expression reads, by name.
type Scope map[string]any

// Eval works out an expression in a scope.
func Eval(e *cdsl.Expr, scope Scope) any {
	if e == nil {
		return nil
	}
	run := func(x *cdsl.Expr) any { return Eval(x, scope) }
	switch e.Kind {
	case cdsl.Literal:
		if e.Segments != nil {
			var b strings.Builder
			for _, part := range e.Segments {
				if part.Expr == nil {
					b.WriteString(part.Text)
				} else {
					b.WriteString(String(run(part.Expr)))
				}
			}
			return b.String()
		}
		return fromJS(e.Value)
	case cdsl.Ref:
		var value any = map[string]any(scope)
		for _, key := range strings.Split(e.Name, ".") {
			m, ok := value.(map[string]any)
			if !ok || key == "__proto__" || key == "constructor" || key == "prototype" {
				return nil
			}
			if s, ok := value.(Scope); ok {
				m = s
			}
			next, has := m[key]
			if !has {
				return nil
			}
			value = next
		}
		return value
	case cdsl.List:
		out := make([]any, len(e.Items))
		for i, item := range e.Items {
			out[i] = run(item)
		}
		return out
	case cdsl.Record:
		out := map[string]any{}
		for _, key := range e.Args.Keys() {
			out[key] = run(e.Args.Get(key))
		}
		return out
	case cdsl.Lambda:
		param, body := e.Name, e.Child
		return Func(func(value any) any {
			inner := make(Scope, len(scope)+1)
			for k, v := range scope {
				inner[k] = v
			}
			inner[param] = value
			return Eval(body, inner)
		})
	case cdsl.Unary:
		value := run(e.Child)
		if e.Op == "!" {
			return !Truthy(value)
		}
		if n, ok := value.(float64); ok {
			return -n
		}
		return nil
	case cdsl.Conditional:
		if Truthy(run(e.Condition)) {
			return run(e.Yes)
		}
		return run(e.No)
	case cdsl.Index:
		target, index := run(e.Target), run(e.IndexExpr)
		if list, ok := target.([]any); ok {
			if n, ok := index.(float64); ok && n == math.Trunc(n) {
				if n >= 0 && int(n) < len(list) {
					return list[int(n)]
				}
				return nil
			}
		}
		if m, ok := target.(map[string]any); ok {
			if key, ok := index.(string); ok && key != "__proto__" && key != "constructor" && key != "prototype" {
				return m[key]
			}
		}
		return nil
	case cdsl.Binary:
		return binary(e, run)
	case cdsl.Call:
		args := make([]any, len(e.Positional))
		for i, p := range e.Positional {
			args[i] = run(p)
		}
		if IsLibraryCall(e.Name, args) {
			return Library(e.Name, args)
		}
		// A function of the page's own (a Let's x => …).
		if own, ok := scope[e.Name].(Func); ok {
			return own(arg(args, 0))
		}
		return builtin(e.Name, args)
	}
	return nil
}

func binary(e *cdsl.Expr, run func(*cdsl.Expr) any) any {
	left := run(e.Left)
	switch e.Op {
	case "&&":
		if Truthy(left) {
			return run(e.Right)
		}
		return left
	case "||":
		if Truthy(left) {
			return left
		}
		return run(e.Right)
	case "??":
		if left == nil {
			return run(e.Right)
		}
		return left
	}
	right := run(e.Right)
	switch e.Op {
	case "==":
		return StrictEquals(left, right)
	case "!=":
		return !StrictEquals(left, right)
	}
	if left == nil || right == nil {
		return nil
	}
	ls, lok := left.(string)
	rs, rok := right.(string)
	if e.Op == "+" && lok && rok {
		out := ls + rs
		if units := utf16.Encode([]rune(out)); len(units) > 8000 {
			out = string(utf16.Decode(units[:8000]))
		}
		return out
	}
	l, lnum := left.(float64)
	r, rnum := right.(float64)
	if !lnum || !rnum {
		if lok && rok {
			c := compareText(ls, rs)
			switch e.Op {
			case "<":
				return c < 0
			case ">":
				return c > 0
			case "<=":
				return c <= 0
			case ">=":
				return c >= 0
			}
		}
		return nil
	}
	switch e.Op {
	case "+":
		return l + r
	case "-":
		return l - r
	case "*":
		return l * r
	case "/":
		if r == 0 {
			return nil
		}
		return l / r
	case "%":
		if r == 0 {
			return nil
		}
		return math.Mod(l, r)
	case "<":
		return l < r
	case "<=":
		return l <= r
	case ">":
		return l > r
	case ">=":
		return l >= r
	}
	return nil
}

// Truthy is JavaScript's truth, as the preview's evaluator has it.
func Truthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case float64:
		return x != 0 && !math.IsNaN(x)
	case string:
		return x != ""
	}
	return true
}

// StrictEquals is JavaScript's ===: lists, records and functions are equal
// only to themselves, and nothing here is the same one twice.
func StrictEquals(a, b any) bool {
	switch x := a.(type) {
	case nil:
		return b == nil
	case bool:
		y, ok := b.(bool)
		return ok && x == y
	case float64:
		y, ok := b.(float64)
		return ok && x == y
	case string:
		y, ok := b.(string)
		return ok && x == y
	}
	return false
}

// String is JavaScript's String(value), and "" for null.
func String(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return js.NumberString(x)
	case string:
		return x
	case []any:
		parts := make([]string, len(x))
		for i, item := range x {
			if item != nil {
				parts[i] = String(item)
			}
		}
		return strings.Join(parts, ",")
	case Func:
		return "x => …"
	}
	return "[object Object]"
}

func compareText(a, b string) int {
	x, y := utf16.Encode([]rune(a)), utf16.Encode([]rune(b))
	for i := 0; i < len(x) && i < len(y); i++ {
		if x[i] != y[i] {
			if x[i] < y[i] {
				return -1
			}
			return 1
		}
	}
	switch {
	case len(x) < len(y):
		return -1
	case len(x) > len(y):
		return 1
	}
	return 0
}

func fromJS(v js.Value) any {
	switch v.Kind() {
	case js.Number:
		return v.Num()
	case js.String:
		return v.Str()
	case js.Boolean:
		return v.Truthy()
	}
	return nil
}

func arg(args []any, i int) any {
	if i < len(args) {
		return args[i]
	}
	return nil
}

// builtin is the preview evaluator's own functions (evaluator.ts's switch).
func builtin(name string, args []any) any {
	a, b, c := arg(args, 0), arg(args, 1), arg(args, 2)
	number := func(v any) float64 {
		if n, ok := v.(float64); ok && !math.IsInf(n, 0) && !math.IsNaN(n) {
			return n
		}
		return 0
	}
	switch name {
	case "upper", "lower":
		if a == nil {
			return nil
		}
		if name == "upper" {
			return strings.ToUpper(String(a))
		}
		return strings.ToLower(String(a))
	case "truncate":
		if a == nil {
			return nil
		}
		units := utf16.Encode([]rune(String(a)))
		n := int(math.Max(0, number(b)))
		if n < len(units) {
			units = units[:n]
		}
		return string(utf16.Decode(units))
	case "length", "count":
		switch x := a.(type) {
		case string:
			return float64(len(utf16.Encode([]rune(x))))
		case []any:
			return float64(len(x))
		}
		return 0.0
	case "join":
		list, ok := a.([]any)
		if !ok {
			return ""
		}
		parts := make([]string, len(list))
		for i, item := range list {
			switch item.(type) {
			case map[string]any, []any, Func:
			default:
				parts[i] = String(item)
			}
		}
		return strings.Join(parts, String(b))
	case "contains":
		switch x := a.(type) {
		case string:
			return strings.Contains(x, String(b))
		case []any:
			for _, item := range x {
				if StrictEquals(item, b) {
					return true
				}
			}
		}
		return false
	case "isEmpty":
		if list, ok := a.([]any); ok {
			return len(list) == 0
		}
		return a == nil || a == ""
	case "min":
		return math.Min(number(a), number(b))
	case "max":
		return math.Max(number(a), number(b))
	case "round":
		return math.Floor(number(a) + 0.5)
	case "floor":
		return math.Floor(number(a))
	case "ceil":
		return math.Ceil(number(a))
	case "clamp":
		return math.Min(number(c), math.Max(number(b), number(a)))
	case "take":
		list, ok := a.([]any)
		if !ok {
			return []any{}
		}
		n := int(math.Min(100, math.Max(0, number(b))))
		if n < len(list) {
			list = list[:n]
		}
		return append([]any{}, list...)
	case "first":
		if list, ok := a.([]any); ok && len(list) > 0 {
			return list[0]
		}
		return nil
	case "discountPercent":
		x, xok := a.(float64)
		y, yok := b.(float64)
		if xok && yok && y > x && y > 0 {
			return math.Floor((1-x/y)*100 + 0.5)
		}
		return 0.0
	case "ratio":
		parts := strings.Split(String(a), ":")
		if len(parts) == 2 {
			w, werr := parseNumber(parts[0])
			h, herr := parseNumber(parts[1])
			if werr && herr && w > 0 && h > 0 {
				return w / h
			}
		}
		return nil
	case "filter":
		list, ok := a.([]any)
		field, fok := b.(string)
		if !ok || !fok {
			return []any{}
		}
		if len(list) > 200 {
			list = list[:200]
		}
		var out []any
		for _, item := range list {
			if StrictEquals(fieldOf(item, field), c) {
				out = append(out, item)
			}
		}
		if out == nil {
			return []any{}
		}
		return out
	}
	return nil
}

// fieldOf is a dotted field of a record (formRuntime.ts's fieldValue).
func fieldOf(item any, field string) any {
	value := item
	parts := strings.Split(field, ".")
	if len(parts) > 6 {
		parts = parts[:6]
	}
	for _, part := range parts {
		m, ok := value.(map[string]any)
		if !ok || part == "__proto__" || part == "constructor" || part == "prototype" {
			return nil
		}
		next, has := m[part]
		if !has {
			return nil
		}
		value = next
	}
	return value
}
