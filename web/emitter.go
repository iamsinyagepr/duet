package web

import (
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/config"
	"github.com/iamsinyagepr/duet/dart"
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/pagedata"
	"github.com/iamsinyagepr/duet/registry"
)

// A document (a page or a project component) and the React function it
// compiles to.
type definition struct {
	documentID string
	name       string // the exported function: StudioPage3Menu, StudioComponentGrocerHeader
	file       string // src/pages/menu.tsx
	analysis   *cdsl.Analysis
}

// scope is what a name means where an expression is compiled: the variable
// holding the component's options, and ForEach's item and index names.
type scope struct {
	options string
	aliases map[string]string
}

func (s scope) with(name, code string) scope {
	aliases := make(map[string]string, len(s.aliases)+1)
	for k, v := range s.aliases {
		aliases[k] = v
	}
	aliases[name] = code
	return scope{options: s.options, aliases: aliases}
}

type unsupported struct {
	node    *cdsl.Expr
	message string
}

type emitter struct {
	in         *Input
	def        *definition
	components map[string]*definition
	// imports: module → names, for this file.
	imports map[string]map[string]bool
	deps    []*definition
	serial  int
	// spreading is the component call being drawn in a children list whose
	// Fragment spreads into it (childItems): it's given spread.
	spreading *cdsl.Expr
	steps     int
	parts     map[string]bool
	// warnings are things that compile but don't work on the web yet.
	warnings []warning
	// clientData are the page's Data fetched in the browser (pageRoute):
	// its head, made on the server, can't read them.
	clientData map[string]bool
}

type warning struct {
	node    *cdsl.Expr
	message string
}

func newEmitter(in *Input, d *definition, components map[string]*definition) *emitter {
	return &emitter{in: in, def: d, components: components, imports: map[string]map[string]bool{}, parts: map[string]bool{}}
}

func (e *emitter) fail(node *cdsl.Expr, message string) {
	panic(&unsupported{node, message})
}

func (e *emitter) warn(node *cdsl.Expr, message string) {
	for _, w := range e.warnings {
		if w.node == node {
			return
		}
	}
	e.warnings = append(e.warnings, warning{node, message})
}

func (e *emitter) use(module, name string) {
	if e.imports[module] == nil {
		e.imports[module] = map[string]bool{}
	}
	e.imports[module][name] = true
}

// q is a JS string literal.
func q(s string) string { return js.Stringify(s) }

func (e *emitter) tick(node *cdsl.Expr) {
	e.steps++
	if e.steps > 40000 {
		e.fail(node, "Web generation expansion limit exceeded.")
	}
}

// ---------------------------------------------------------------- expressions

func (e *emitter) expr(node *cdsl.Expr, s scope) string {
	if node == nil {
		return "undefined"
	}
	e.tick(node)
	ex := func(x *cdsl.Expr) string { return e.expr(x, s) }
	switch node.Kind {
	case cdsl.Literal:
		if node.Segments != nil {
			parts := make([]string, len(node.Segments))
			for i, part := range node.Segments {
				if part.Expr == nil {
					parts[i] = q(part.Text)
				} else {
					parts[i] = "rt.text(" + ex(part.Expr) + ")"
				}
			}
			return "[" + strings.Join(parts, ", ") + "].join(\"\")"
		}
		if node.Value.Kind() == js.String {
			return q(node.Value.Str())
		}
		if node.Value.IsUndefined() {
			return "undefined"
		}
		return node.Value.String()
	case cdsl.List:
		items := make([]string, len(node.Items))
		for i, item := range node.Items {
			items[i] = ex(item)
		}
		return "[" + strings.Join(items, ", ") + "]"
	case cdsl.Ref:
		parts := strings.Split(node.Name, ".")
		head, path := parts[0], parts[1:]
		read := func(target string, path []string) string {
			if len(path) == 0 {
				return target
			}
			return "rt.read(" + target + ", " + pathList(path) + ")"
		}
		switch head {
		case "options":
			return read(s.options, path)
		case "state":
			return read("st", path)
		case "event":
			return read("event", path)
		case "input":
			return read("event", append([]string{"input"}, path...))
		}
		if alias, ok := s.aliases[head]; ok {
			return read(alias, path)
		}
		if head != "" && head[0] >= 'A' && head[0] <= 'Z' {
			return e.token(node)
		}
		// A Let's name: its value, worked out where it's read.
		if value := e.def.analysis.Lets.Get(head); value != nil {
			return read("("+e.expr(value, scope{options: s.options, aliases: map[string]string{}})+")", path)
		}
		// The customer's own (usingClient's Client.x()): read live.
		if client := cdsl.ClientImports(e.def.analysis.Root)[head]; client != "" {
			return read("rt.client(b, "+q(client)+")", path)
		}
		return read("b", parts)
	case cdsl.Index:
		return "rt.read(" + ex(node.Target) + ", [" + ex(node.IndexExpr) + "])"
	case cdsl.Record:
		entries := make([]string, 0, node.Args.Len())
		for _, key := range node.Args.Keys() {
			entries = append(entries, q(key)+": "+ex(node.Args.Get(key)))
		}
		// In parentheses: an arrow function's body is then a value, not a block.
		return "({" + strings.Join(entries, ", ") + "})"
	case cdsl.Lambda:
		// x => … is a function; x is duetX inside it.
		name := dart.LambdaName(node.Name)
		return "((" + name + ": unknown) => " + e.expr(node.Child, s.with(node.Name, name)) + ")"
	case cdsl.Conditional:
		return "(rt.truthy(" + ex(node.Condition) + ") ? " + ex(node.Yes) + " : " + ex(node.No) + ")"
	case cdsl.Unary:
		if node.Op == "!" {
			return "!rt.truthy(" + ex(node.Child) + ")"
		}
		return "(-rt.num(" + ex(node.Child) + "))"
	case cdsl.Binary:
		return "rt.binary(" + q(node.Op) + ", " + ex(node.Left) + ", () => " + ex(node.Right) + ")"
	case cdsl.Call:
		return e.callValue(node, s)
	}
	e.fail(node, "This expression is not supported on the web yet.")
	return ""
}

func (e *emitter) callValue(node *cdsl.Expr, s scope) string {
	ex := func(x *cdsl.Expr) string { return e.expr(x, s) }
	a := node.Args
	opt := func(name string) string {
		if a.Has(name) {
			return ex(a.Get(name))
		}
		return "undefined"
	}
	switch node.Name {
	case "Responsive":
		return "rt.responsive(b, " + opt("base") + ", " + opt("md") + ", " + opt("lg") + ")"
	case "Insets":
		either := func(first, second string) string {
			if a.Has(first) {
				return ex(a.Get(first))
			}
			if a.Has(second) {
				return ex(a.Get(second))
			}
			return "0"
		}
		return "rt.insets(" + either("top", "y") + ", " + either("right", "x") + ", " + either("bottom", "y") + ", " + either("left", "x") + ")"
	case "Gradient":
		stops := []string{opt("from")}
		if via := a.Get("via"); via != nil && via.Kind == cdsl.List {
			for _, item := range via.Items {
				stops = append(stops, ex(item))
			}
		}
		stops = append(stops, opt("to"))
		style := "linear"
		if st := a.Get("style"); st != nil && st.Kind == cdsl.Ref {
			style = strings.TrimPrefix(st.Name, "GradientStyle.")
		}
		return "rt.gradient(" + q(style) + ", [" + strings.Join(stops, ", ") + "], " + opt("begin") + ", " + opt("end") + ")"
	case "Border":
		// Its sides, when any is named: only those named true are drawn.
		sides := ""
		if a.Has("top") || a.Has("right") || a.Has("bottom") || a.Has("left") {
			side := func(name string) string {
				if a.Has(name) {
					return ex(a.Get(name))
				}
				return "false"
			}
			sides = ", [" + side("top") + ", " + side("right") + ", " + side("bottom") + ", " + side("left") + "]"
		}
		return "rt.border(" + opt("width") + ", " + opt("color") + sides + ")"
	case "Span":
		// A run of Text(spans:): its own style, tappable with onTap.
		var fields []string
		for _, key := range []string{"text", "size", "weight", "color", "fontStyle", "decoration", "background", "fontFamily", "letterSpacing"} {
			if a.Has(key) {
				fields = append(fields, key+": "+ex(a.Get(key)))
			}
		}
		tap := ""
		if a.Has("onTap") {
			tap = ", (event: rt.Event) => { " + e.action(a.Get("onTap"), s) + " }"
		}
		return "rt.span({ " + strings.Join(fields, ", ") + " }" + tap + ")"
	case "BoxShadow":
		return "rt.boxShadow(" + opt("color") + ", " + opt("blur") + ", " + opt("x") + ", " + opt("y") + ", " + opt("spread") + ")"
	case "Corners":
		corner := func(name, side, other string) string {
			for _, key := range []string{name, side, other} {
				if a.Has(key) {
					return ex(a.Get(key))
				}
			}
			return "0"
		}
		return "rt.corners(" + corner("topLeft", "top", "left") + ", " + corner("topRight", "top", "right") + ", " +
			corner("bottomRight", "bottom", "right") + ", " + corner("bottomLeft", "bottom", "left") + ")"
	case "t":
		// In the component's language (lang, from rt.useLanguage()).
		var args []string
		for _, p := range node.Positional {
			args = append(args, ex(p))
		}
		return "rt.t(lang, " + strings.Join(args, ", ") + ")"
	case "language":
		return "lang"
	case "isMobile", "isTablet", "isDesktop":
		return "rt." + node.Name + "(b)"
	}
	if registry.Functions[node.Name] != nil {
		args := make([]string, len(node.Positional))
		for i, p := range node.Positional {
			args[i] = ex(p)
		}
		return "rt.fn(b, " + q(node.Name) + ", [" + strings.Join(args, ", ") + "])"
	}
	// A function of the page's own: its Let's function, called.
	if own := e.def.analysis.Lets.Get(node.Name); own != nil && own.Kind == cdsl.Lambda {
		var arg *cdsl.Expr
		if len(node.Positional) > 0 {
			arg = node.Positional[0]
		}
		return "(" + e.expr(own, scope{options: s.options, aliases: map[string]string{}}) + ")(" + ex(arg) + ")"
	}
	if c := registry.Constructors[node.Name]; (c != nil && c.Group == "Actions") || node.Name == "Asset" {
		entries := []string{"$: " + q(node.Name)}
		for _, key := range a.Keys() {
			entries = append(entries, q(key)+": "+ex(a.Get(key)))
		}
		return "{ " + strings.Join(entries, ", ") + " }"
	}
	e.fail(node, node.Name+"() is not supported in web expressions yet.")
	return ""
}

var (
	sizeGroups = map[string]string{"Space": "spacing", "Radius": "radii", "FontSize": "fontSizes", "Size": "iconSizes"}
	weights    = map[string]string{"thin": "100", "extralight": "200", "light": "300", "regular": "400", "medium": "500", "semibold": "600", "bold": "700", "extrabold": "800", "black": "900"}
	iconFamily = map[string]string{"MaterialIcons": "material", "FeatherIcons": "feather", "BootstrapIcons": "bootstrap"}
)

func (e *emitter) configNumber(group, key string) (float64, bool) {
	if value := e.in.Config.Field(group).Field(key); value != nil && !value.Value().IsNullish() {
		return value.Number, true
	}
	return registry.SizeDefault(group, key)
}

// token is a Family.key token's value on the web: a number for sizes, a CSS
// colour for colours, a react-icons component for icons, its key otherwise.
func (e *emitter) token(node *cdsl.Expr) string {
	parts := strings.SplitN(node.Name, ".", 3)
	family, key := parts[0], ""
	if len(parts) > 1 {
		key = parts[1]
	}
	if family == "Route" {
		return "rt.route(" + q(key) + ")"
	}
	if group, ok := sizeGroups[family]; ok {
		if value, found := e.configNumber(group, key); found {
			return js.NumberString(value)
		}
	}
	if family == "Color" {
		colors := e.in.Config.Field("colors")
		if registry.IsColorVariable(key) || (colors.IsObject() && colors.Object.Has(key)) {
			// A theme variable, so a dark palette repaints it.
			return q("var(--studio-" + key + ")")
		}
	}
	if family == "FontWeight" {
		if w, ok := weights[key]; ok {
			return w
		}
	}
	library := iconFamily[family]
	if family == "Icons" {
		library = "material"
		if lib := e.in.Config.Field("iconLibrary"); lib != nil && !lib.Value().IsNullish() {
			library = lib.Value().String()
		}
	}
	if library != "" {
		if glyph := iconGlyphs[library][key]; glyph != "" {
			e.use(iconPackages[library], glyph)
			return glyph
		}
		// Any of a library's own: MaterialIcons.local_pizza is MdLocalPizza,
		// FeatherIcons.shoppingBag LuShoppingBag, BootstrapIcons.bag_fill BsBagFill.
		if registry.IsIconName(family, key) {
			glyph, pkg := registry.WebGlyph(family, key), registry.WebPackage(family)
			if e.in.Icons != nil {
				if has, known := e.in.Icons(pkg, glyph); known && !has {
					e.fail(node, "There's no icon "+node.Name+": "+pkg+" has no "+glyph+".")
				}
			}
			e.use(pkg, glyph)
			return glyph
		}
		e.fail(node, "There's no icon "+node.Name+".")
	}
	if family == "Shadow" || family == "Effect" || registry.InFamily(family, key) ||
		contains(config.FamilyCustomTokens(e.in.Config, family), key) {
		return q(key)
	}
	e.fail(node, "Token "+node.Name+" is not supported on the web yet.")
	return ""
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// -------------------------------------------------------------------- actions

// action is the statements an action runs, inside a handler with `event`.
func (e *emitter) action(node *cdsl.Expr, s scope) string {
	if node == nil {
		return ""
	}
	ex := func(x *cdsl.Expr) string { return e.expr(x, s) }
	if node.Kind == cdsl.Ref && strings.HasPrefix(node.Name, "options.") {
		return "act[" + q(node.Name[8:]) + "]?.(event);"
	}
	if node.Kind == cdsl.Conditional {
		return "if (rt.truthy(" + ex(node.Condition) + ")) { " + e.action(node.Yes, s) + " } else { " + e.action(node.No, s) + " }"
	}
	if node.Kind == cdsl.Literal && node.Value.IsNullish() {
		return ""
	}
	if node.Kind != cdsl.Call {
		e.fail(node, "This action must be a callback or action constructor.")
	}
	a := node.Args
	// A package's action: what its custom/<Module>.tsx's actions do.
	if pkg, hook := cdsl.FindAction(node.Name); hook != nil {
		done, failed := "undefined", "undefined"
		if a.Has("onDone") {
			done = e.callback(a.Get("onDone"), s)
		}
		if a.Has("onError") {
			failed = e.callback(a.Get("onError"), s)
		}
		return "rt.runPackageAction(" + q(pkg.Package) + ", " + e.hookSource(node, pkg, "actions") + "?.[" + q(node.Name[len(pkg.Module)+1:]) + "], " +
			e.hookParams(node, s) + ", " + done + ", " + failed + ");"
	}
	switch node.Name {
	case "Actions":
		actions := a.Get("actions")
		if actions == nil || actions.Kind != cdsl.List {
			e.fail(node, "Actions requires a literal list.")
		}
		steps := make([]string, len(actions.Items))
		for i, step := range actions.Items {
			steps[i] = e.action(step, s)
		}
		return strings.Join(steps, " ")
	case "SetState":
		name := cdsl.LiteralValue(a.Get("state")).String()
		return "{ const next = " + ex(a.Get("value")) + "; setSt((p) => ({ ...p, " + q(name) + ": next })); }"
	case "Append", "RemoveAt", "Update":
		// A new list or record each time, so what reads it sees it change.
		name := q(cdsl.LiteralValue(a.Get("state")).String())
		change := ""
		switch {
		case node.Name == "Append":
			change = "rt.append(p[" + name + "], next)"
		case node.Name == "RemoveAt":
			change = "rt.removeAt(p[" + name + "], at)"
		default:
			// at: the item's index, or the record's field.
			change = "rt.update(p[" + name + "], at, next)"
		}
		at := "undefined"
		if a.Has("field") {
			at = ex(a.Get("field"))
		} else if a.Has("index") {
			at = ex(a.Get("index"))
		}
		next := "undefined"
		if a.Has("value") {
			next = ex(a.Get("value"))
		}
		return "{ const at = " + at + "; const next = " + next + "; setSt((p) => ({ ...p, " + name + ": " + change + " })); }"
	case "Toggle":
		name := cdsl.LiteralValue(a.Get("state")).String()
		return "setSt((p) => ({ ...p, " + q(name) + ": !rt.truthy(p[" + q(name) + "]) }));"
	case "RunAction":
		target := a.Get("action")
		if target == nil || target.Kind != cdsl.Ref || !strings.HasPrefix(target.Name, "options.") {
			e.fail(node, "RunAction requires an ActionOption reference.")
		}
		value := "event"
		if a.Has("value") {
			value = "{ ...event, value: " + ex(a.Get("value")) + " }"
		}
		return "act[" + q(target.Name[8:]) + "]?.(" + value + ");"
	case "ShowMessage":
		return "s.notice(rt.text(" + ex(a.Get("message")) + "));"
	case "SetLanguage":
		return "rt.setLanguage(rt.text(" + ex(a.Get("language")) + "));"
	case "Delay":
		// Later, while the page is still open.
		return "window.setTimeout(() => { " + e.action(a.Get("action"), s) + " }, Math.min(3600, Math.max(0, rt.num(" + ex(a.Get("seconds")) + "))) * 1000);"
	case "OpenUrl":
		return "rt.openUrl(rt.text(" + ex(a.Get("url")) + "));"
	case "CopyText":
		return "rt.copyText(rt.text(" + ex(a.Get("text")) + "), rt.text(" + ex(a.Get("message")) + "));"
	case "Share":
		return "rt.share(rt.text(" + ex(a.Get("title")) + "), rt.text(" + ex(a.Get("text")) + "), rt.text(" + ex(a.Get("url")) + "));"
	case "GoBack":
		return "rt.goBack();"
	case "PickDate", "PickTime":
		// The day or time chosen, kept in the state; dismissed, nothing.
		name := q(cdsl.LiteralValue(a.Get("state")).String())
		open := "rt.pickTime(rt.read(st, [" + name + "]))"
		if node.Name == "PickDate" {
			bound := func(key string) string {
				if a.Has(key) {
					return ex(a.Get(key))
				}
				return "undefined"
			}
			open = "rt.pickDate(rt.read(st, [" + name + "]), " + bound("first") + ", " + bound("last") + ")"
		}
		return open + ".then((picked) => { if (picked != null) setSt((p) => ({ ...p, " + name + ": picked })); });"
	case "Navigate":
		if search := a.Get("search"); search.IsCall("Search") {
			// Its search params, as ?name= in the address it opens.
			var entries []string
			for _, key := range search.Args.Keys() {
				entries = append(entries, q(key)+": "+ex(search.Args.Get(key)))
			}
			return "s.navigate(" + ex(a.Get("to")) + ", { " + strings.Join(entries, ", ") + " });"
		}
		return "s.navigate(" + ex(a.Get("to")) + ");"
	case "SubmitForm", "ResetForm":
		method := "submit"
		if node.Name == "ResetForm" {
			method = "reset"
		}
		return "s.form(rt.text(" + ex(a.Get("form")) + "))?." + method + "();"
	case "ScrollTo":
		return "rt.scrollTo(rt.text(" + ex(a.Get("id")) + "));"
	case "Refetch":
		// One of the page's imports, asked for again (rt.useStudio's refetch).
		return "s.refetch(rt.text(" + ex(a.Get("data")) + "));"
	case "LoadMore":
		// A paged import's next page (rt.useStudio's loadMore).
		return "s.loadMore(rt.text(" + ex(a.Get("data")) + "));"
	case "Request":
		// Sent through this site's server (requests.go): the page gives only
		// its values; where it goes, and how, are the server's.
		if _, problem := requestAddress(node); problem != "" {
			e.fail(node, problem)
		}
		values := "params: { " + strings.Join(e.paramEntries(a.Get("params"), s), ", ") + " }"
		if body := a.Get("body"); body != nil {
			if body.Kind == cdsl.List {
				values += ", body: { " + strings.Join(e.paramEntries(body, s), ", ") + " }"
			} else {
				values += ", body: " + ex(body)
			}
		}
		success, failure := "undefined", "undefined"
		if a.Has("onSuccess") {
			success = e.callback(a.Get("onSuccess"), s)
		}
		if a.Has("onError") {
			failure = e.callback(a.Get("onError"), s)
		}
		return "s.request(" + q(requestID(e.def.documentID, e.def.analysis.Root, node)) + ", { " + values + " }, " + success + ", " + failure + ", event);"
	}
	if c := registry.Constructors[node.Name]; c != nil && c.Group == "Actions" {
		if !runtimeActions[node.Name] {
			e.warn(node, node.Name+" isn't available on the web yet.")
		}
		var entries []string
		for _, key := range a.Keys() {
			entries = append(entries, q(key)+": "+ex(a.Get(key)))
		}
		return "s.run(" + q(node.Name) + ", { " + strings.Join(entries, ", ") + " }, event, b);"
	}
	e.fail(node, node.Name+" is not supported as a web action yet.")
	return ""
}

// The platform actions the web runtime (storefront.ts's run) carries out.
var runtimeActions = map[string]bool{
	"OpenProduct": true, "AddToCart": true, "AddConfiguredProduct": true, "PlaceOrder": true, "SubmitExampleOrder": true,
	"SetCheckout": true, "SetTip": true, "PayOrder": true, "CancelOrder": true, "SubmitReview": true,
	"SavePreviewAddress": true, "SaveAddress": true, "ResetPassword": true, "SignIn": true, "SignUp": true, "SignOut": true, "SignOutPreviewCustomer": true,
	"ResetPreviewPassword": true, "SearchPlaces": true, "ChoosePlace": true, "UseMyLocation": true, "ChooseCity": true,
	"SearchStores": true, "ChooseStore": true, "ToggleOption": true, "ChangeCartLine": true, "RemoveCartLine": true,
	"OpenOrder": true, "RemoveAddress": true, "ConfirmDeliveryPoint": true, "ToggleDarkMode": true,
}

// paramEntries is a list of Param(name:, value:) as an object's entries.
func (e *emitter) paramEntries(list *cdsl.Expr, s scope) []string {
	var entries []string
	if list == nil || list.Kind != cdsl.List {
		return entries
	}
	for _, item := range list.Items {
		if !item.IsCall("Param") {
			continue
		}
		if name, ok := literalText(item.Args.Get("name")); ok {
			entries = append(entries, q(name)+": "+e.expr(item.Args.Get("value"), s))
		}
	}
	return entries
}

// hookSource is a package's triggers or actions: what its custom/<Module>.tsx
// exports as triggers and actions (undefined, and a warning, without one).
func (e *emitter) hookSource(node *cdsl.Expr, pkg *cdsl.PackageHooks, what string) string {
	if _, given := e.in.Custom[pkg.Module]; !given {
		e.warn(node, "The package "+pkg.Package+" has no custom/"+pkg.Module+".tsx: its "+what+" do nothing on the website.")
		return "undefined"
	}
	local := pkg.Module + "_" + what
	e.use("../custom/"+pkg.Module, what+" as "+local)
	return local
}

// hookParams are what a trigger or an action is given, as an object (its
// onDone and onError aside).
func (e *emitter) hookParams(node *cdsl.Expr, s scope) string {
	if node == nil || node.Kind != cdsl.Call {
		return "{}"
	}
	var entries []string
	for _, key := range node.Args.Keys() {
		if node.Name != "" && (key == "onDone" || key == "onError") {
			if _, hook := cdsl.FindAction(node.Name); hook != nil {
				continue
			}
		}
		entries = append(entries, q(key)+": "+e.expr(node.Args.Get(key), s))
	}
	if len(entries) == 0 {
		return "{}"
	}
	return "{ " + strings.Join(entries, ", ") + " }"
}

func (e *emitter) callback(node *cdsl.Expr, s scope) string {
	return "(event: rt.Event) => { " + e.action(node, s) + " }"
}

// -------------------------------------------------------------------- widgets

// The generated TSX is laid out as a person would write it: an element on
// one line while it is short, else a prop per line; children an item per
// line; everything nested indented by two spaces. Code is built inside out,
// so each piece is written as if at the margin and indented where placed.

// indent moves every line after the first in by one level.
func indent(code string) string {
	return strings.ReplaceAll(code, "\n", "\n  ")
}

// multiline reports whether code spans several lines.
func multiline(code string) bool { return strings.Contains(code, "\n") }

// element writes a JSX element: on one line when it is short and simple,
// otherwise a prop per line under the tag.
func element(tag, key string, props []string) string {
	if key != "" {
		props = append([]string{"key={" + key + "}"}, props...)
	}
	if len(props) == 0 {
		return "<" + tag + " />"
	}
	line := "<" + tag + " " + strings.Join(props, " ") + " />"
	if !multiline(line) && len(line) <= 100 {
		return line
	}
	var b strings.Builder
	b.WriteString("<" + tag)
	for _, p := range props {
		b.WriteString("\n  " + indent(p))
	}
	b.WriteString("\n/>")
	return b.String()
}

// pathList is a read path as a JS array: ["store", "name"].
func pathList(path []string) string {
	items := make([]string, len(path))
	for i, key := range path {
		items[i] = q(key)
	}
	return "[" + strings.Join(items, ", ") + "]"
}

// plainString is a JS string literal JSX can take as it is, in quotes: no
// escapes, and no & (JSX reads entities in quoted attributes).
var plainString = regexp.MustCompile(`^"[^"\\{}<>&]*"$`)

// prop is a JSX attribute; an element spanning lines gets lines of its own.
func prop(name, code string) string {
	if plainString.MatchString(code) {
		return name + "=" + code
	}
	if strings.HasPrefix(code, "<") && multiline(code) {
		return name + "={\n  " + indent(code) + "\n}"
	}
	return name + "={" + code + "}"
}

// block is an element in parentheses on lines of its own when it spans lines.
func block(code string) string {
	if multiline(code) {
		return "(\n  " + indent(code) + "\n)"
	}
	return code
}

// conditional is `condition ? then : otherwise` between elements.
func conditional(condition, then, otherwise string) string {
	return "rt.truthy(" + condition + ") ? " + block(then) + " : " + block(otherwise)
}

// list is a JS array of elements, an item per line.
func list(items []string) string {
	if len(items) == 0 {
		return "[]"
	}
	var b strings.Builder
	b.WriteString("[")
	for _, item := range items {
		b.WriteString("\n  " + indent(item) + ",")
	}
	b.WriteString("\n]")
	return b.String()
}

// children compiles a literal list of widgets into a JS array expression,
// with If, ForEach and Fragment expanded in place.
func (e *emitter) children(node *cdsl.Expr, s scope) string {
	if node == nil {
		return "[]"
	}
	if node.Kind != cdsl.List {
		e.fail(node, "Widget children must be a literal list.")
	}
	return list(e.childItems(node, s, "c"))
}

// childItems is a children list's elements, each keyed by its place
// (prefix and index): a Fragment's are its parent's, keyed apart.
func (e *emitter) childItems(node *cdsl.Expr, s scope, prefix string) []string {
	items := make([]string, 0, len(node.Items))
	for i, item := range node.Items {
		key := q(prefix + strconv.Itoa(i))
		if item.IsCall("Fragment") {
			if inner := item.Arg("children"); inner != nil && inner.Kind == cdsl.List {
				items = append(items, e.childItems(inner, s, prefix+strconv.Itoa(i)+"_")...)
				continue
			}
		}
		// A component that builds a Fragment: its widgets are the list's own.
		if custom := e.components[item.Name]; item.Kind == cdsl.Call && custom != nil && custom != e.def && spreads(custom.analysis) {
			e.spreading = item
			items = append(items, e.widget(item, s, key))
			e.spreading = nil
			continue
		}
		if item.IsCall("ForEach") {
			items = append(items, "..."+e.forEach(item, s, key))
			continue
		}
		if item.IsCall("If") {
			then := e.widget(item.Arg("then"), s, key)
			otherwise := "null"
			if item.Arg("else") != nil {
				otherwise = e.widget(item.Arg("else"), s, key)
			}
			items = append(items, conditional(e.expr(item.Arg("condition"), s), then, otherwise))
			continue
		}
		items = append(items, e.widget(item, s, key))
	}
	return items
}

// forEach is a ForEach as an array of keyed elements.
func (e *emitter) forEach(item *cdsl.Expr, s scope, prefix string) string {
	value := "item" + strconv.Itoa(e.serial)
	index := "index" + strconv.Itoa(e.serial)
	e.serial++
	inner := s.with(cdsl.LiteralValue(item.Arg("as")).String(), value)
	if item.Arg("indexAs") != nil {
		inner = inner.with(cdsl.LiteralValue(item.Arg("indexAs")).String(), index)
	}
	limit := "50"
	if item.Arg("limit") != nil {
		limit = e.expr(item.Arg("limit"), s)
	}
	empty := "null"
	if item.Arg("empty") != nil {
		empty = e.widget(item.Arg("empty"), s, prefix+" + \":empty\"")
	}
	child := e.widget(item.Arg("child"), inner, "rt.key("+prefix+", "+value+", "+index+")")
	return "rt.each(" + e.expr(item.Arg("items"), s) + ", " + limit + ", (" + value + ": any, " + index + ": number) => " + block(child) + ", " + block(empty) + ")"
}

// widget is one widget as a JSX element (or a JS expression for one).
// unmarked are widgets a mark mustn't wrap: their parent reads them as its
// direct children (a Tabs its Tab, a Row its Expanded), or they aren't an
// element of their own (If, Use and Empty are what they stand for).
var unmarked = map[string]bool{
	"Tab": true, "Layer": true, "Positioned": true, "Expanded": true, "Flexible": true, "SelectOption": true,
	"Spacer": true, "If": true, "Use": true, "Empty": true,
}

// widget is a widget's element; with Marks, wrapped in one saying where it's
// written (Input.Marks), the key moved onto the wrapper.
func (e *emitter) widget(node *cdsl.Expr, s scope, key string) string {
	if node != nil && node.Kind == cdsl.Call && e.viewportBound(node) {
		// Drawn for each screen size until the page has loaded, the right
		// one shown by CSS: the server can't know the screen's width.
		inner := e.markedWidget(node, s, "")
		if inner == "null" {
			return inner
		}
		return element("rt.ByViewport", key, []string{"b={b}", "render={(b) => (" + inner + ")}"})
	}
	return e.markedWidget(node, s, key)
}

// viewportBound is whether a widget's own arguments read the screen's size
// (isMobile(), isTablet(), isDesktop(), Responsive(...), viewport.width…),
// through its lets too: the widgets inside it answer for themselves.
func (e *emitter) viewportBound(node *cdsl.Expr) bool {
	seen := map[string]bool{}
	var reads func(x *cdsl.Expr, top bool) bool
	reads = func(x *cdsl.Expr, top bool) bool {
		if x == nil {
			return false
		}
		switch x.Kind {
		case cdsl.Call:
			switch x.Name {
			case "isMobile", "isTablet", "isDesktop", "Responsive":
				return true
			}
			if !top && e.drawsOrActs(x.Name) {
				return false
			}
		case cdsl.Ref:
			head, _, _ := strings.Cut(x.Name, ".")
			if head == "viewport" {
				return true
			}
			if e.def.analysis != nil && !seen[head] {
				if let := e.def.analysis.Lets.Get(head); let != nil {
					seen[head] = true
					if reads(let, false) {
						return true
					}
				}
			}
		}
		for _, child := range cdsl.Children(x) {
			if reads(child, false) {
				return true
			}
		}
		return false
	}
	return reads(node, true)
}

// drawsOrActs is whether a call is a widget (drawn, and checked on its own)
// or an action (run later, at the screen's real size): not a value of the
// widget it's in.
func (e *emitter) drawsOrActs(name string) bool {
	if e.components[name] != nil {
		return true
	}
	entry := registry.Constructors[name]
	if entry == nil {
		return false
	}
	switch entry.Group {
	case "Layout", "Content", "Behavior", "Forms", "Composition", "Library", "Actions":
		return true
	}
	return false
}

// markedWidget is a widget, wrapped in its mark for duet dev's editor.
func (e *emitter) markedWidget(node *cdsl.Expr, s scope, key string) string {
	if !e.in.Marks || node == nil || node.Kind != cdsl.Call || unmarked[node.Name] {
		return e.widgetElement(node, s, key)
	}
	inner := e.widgetElement(node, s, "")
	if inner == "null" {
		return inner
	}
	at := e.def.documentID + ":" + js.NumberString(float64(node.From)) + ":" + js.NumberString(float64(node.To))
	return element("span", key, []string{"data-duet=" + q(at), `style={{ display: "contents" }}`, prop("children", inner)})
}

func (e *emitter) widgetElement(node *cdsl.Expr, s scope, key string) string {
	if node == nil {
		return "null"
	}
	// hover:, pressed:, focused: the Box drawn again as its state changes.
	if cdsl.HasStateStyles(node) {
		inner := e.widgetElement(cdsl.WithStateStyles(node), s.with(cdsl.StatesName, "states"), "")
		return element("W.States", key, []string{"render={(states: Record<string, boolean>) => (" + inner + ")}"})
	}
	e.tick(node)
	if node.Kind == cdsl.Literal && node.Value.IsNullish() {
		return "null"
	}
	if node.Kind != cdsl.Call {
		e.fail(node, "Expected a widget constructor.")
	}
	a := node.Args
	switch node.Name {
	case "Empty":
		return "null"
	case "If":
		then := e.widget(a.Get("then"), s, key)
		otherwise := e.widget(a.Get("else"), s, key)
		return "(" + conditional(e.expr(a.Get("condition"), s), then, otherwise) + ")"
	case "ForEach":
		// On its own, a full-width vertical stack, as the preview lays it out.
		return element("W.Flex", key, []string{`direction="vertical"`, `crossAxisAlignment="stretch"`,
			"children={[..." + e.forEach(node, s, q("e")) + "]}"})
	case "Fragment":
		// In a children list its children are the list's (childItems); on
		// its own, a full-width vertical stack, as a ForEach is.
		return element("W.Flex", key, []string{`direction="vertical"`, `crossAxisAlignment="stretch"`,
			"children={" + e.children(a.Get("children"), s) + "}"})
	case "Outlet":
		// What the component was given (child:), where it goes.
		return "(props.child ?? null)"
	case "On":
		// A package's trigger: what its custom/<Module>.tsx's triggers start, while it's drawn.
		trigger := a.Get("trigger")
		name := cdsl.TriggerName(trigger)
		pkg, hook := cdsl.FindTrigger(name)
		if hook == nil {
			e.fail(node, name+" isn't one of the project's packages' triggers.")
		}
		props := []string{
			"pkg={" + q(pkg.Package) + "}",
			"source={" + e.hookSource(node, pkg, "triggers") + "?.[" + q(name[len(pkg.Module)+1:]) + "]}",
			"params={" + e.hookParams(trigger, s) + "}",
			"run={" + e.callback(a.Get("do"), s) + "}",
		}
		if a.Has("child") {
			props = append(props, prop("child", e.widget(a.Get("child"), s, "")))
		}
		return element("W.On", key, props)
	case "Custom":
		// The project's own widget: src/custom/<Name>.tsx's default export.
		name := cdsl.LiteralValue(a.Get("name")).String()
		if _, given := e.in.Custom[name]; !given {
			e.warn(node, "Custom "+name+" has no custom/"+name+".tsx: the website shows a placeholder.")
			return element("W.Unavailable", key, []string{"name={" + q(name) + "}"})
		}
		local := "Custom_" + name
		e.use("../custom/"+name, "default as "+local)
		var props []string
		if a.Has("values") {
			props = append(props, "values={"+e.expr(a.Get("values"), s)+"}")
		}
		if a.Has("onEvent") {
			props = append(props, "onEvent={"+e.callback(a.Get("onEvent"), s)+"}")
		}
		return element(local, key, props)
	case "Use":
		name := cdsl.LiteralValue(a.Get("part")).String()
		part := e.def.analysis.Parts.Get(name)
		if part == nil || e.parts[name] {
			e.fail(node, "Missing or cyclic part: "+name)
		}
		e.parts[name] = true
		code := e.widget(part, s, key)
		delete(e.parts, name)
		return code
	case "Embed":
		e.fail(node, node.Name+" can't be built for the web: it is Flutter-only.")
	case "GoogleMap":
		return e.googleMap(node, s, key)
	}
	if custom := e.components[node.Name]; custom != nil && custom != e.def {
		return e.component(node, custom, s, key)
	}
	entry := registry.Constructors[node.Name]
	if entry == nil || entry.Group == "Actions" || entry.Group == "Values" || entry.Group == "Options" || entry.Group == "Structure" {
		e.fail(node, node.Name+" is not a widget the web can build.")
	}
	if len(node.Positional) > 0 {
		e.fail(node, node.Name+" requires named arguments.")
	}
	tag := "W." + node.Name
	props := []string{}
	if !nativeWidgets[node.Name] {
		// A storefront control the web runtime doesn't draw yet: a quiet
		// placeholder, said at compile time.
		e.warn(node, node.Name+" isn't drawn on the web yet.")
		tag = "W.Unavailable"
		props = append(props, "name="+"{"+q(node.Name)+"}")
	}
	for _, name := range a.Keys() {
		value := a.Get(name)
		if node.Name == "Icon" {
			// The website's own icon (web), else the one for every platform;
			// the app's (mobile) isn't the website's.
			switch {
			case name == "mobile" || name == "web" && a.Has("name"):
				continue
			case name == "name" && a.Has("web"):
				value = a.Get("web")
			case name == "web":
				name = "name"
			}
		}
		t, ok := entry.Param(name)
		if !ok {
			e.fail(value, node.Name+"."+name+" is not a parameter of "+node.Name+".")
		}
		var code string
		switch {
		case strings.Contains(t, "List<Widget>") || strings.Contains(t, "List<Layer>") || strings.Contains(t, "List<Tab>"):
			code = e.children(value, s)
		case strings.Contains(t, "Widget"):
			code = e.widget(value, s, "")
		case t == "Action" && node.Name == "Form" && (name == "onSubmit" || name == "onReset"):
			// A form's own handlers read it as form (form.values, …): the
			// form that was sent, as the Form widget hands it over.
			code = e.callback(value, s.with("form", "event.form"))
		case t == "Action":
			code = e.callback(value, s)
		default:
			code = e.expr(value, s)
		}
		if name == "key" {
			// React keeps key for itself: Shortcut's is keys.
			name = "keys"
		}
		props = append(props, prop(name, code))
	}
	if formFields[node.Name] {
		// A field bound to the component's state: it shows the state, and
		// typing sets it.
		if state := cdsl.LiteralValue(a.Get("state")); state.Kind() == js.String && state.Str() != "" {
			props = append(props, "stateValue={st["+q(state.Str())+"]}",
				"setStateValue={(next: unknown) => setSt((p) => ({ ...p, "+q(state.Str())+": next }))}")
		}
	}
	return element(tag, key, props)
}

var formFields = map[string]bool{"TextField": true, "SearchField": true, "Checkbox": true, "SelectField": true, "Switch": true, "Slider": true, "RadioGroup": true, "FileInput": true}

// The widgets widgets.tsx draws.
var nativeWidgets = map[string]bool{
	"Scaffold": true, "ScrollView": true, "Column": true, "Row": true, "Flex": true, "Flexible": true, "Expanded": true,
	"Wrap": true, "Animate": true, "SizedBox": true, "Stack": true, "Positioned": true, "Grid": true, "Box": true,
	"Layers": true, "Layer": true, "Spacer": true, "Divider": true, "Text": true, "Image": true, "Icon": true,
	"Badge": true, "Button": true, "SubmitButton": true, "ResetButton": true, "TriggerButton": true, "Form": true,
	"TextField": true, "SearchField": true, "Checkbox": true, "SelectField": true, "SelectOption": true,
	"Drawer": true, "Carousel": true, "Tabs": true, "Tab": true,
	"Lottie": true, "GoogleMap": true, "Every": true, "Shortcut": true, "Redirect": true,
	"Switch": true, "Slider": true, "RadioGroup": true, "FileInput": true,
	"Video": true, "Audio": true, "Svg": true, "Markdown": true, "Chart": true,
	"Dialog": true, "Menu": true, "MenuItem": true, "Accordion": true, "Table": true,
	"Progress": true, "Spinner": true, "Skeleton": true, "Avatar": true, "Link": true, "Tooltip": true,
	"FittedBox": true, "Dismissible": true, "Switcher": true, "PageView": true, "CollapsingBar": true,
}

// component places one of the project's own components.
func (e *emitter) component(node *cdsl.Expr, custom *definition, s scope, key string) string {
	e.addDependency(custom)
	actions := map[string]bool{}
	allowed := map[string]bool{"variant": true, "child": cdsl.DrawsOutlet(custom.analysis.Root)}
	for _, option := range allOptions(custom.analysis) {
		name := cdsl.LiteralValue(option.Arg("name")).String()
		allowed[name] = true
		if option.Name == "ActionOption" {
			actions[name] = true
		}
	}
	var values, handlers []string
	props := []string{}
	for _, name := range node.Args.Keys() {
		value := node.Args.Get(name)
		switch {
		case !allowed[name]:
			e.fail(value, node.Name+"."+name+" is not one of its options.")
		case name == "variant":
			props = append(props, "variant={rt.text("+e.expr(value, s)+")}")
		case name == "child":
			// What it's given, drawn where its Outlet is.
			props = append(props, prop("child", e.widget(value, s, "")))
		case actions[name]:
			handlers = append(handlers, q(name)+": "+e.callback(value, s))
		default:
			values = append(values, q(name)+": "+e.expr(value, s))
		}
	}
	if len(values) > 0 {
		props = append(props, "options={{ "+strings.Join(values, ", ")+" }}")
	}
	if len(handlers) > 0 {
		props = append(props, "actions={{ "+strings.Join(handlers, ", ")+" }}")
	}
	if e.spreading == node {
		props = append(props, "spread")
	}
	return element(custom.name, key, props)
}

func (e *emitter) addDependency(d *definition) {
	for _, existing := range e.deps {
		if existing == d {
			return
		}
	}
	e.deps = append(e.deps, d)
}

func allOptions(a *cdsl.Analysis) []*cdsl.Expr {
	out := append([]*cdsl.Expr{}, a.Options...)
	for _, v := range a.Variants {
		out = append(out, cdsl.CallItems(v.Arg("options"))...)
	}
	return out
}

func (e *emitter) defaults(options []*cdsl.Expr, s scope) []string {
	var out []string
	for _, option := range options {
		if option.Name == "ActionOption" {
			continue
		}
		out = append(out, q(cdsl.LiteralValue(option.Arg("name")).String())+": "+e.expr(option.Arg("default"), s))
	}
	return out
}

// tryEmit is emit, reporting an unsupported construct instead of panicking.
func (e *emitter) tryEmit() (source string, failure *unsupported) {
	defer func() {
		if r := recover(); r != nil {
			u, ok := r.(*unsupported)
			if !ok {
				panic(r)
			}
			failure = u
		}
	}()
	return e.emit(), nil
}

// emit writes the document's React component, with its imports.
func (e *emitter) emit() string {
	analysis := e.def.analysis
	root := scope{options: "o", aliases: map[string]string{}}
	type body struct{ id, code string }
	var bodies []body
	for _, variant := range analysis.Variants {
		local := cdsl.CallItems(variant.Arg("options"))
		s := root
		prelude := ""
		if len(local) > 0 {
			s = scope{options: "vo", aliases: root.aliases}
			prelude = "const vo: Record<string, unknown> = { ...o, " + strings.Join(e.defaults(local, root), ", ") + ", ...props.options };\n"
		}
		if spreads(analysis) && strings.HasPrefix(e.def.documentID, "component:") {
			// Its Fragment's widgets: the parent list's own when it's drawn in
			// one (spread), else a full-width vertical stack.
			items := e.children(variant.Arg("build").Arg("children"), s)
			stack := element("W.Flex", "", []string{`direction="vertical"`, `crossAxisAlignment="stretch"`, "children={items}"})
			bodies = append(bodies, body{cdsl.LiteralValue(variant.Arg("id")).String(), prelude + "const items = " + items + ";\nreturn props.spread ? <>{items}</> : " + stack + ";"})
			continue
		}
		code := e.widget(variant.Arg("build"), s, "")
		bodies = append(bodies, body{cdsl.LiteralValue(variant.Arg("id")).String(), prelude + "return " + block(code) + ";"})
	}
	var render string
	switch len(bodies) {
	case 0:
		render = "return null;"
	case 1:
		render = bodies[0].code
	default:
		fallback := q(bodies[0].id)
		if dv := analysis.Root.Arg("defaultVariant"); dv != nil {
			fallback = "rt.text(" + e.expr(dv, root) + ")"
		}
		var cases []string
		for _, b := range bodies {
			cases = append(cases, "case "+q(b.id)+": {\n  "+indent(b.code)+"\n}")
		}
		render = "switch (props.variant || " + fallback + ") {\n  " + indent(strings.Join(cases, "\n")) + "\n  default:\n    return null;\n}"
	}
	var states []string
	for _, name := range analysis.States.Keys() {
		states = append(states, q(name)+": "+e.expr(analysis.States.Get(name), root))
	}
	// Only what the component reads: one without state has no useState, one
	// that reads no options no options, one that reads no data no bindings
	// (nor the hook they come from).
	options := "{ " + strings.Join(append(e.defaults(analysis.Options, root), "...props.options"), ", ") + " }"
	initial := "{ " + strings.Join(states, ", ") + " }"
	code := withoutStrings(render)
	needOptions := usesName(code, "o")
	needState := usesName(code, "st") || usesName(code, "setSt")
	read := code
	if needOptions {
		read += withoutStrings(options)
	}
	if needState {
		read += withoutStrings(initial)
	}
	needBindings := usesName(read, "b")
	// What a component fetches itself, where it's drawn (componentdata.go).
	var own []pagedata.Import
	if strings.HasPrefix(e.def.documentID, "component:") {
		own = ownData(analysis.Root)
	}
	if len(own) > 0 {
		needBindings = true
		for _, imp := range own {
			for _, param := range imp.Params {
				needOptions = needOptions || param.From == "option"
			}
		}
	}
	needStudio := needBindings || usesMember(read, "s")
	fn := ""
	line := func(code string) { fn += "  " + code + "\n" }
	if needStudio {
		line("const s = rt.useStudio();")
	}
	if needBindings && len(own) == 0 {
		line("const b = s.bindings;")
	}
	if needOptions {
		line("const o: Record<string, unknown> = " + options + ";")
	}
	if len(own) > 0 {
		for _, l := range e.ownDataLines(own) {
			line(l)
		}
	}
	// What calls t() or language() is drawn again when the language changes.
	if usesName(code, "lang") {
		// The server's language while it hydrates, then the visitor's.
		line("const lang = rt.useLanguage();")
	}
	if usesName(code, "act") {
		line("const act = props.actions ?? {};")
	}
	if needState {
		if saved := analysis.Saved; len(saved) > 0 {
			// saved: true, kept in the browser between visits.
			names := make([]string, len(saved))
			for i, name := range saved {
				names[i] = q(name)
			}
			line("const [st, setSt] = rt.useSavedState(" + q(e.def.documentID) + ", [" + strings.Join(names, ", ") + "], () => (" + initial + "));")
		} else {
			line("const [st, setSt] = useState<Record<string, unknown>>(() => (" + initial + "));")
		}
	}
	fn += "  " + indent(render) + "\n"
	all := withoutStrings(fn)

	var head strings.Builder
	head.WriteString("// Generated by Duet Studio. Edit the Duet source instead.\n")
	head.WriteString("/* eslint-disable */\n")
	if needState {
		head.WriteString("import { useState } from \"react\";\n")
	}
	if len(own) > 0 {
		var hooks []string
		paged, plain := false, false
		for _, imp := range own {
			paged = paged || imp.Pages != nil
			plain = plain || imp.Pages == nil
		}
		if paged {
			hooks = append(hooks, "useInfiniteQuery")
		}
		if plain {
			hooks = append(hooks, "useQuery")
		}
		head.WriteString("import { " + strings.Join(hooks, ", ") + " } from \"@tanstack/react-query\";\n")
		head.WriteString("import { fetchImport } from \"" + strings.Repeat("../", strings.Count(e.def.file, "/")-1) + "data\";\n")
	}
	if usesMember(all, "rt") {
		head.WriteString("import * as rt from \"../studio/runtime\";\n")
	} else {
		// Its props are the runtime's type, and nothing else of it.
		head.WriteString("import type * as rt from \"../studio/runtime\";\n")
	}
	if usesMember(all, "W") {
		head.WriteString("import * as W from \"../studio/widgets\";\n")
	}
	modules := make([]string, 0, len(e.imports))
	for module := range e.imports {
		modules = append(modules, module)
	}
	sort.Strings(modules)
	for _, module := range modules {
		names := make([]string, 0, len(e.imports[module]))
		for name := range e.imports[module] {
			names = append(names, name)
		}
		sort.Strings(names)
		head.WriteString("import { " + strings.Join(names, ", ") + " } from " + q(module) + ";\n")
	}
	for _, dep := range e.deps {
		head.WriteString("import { " + dep.name + " } from " + q(relative(e.def.file, dep.file)) + ";\n")
	}
	head.WriteString("\n")
	component := "export function " + e.def.name + "(props: rt.ComponentProps) {\n" + fn + "}\n"
	return head.String() + component
}

// jsString is a string literal as the emitter writes one (q).
var jsString = regexp.MustCompile(`"(?:[^"\\\n]|\\.)*"`)

// withoutStrings is generated code with its string literals emptied, so a
// name inside one ("b", "options") isn't taken for a use of it.
func withoutStrings(code string) string { return jsString.ReplaceAllString(code, `""`) }

// usesName is whether code reads a variable: the name on its own, not a
// member (x.name) or part of a longer name.
func usesName(code, name string) bool {
	for from := 0; ; {
		i := strings.Index(code[from:], name)
		if i < 0 {
			return false
		}
		i += from
		end := i + len(name)
		before := i > 0 && (identByte(code[i-1]) || code[i-1] == '.')
		after := end < len(code) && identByte(code[end])
		if !before && !after {
			return true
		}
		from = i + 1
	}
}

// usesMember is whether code reads a member of a variable: name.x.
func usesMember(code, name string) bool {
	for from := 0; ; {
		i := strings.Index(code[from:], name+".")
		if i < 0 {
			return false
		}
		i += from
		if i == 0 || (!identByte(code[i-1]) && code[i-1] != '.') {
			return true
		}
		from = i + 1
	}
}

func identByte(c byte) bool {
	return c == '_' || c == '$' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

// relative is the import path of `to` from `from` (both src/…/x.tsx).
func relative(from, to string) string {
	fromDir := from[:strings.LastIndex(from, "/")]
	toDir := to[:strings.LastIndex(to, "/")]
	name := strings.TrimSuffix(to[strings.LastIndex(to, "/")+1:], ".tsx")
	if fromDir == toDir {
		return "./" + name
	}
	return "../" + toDir[strings.LastIndex(toDir, "/")+1:] + "/" + name
}

// tryRoute is pageRoute, reporting a problem with the page's data or SEO
// instead of panicking.
func (e *emitter) tryRoute(page dart.Page, padded bool) (source string, failure *unsupported) {
	defer func() {
		if r := recover(); r != nil {
			u, ok := r.(*unsupported)
			if !ok {
				panic(r)
			}
			failure = u
		}
	}()
	return e.pageRoute(page, padded), nil
}

// googleMap places the Library's GoogleMap: its markers as plain objects, its
// onMarkerTap a callback, and the project's display key (Config → Maps).
func (e *emitter) googleMap(node *cdsl.Expr, s scope, key string) string {
	a := node.Args
	props := []string{}
	for _, name := range []string{"latitude", "longitude", "zoom", "mapType", "height", "interactive"} {
		if a.Has(name) {
			props = append(props, prop(name, e.expr(a.Get(name), s)))
		}
	}
	if list := a.Get("markers"); list != nil {
		if list.Kind != cdsl.List {
			e.fail(list, "GoogleMap's markers are a list of MapMarker(...) items.")
		}
		var markers []string
		for _, marker := range list.Items {
			if marker.Kind != cdsl.Call || marker.Name != "MapMarker" {
				e.fail(marker, "GoogleMap's markers are MapMarker(...) items.")
			}
			var fields []string
			for _, name := range []string{"latitude", "longitude", "id", "title"} {
				if marker.Args.Has(name) {
					fields = append(fields, name+": "+e.expr(marker.Arg(name), s))
				}
			}
			markers = append(markers, "{ "+strings.Join(fields, ", ")+" }")
		}
		props = append(props, "markers={["+strings.Join(markers, ", ")+"]}")
	}
	if a.Has("onMarkerTap") {
		props = append(props, prop("onMarkerTap", e.callback(a.Get("onMarkerTap"), s)))
	}
	if k := e.in.Config.Field("googleMapsKey"); k != nil && k.String != "" {
		props = append(props, "apiKey={"+q(k.String)+"}")
	}
	return element("W.GoogleMap", key, props)
}
