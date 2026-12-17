package cdsl

import (
	"regexp"

	"github.com/iamsinyagepr/duet/js"
)

// Best-practice hints: Duet that works, written a way the guide
// (docs/best-practices.md) shows a better way to write. Warnings, never
// errors; duet check, duet dev and duet lsp report them (cmd/duet/check.go).
// Studio's language service has the same rules
// (studio/src/lib/studio/bestPractices.ts); change both.
//
//	viewport-math   a size worked out from the screen (viewport.width - 32)
//	spacers         SizedBox spacers between a Column's or Row's children, with no gap
//	hex-color       a colour written as a hex code, not the theme's

// HintDocs are where each hint is explained: a path in the guides, at its section.
var HintDocs = map[string]string{
	"viewport-math": "/docs/best-practices#say-how-it-lays-out-don-t-work-it-out",
	"spacers":       "/docs/best-practices#say-how-it-lays-out-don-t-work-it-out",
	"hex-color":     "/docs/best-practices#use-the-theme-s-tokens",
}

var hexColor = regexp.MustCompile(`^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`)

const maxHints = 20

// An option's own colour (Color(default: "#0f766e")) and the head's: hex is theirs to take.
var ownHex = map[string]bool{"Color": true, "Seo": true, "Theme": true}

func usesViewport(e *Expr) bool {
	if e == nil {
		return false
	}
	if e.Kind == Ref {
		return e.Name == "viewport.width" || e.Name == "viewport.height"
	}
	return e.Kind == Binary && (usesViewport(e.Left) || usesViewport(e.Right))
}

// isSpacer: a SizedBox that's only space, a width or a height and nothing in it.
func isSpacer(e *Expr) bool {
	if !e.IsCall("SizedBox") {
		return false
	}
	for _, key := range e.Args.Keys() {
		if key != "width" && key != "height" {
			return false
		}
	}
	return true
}

// BestPracticeHints are the hints for a file's tree, in the order its source has them.
func BestPracticeHints(root *Expr) []Diagnostic {
	var hints []Diagnostic
	hint := func(code, message string, at *Expr) {
		if len(hints) < maxHints {
			hints = append(hints, Diagnostic{Code: code, Severity: "warning", Message: message, From: at.From, To: at.To})
		}
	}
	var visit func(e *Expr)
	visit = func(e *Expr) {
		if e == nil {
			return
		}
		switch e.Kind {
		case Binary:
			// The outermost sum only: (viewport.width - 640) / 2 is one hint.
			if (e.Op == "-" || e.Op == "+") && usesViewport(e) {
				hint("viewport-math", "A size worked out from the screen: crossAxisAlignment: CrossAxisAlignment.stretch, Expanded, or maxWidth with alignment say it directly, and stay right on every screen.", e)
				return
			}
		case Literal:
			if e.Segments == nil && e.Value.Kind() == js.String && hexColor.MatchString(e.Value.Str()) {
				hint("hex-color", e.Value.Str()+" is a hex code: a Color from the theme (Color.primary, or one of your own in Config → Colors) follows light and dark.", e)
			}
		case Call:
			if ownHex[e.Name] {
				return
			}
			if children := e.Arg("children"); (e.Name == "Column" || e.Name == "Row") && e.Arg("gap") == nil && children != nil && children.Kind == List {
				var spacers []*Expr
				for _, item := range children.Items {
					if isSpacer(item) {
						spacers = append(spacers, item)
					}
				}
				if len(spacers) >= 2 {
					hint("spacers", "SizedBox spacers between children: gap: on the "+e.Name+" spaces them all the same (gap: Space.md).", spacers[0])
				}
			}
		}
		for _, child := range Children(e) {
			visit(child)
		}
	}
	visit(root)
	return hints
}
