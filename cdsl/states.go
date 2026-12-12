package cdsl

import "github.com/iamsinyagepr/duet/js"

// A Box's hover:, pressed: and focused: styles (Style(...)), as every
// renderer draws them: the Box rewritten so each value it overrides is a
// conditional on the Box's own state, read as #states.hovered,
// #states.pressed and #states.focused inside a wrapper that tracks them.
// A port of upskaleapp's stateStyles.ts.

// StateStyles are a Box's state style arguments; pressed wins, then hover,
// then focus.
var StateStyles = []string{"pressed", "hover", "focused"}

var stateKeys = map[string]string{"pressed": "pressed", "hover": "hovered", "focused": "focused"}

// StyleProperties are what a Style can change, in order, each with its value
// on a Box that doesn't say (Null for none).
var StyleProperties = []struct {
	Name     string
	Fallback js.Value
}{
	{"background", js.NullValue()},
	{"border", js.NullValue()},
	{"shadow", js.NullValue()},
	{"radius", js.NullValue()},
	{"opacity", js.NumberValue(1)},
	{"scale", js.NumberValue(1)},
	{"rotate", js.NumberValue(0)},
	{"translateX", js.NumberValue(0)},
	{"translateY", js.NumberValue(0)},
}

// StatesName is the name the wrapper's states go by inside it: no source
// can write it.
const StatesName = "#states"

// HasStateStyles reports whether a Box has state styles.
func HasStateStyles(node *Expr) bool {
	if !node.IsCall("Box") {
		return false
	}
	for _, state := range StateStyles {
		if node.Args.Has(state) {
			return true
		}
	}
	return false
}

// WithStateStyles is the Box with its state styles folded into its values
// (and gone as arguments).
func WithStateStyles(node *Expr) *Expr {
	args := &Args{}
	isState := func(key string) bool {
		for _, state := range StateStyles {
			if state == key {
				return true
			}
		}
		return false
	}
	folded := map[string]*Expr{}
	for _, property := range StyleProperties {
		type layer struct {
			state string
			value *Expr
		}
		var layers []layer
		for _, state := range StateStyles {
			if style := node.Args.Get(state); style.IsCall("Style") && style.Args.Has(property.Name) {
				layers = append(layers, layer{state, style.Args.Get(property.Name)})
			}
		}
		if len(layers) == 0 {
			continue
		}
		value := node.Args.Get(property.Name)
		if value == nil {
			value = &Expr{Kind: Literal, Value: property.Fallback, From: node.From, To: node.To}
		}
		for i := len(layers) - 1; i >= 0; i-- {
			condition := &Expr{Kind: Ref, Name: StatesName + "." + stateKeys[layers[i].state], From: node.From, To: node.To}
			value = &Expr{Kind: Conditional, Condition: condition, Yes: layers[i].value, No: value, From: node.From, To: node.To}
		}
		folded[property.Name] = value
	}
	for _, key := range node.Args.Keys() {
		if isState(key) {
			continue
		}
		if value, ok := folded[key]; ok {
			args.set(key, value)
			delete(folded, key)
		} else {
			args.set(key, node.Args.Get(key))
		}
	}
	for _, property := range StyleProperties {
		if value, ok := folded[property.Name]; ok {
			args.set(property.Name, value)
		}
	}
	out := *node
	out.Args = args
	return &out
}
