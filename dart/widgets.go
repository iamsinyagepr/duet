package dart

import (
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/js"
)

// join is `[…].filter(Boolean).join(sep)` over already-evaluated parts.
func join(sep string, parts ...string) string {
	var kept []string
	for _, p := range parts {
		if p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, sep)
}

func when(condition bool, code func() string) string {
	if condition {
		return code()
	}
	return ""
}

func (e *emitter) widgetCall(node *cdsl.Expr, s scope) string {
	// hover:, pressed:, focused: the Box built again as its state changes.
	if cdsl.HasStateStyles(node) {
		aliases := make(map[string]string, len(s.aliases)+1)
		for k, v := range s.aliases {
			aliases[k] = v
		}
		aliases[cdsl.StatesName] = "states"
		return "StudioStates(builder: (context, states) => " + e.widgetCall(cdsl.WithStateStyles(node), scope{options: s.options, aliases: aliases}) + ")"
	}
	a := node.Args
	has := a.Has
	ex := func(name string) string { return e.expr(a.Get(name), s) }
	child := func() string { return e.widget(a.Get("child"), s) }
	number := func(name string) string { return "studioNumber(" + ex(name) + ")" }
	fields := func(names string, numeric bool) string {
		var out []string
		for _, name := range strings.Split(names, " ") {
			if !has(name) {
				continue
			}
			if numeric {
				out = append(out, name+": "+number(name))
			} else {
				out = append(out, name+": "+ex(name))
			}
		}
		return strings.Join(out, ", ")
	}
	pad := func(code string) string {
		if has("padding") {
			return "Padding(padding: studioInsets(" + ex("padding") + "), child: " + code + ")"
		}
		return code
	}

	if custom := e.components[node.Name]; custom != nil && custom != e.definition {
		e.addDependency(custom)
		options := allOptions(custom.analysis)
		actions := map[string]bool{}
		allowed := []string{"variant", "child"}
		for _, option := range options {
			if option.Name == "ActionOption" {
				actions[optionName(option)] = true
			}
			allowed = append(allowed, optionName(option))
		}
		e.args(node, strings.Join(allowed, " "))
		sh, ok := e.shapes[custom]
		if !ok {
			sh = fullShape()
		}
		var values, handlers []string
		for _, name := range a.Keys() {
			if name != "variant" && name != "child" && !actions[name] {
				values = append(values, q(name)+": "+ex(name))
			}
		}
		for _, name := range a.Keys() {
			if actions[name] {
				handlers = append(handlers, q(name)+": "+e.callback(a.Get(name), s))
			}
		}
		named := join(", ",
			when(sh.bindings, func() string { return "bindings: " + field("bindings") }),
			when(sh.variants && has("variant"), func() string { return "variant: " + ex("variant") }),
			when(sh.options && len(values) > 0, func() string { return "options: {" + strings.Join(values, ", ") + "}" }),
			when(sh.actions && len(handlers) > 0, func() string { return "actions: {" + strings.Join(handlers, ", ") + "}" }),
			when(sh.child && has("child"), func() string { return "child: " + e.widget(a.Get("child"), s) }),
		)
		if named != "" {
			return custom.className + "(" + named + ")"
		}
		return "const " + custom.className + "()"
	}

	switch node.Name {
	case "Empty":
		e.args(node, "")
		return "const SizedBox.shrink()"
	case "Custom":
		// The project's own widget: lib/custom/<name>.dart, given values and onEvent.
		e.args(node, "name values onEvent")
		name := cdsl.LiteralValue(a.Get("name")).String()
		if !customName.MatchString(name) {
			e.fail(node, "Custom's name is its files' name, capitalised: custom/Confetti.dart.")
		}
		seen := false
		for _, existing := range e.customs {
			seen = seen || existing == name
		}
		if !seen {
			e.customs = append(e.customs, name)
		}
		return name + "(" + join(", ",
			when(has("values"), func() string {
				return "values: Map<String, dynamic>.from((" + ex("values") + " as Map?) ?? const {})"
			}),
			when(has("onEvent"), func() string { return "onEvent: " + e.callback(a.Get("onEvent"), s) }),
		) + ")"
	case "Outlet":
		// What the component was given (child:), where it goes.
		e.args(node, "")
		return "(" + field("child") + " ?? const SizedBox.shrink())"

	case skeletonText:
		align := ""
		if al := a.Get("align"); al != nil && al.Kind == cdsl.Ref {
			if strings.HasPrefix(al.Name, "Align.") {
				align = "align: TextAlign." + strings.Split(al.Name, ".")[1]
			} else {
				align = "align: " + ex("align")
			}
		}
		return "StudioSkeletonText(" + join(", ",
			when(has("size"), func() string { return "size: " + number("size") }),
			"widthFactor: "+ex("factor"),
			"lines: "+ex("lines"),
			align,
		) + ")"

	case skeletonBlock:
		var named []string
		for _, name := range []string{"width", "height", "aspectRatio", "radius"} {
			if has(name) {
				named = append(named, name+": "+number(name))
			}
		}
		return "StudioSkeletonBlock(" + strings.Join(named, ", ") + ")"

	case "Text":
		e.args(node, "child spans size weight color maxLines align strike role level fontStyle letterSpacing wordSpacing lineHeight background decoration decorationColor decorationStyle decorationThickness fontFamily shadow overflow softWrap textDirection semanticsLabel")
		if role := a.Get("role"); role != nil && role.Kind != cdsl.Ref {
			e.fail(role, "Text role must be a literal TextRole token.")
		}
		// Align.start/center/end, or any TextAlign (left, right, justify…).
		alignFamily, align := "", ""
		if al := a.Get("align"); al != nil && al.Kind == cdsl.Ref {
			parts := strings.Split(al.Name, ".")
			alignFamily = parts[0]
			if len(parts) > 1 {
				align = parts[1]
			}
		}
		if has("align") && !((alignFamily == "Align" && (align == "start" || align == "end" || align == "center")) || alignFamily == "TextAlign") {
			e.fail(a.Get("align"), "Text alignment must be a literal TextAlign or Align token.")
		}
		var text string
		if c := a.Get("child"); c != nil && c.Kind == cdsl.Literal && c.Segments == nil && c.Value.Kind() == js.String {
			text = ex("child")
		} else {
			text = "studioText(" + ex("child") + ")"
		}
		style := join(", ",
			when(has("size"), func() string { return "fontSize: " + number("size") }),
			when(has("weight"), func() string { return "fontWeight: " + ex("weight") }),
			when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")" }),
			when(has("decoration") || has("strike"), func() string {
				if has("decoration") {
					return "decoration: " + ex("decoration")
				}
				return "decoration: studioTruthy(" + ex("strike") + ") ? TextDecoration.lineThrough : TextDecoration.none"
			}),
			when(has("fontStyle"), func() string { return "fontStyle: " + ex("fontStyle") }),
			when(has("letterSpacing"), func() string { return "letterSpacing: " + number("letterSpacing") }),
			when(has("wordSpacing"), func() string { return "wordSpacing: " + number("wordSpacing") }),
			when(has("lineHeight"), func() string { return "height: " + number("lineHeight") }),
			when(has("background"), func() string { return "backgroundColor: studioPaint(" + ex("background") + ")" }),
			when(has("decorationColor"), func() string { return "decorationColor: studioPaint(" + ex("decorationColor") + ")" }),
			when(has("decorationStyle"), func() string { return "decorationStyle: " + ex("decorationStyle") }),
			when(has("decorationThickness"), func() string { return "decorationThickness: " + number("decorationThickness") }),
			when(has("fontFamily"), func() string { return "fontFamily: studioText(" + ex("fontFamily") + ")" }),
			when(has("shadow"), func() string { return "shadows: studioTextShadows(" + ex("shadow") + ")" }),
		)
		// spans: runs of their own inline, after any child text.
		constructor, content := "Text(", text
		if has("spans") {
			constructor = "Text.rich("
			content = "TextSpan(" + when(has("child"), func() string { return "text: " + text + ", " }) + "children: studioSpans(" + ex("spans") + "))"
		}
		code := constructor + join(", ",
			content,
			when(has("maxLines"), func() string { return "maxLines: studioInt(" + ex("maxLines") + ")" }),
			when(align != "", func() string { return "textAlign: TextAlign." + align }),
			when(style != "", func() string { return "style: TextStyle(" + style + ")" }),
			when(has("overflow"), func() string { return "overflow: " + ex("overflow") }),
			when(has("softWrap"), func() string { return "softWrap: studioTruthy(" + ex("softWrap") + ")" }),
			when(has("textDirection"), func() string { return "textDirection: " + ex("textDirection") }),
			when(has("semanticsLabel"), func() string { return "semanticsLabel: studioText(" + ex("semanticsLabel") + ")" }),
		) + ")"
		if has("role") || has("level") {
			semantic := ""
			if has("level") {
				semantic = "headingLevel: studioInt(" + ex("level") + ")"
			} else if role := a.Get("role"); role != nil && role.Kind == cdsl.Ref && role.Name == "TextRole.heading" {
				semantic = "header: true"
			} else {
				semantic = "header: false"
			}
			code = "Semantics(" + semantic + ", child: " + code + ")"
		}
		return code

	case "Column", "Row", "Flex":
		allowed := "children gap align justify padding direction mainAxisAlignment crossAxisAlignment mainAxisSize"
		if node.Name == "Row" {
			allowed += " wrap"
		}
		e.args(node, allowed)
		var axis string
		if node.Name == "Flex" {
			axis = ex("direction")
		} else if node.Name == "Row" {
			axis = "Axis.horizontal"
		} else {
			axis = "Axis.vertical"
		}
		direction := a.Get("direction")
		vertical := node.Name == "Column" ||
			(node.Name == "Flex" && direction != nil && direction.Kind == cdsl.Ref && direction.Name == "Axis.vertical")
		list := e.children(a.Get("children"), s, vertical)
		var cross string
		switch {
		case has("crossAxisAlignment"):
			cross = ex("crossAxisAlignment")
		case has("align"):
			cross = ex("align")
		case node.Name == "Flex":
			cross = "CrossAxisAlignment.center"
		default:
			cross = "CrossAxisAlignment.stretch"
		}
		var size string
		switch {
		case has("mainAxisSize"):
			size = ex("mainAxisSize")
		case node.Name == "Column":
			size = "MainAxisSize.min"
		default:
			size = "MainAxisSize.max"
		}
		main := ""
		if has("mainAxisAlignment") {
			main = "mainAxisAlignment: " + ex("mainAxisAlignment")
		} else if has("justify") {
			main = "mainAxisAlignment: " + ex("justify")
		}
		children := list
		if has("gap") {
			children = "studioGaps(" + list + ", " + number("gap") + ", " + axis + ")"
		}
		flex := "StudioFlex(" + join(", ",
			"direction: "+axis,
			main,
			when(cross != "CrossAxisAlignment.start", func() string { return "crossAxisAlignment: " + cross }),
			when(size != "MainAxisSize.min", func() string { return "mainAxisSize: " + size }),
			when((node.Name == "Flex" || has("mainAxisSize")) && size == "MainAxisSize.max" && axis == "Axis.horizontal",
				func() string { return "fillWidth: true" }),
			"children: "+children,
		) + ")"
		// A wrapping Row: its children flow onto new lines, the gap between
		// them both ways, as the preview's flex-wrap does.
		if node.Name == "Row" && has("wrap") {
			gap := "0.0"
			if has("gap") {
				gap = number("gap")
			}
			wrap := "Wrap(spacing: " + gap + ", runSpacing: " + gap + ", children: " + e.children(a.Get("children"), s, true) + ")"
			return pad("(studioTruthy(" + ex("wrap") + ") ? " + wrap + " : " + flex + ")")
		}
		return pad(flex)

	case "Wrap":
		e.args(node, "children direction spacing runSpacing alignment runAlignment crossAxisAlignment padding")
		named := fields("direction alignment runAlignment crossAxisAlignment", false)
		separator := when(has("direction") || has("alignment") || has("runAlignment") || has("crossAxisAlignment"),
			func() string { return "," })
		spacing := when(has("spacing"), func() string { return "spacing: " + number("spacing") + "," })
		runSpacing := when(has("runSpacing"), func() string { return "runSpacing: " + number("runSpacing") + "," })
		return pad("Wrap(" + named + separator + "\n          " + spacing + runSpacing + " children: " + e.children(a.Get("children"), s, true) + ")")

	case "Grid":
		e.args(node, "children cols minItemWidth maxItemWidth gap rowGap padding")
		gap := "0.0"
		if has("gap") {
			gap = number("gap")
		}
		rowGap := "gap"
		if has("rowGap") {
			rowGap = number("rowGap")
		}
		var columns string
		if has("cols") {
			columns = "studioInt(" + ex("cols") + ").clamp(1, 100)"
		} else if has("maxItemWidth") {
			columns = "(width / (" + number("maxItemWidth") + " + gap)).ceil().clamp(1, 100)"
		} else {
			columns = "((width + gap) / (" + number("minItemWidth") + " + gap)).floor().clamp(1, 100)"
		}
		return pad("LayoutBuilder(builder: (context, constraints) {\n" +
			"          final width = constraints.hasBoundedWidth ? constraints.maxWidth : MediaQuery.sizeOf(context).width;\n" +
			"          final gap = " + gap + ";\n" +
			"          final columns = " + columns + ";\n" +
			"          return Wrap(spacing: gap, runSpacing: " + rowGap + ", children: [for (final child in " + e.children(a.Get("children"), s, true) + ")\n" +
			"            SizedBox(width: (width - gap * (columns - 1)).clamp(0, double.infinity) / columns, child: child)]);\n" +
			"        })")

	case "Animate":
		e.args(node, "child effect duration delay curve distance")
		return "StudioAnimate(" + join(", ",
			when(has("effect"), func() string { return "effect: " + ex("effect") }),
			when(has("duration"), func() string { return "duration: " + number("duration") }),
			when(has("delay"), func() string { return "delay: " + number("delay") }),
			when(has("curve"), func() string { return "curve: " + ex("curve") }),
			when(has("distance"), func() string { return "distance: " + number("distance") }),
			"child: "+child(),
		) + ")"

	case "SizedBox":
		e.args(node, "child width height")
		named := fields("width height", true)
		return "SizedBox(" + named + when(has("width") || has("height"), func() string { return "," }) + " child: " + child() + ")"

	case "Expanded", "Flexible":
		allowed := "child flex"
		if node.Name == "Flexible" {
			allowed += " fit"
		}
		e.args(node, allowed)
		flex := when(has("flex"), func() string { return "flex: studioInt(" + ex("flex") + ")," })
		fit := when(has("fit"), func() string { return "fit: " + ex("fit") + "," })
		return node.Name + "(" + flex + fit + " child: " + child() + ")"

	case "Spacer":
		e.args(node, "flex size")
		// A size without a flex is a fixed gap, as in the preview.
		if has("size") && !has("flex") {
			return "SizedBox.square(dimension: " + number("size") + ")"
		}
		return "Spacer(" + when(has("flex"), func() string { return "flex: studioInt(" + ex("flex") + ")" }) + ")"

	case "Divider":
		e.args(node, "color thickness")
		color := when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")," })
		thickness := when(has("thickness"), func() string { return "thickness: " + number("thickness") + "," })
		return "Divider(" + color + thickness + ")"

	case "Stack":
		e.args(node, "children alignment fit clip width height")
		alignment := when(has("alignment"), func() string { return "alignment: " + ex("alignment") + "," })
		fit := when(has("fit"), func() string { return "fit: " + ex("fit") + "," })
		clip := "Clip.none"
		if has("clip") {
			clip = "studioTruthy(" + ex("clip") + ") ? Clip.hardEdge : Clip.none"
		}
		code := "Stack(" + alignment + fit + "\n          clipBehavior: " + clip + ", children: " + e.children(a.Get("children"), s) + ")"
		if has("width") || has("height") {
			return "SizedBox(" + fields("width height", true) + ", child: " + code + ")"
		}
		return code

	case "Positioned":
		e.args(node, "child top right bottom left width height fixed")
		named := fields("top right bottom left width height", true)
		// fixed: pinned to the screen, in the app's overlay (StudioFixed).
		if has("fixed") {
			offsets := ""
			if named != "" {
				offsets = " " + named + ","
			}
			return "StudioFixed(fixed: studioTruthy(" + ex("fixed") + ")," + offsets + " child: " + child() + ")"
		}
		separator := ""
		for _, key := range a.Keys() {
			if key != "child" {
				separator = ","
				break
			}
		}
		return "Positioned(" + named + separator + " child: " + child() + ")"

	case "Video":
		e.args(node, "src poster autoplay loop muted controls label")
		flag := func(name string) string {
			return when(has(name), func() string { return name + ": studioTruthy(" + ex(name) + ")" })
		}
		return "StudioVideo(" + join(", ",
			"src: studioText("+ex("src")+")",
			when(has("poster"), func() string { return "poster: studioText(" + ex("poster") + ")" }),
			flag("autoplay"), flag("loop"), flag("muted"), flag("controls"),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
		) + ")"
	case "Audio":
		e.args(node, "src title")
		return "StudioAudio(" + join(", ",
			"src: studioText("+ex("src")+")",
			when(has("title"), func() string { return "title: studioText(" + ex("title") + ")" }),
		) + ")"
	case "Svg":
		e.args(node, "src width height label")
		return "StudioSvg(" + join(", ",
			"src: studioText("+ex("src")+")",
			when(has("width"), func() string { return "width: " + number("width") }),
			when(has("height"), func() string { return "height: " + number("height") }),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
		) + ")"
	case "Markdown":
		e.args(node, "text color")
		return "StudioMarkdown(" + join(", ",
			"text: studioText("+ex("text")+")",
			when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")" }),
		) + ")"
	case "Chart":
		e.args(node, "values labels type color height label")
		return "StudioChart(" + join(", ",
			"values: "+ex("values"),
			when(has("labels"), func() string { return "labels: " + ex("labels") }),
			when(has("type"), func() string { return "type: studioText(" + ex("type") + ")" }),
			when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")" }),
			when(has("height"), func() string { return "height: " + number("height") }),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
		) + ")"
	case "Dialog":
		e.args(node, "open title child onClose dismissible")
		return "StudioDialog(" + join(", ",
			"open: studioTruthy("+ex("open")+")",
			when(has("title"), func() string { return "title: studioText(" + ex("title") + ")" }),
			when(has("onClose"), func() string { return "onClose: " + e.callback(a.Get("onClose"), s) }),
			when(has("dismissible"), func() string { return "dismissible: studioTruthy(" + ex("dismissible") + ")" }),
			"child: "+child(),
		) + ")"
	case "Menu":
		e.args(node, "label items icon")
		items := a.Get("items")
		if items == nil || items.Kind != cdsl.List {
			e.fail(node, "A Menu's items are a list of MenuItem(label:, onTap:).")
		}
		entries := make([]string, len(items.Items))
		for i, item := range items.Items {
			if !item.IsCall("MenuItem") {
				e.fail(item, "A Menu's items are MenuItem(label:, onTap:).")
			}
			e.args(item, "label onTap disabled")
			entry := "StudioMenuEntry(label: studioText(" + e.expr(item.Arg("label"), s) + "), onTap: " + e.handler(item.Arg("onTap"), s)
			if item.Arg("disabled") != nil {
				entry += ", enabled: !studioTruthy(" + e.expr(item.Arg("disabled"), s) + ")"
			}
			entries[i] = entry + ")"
		}
		icon := ""
		if has("icon") {
			icon = "icon: " + ex("icon") + ", "
		}
		return "StudioMenu(label: studioText(" + ex("label") + "), " + icon + "items: [" + strings.Join(entries, ", ") + "])"
	case "MenuItem":
		e.fail(node, "A MenuItem goes in a Menu's items.")
	case "CollapsingBar":
		e.fail(node, "A CollapsingBar goes in a ScrollView's header.")
	case "Accordion":
		e.args(node, "title child open subtitle icon")
		open := "false"
		if has("open") {
			open = "studioTruthy(" + ex("open") + ")"
		}
		extra := ""
		if has("subtitle") {
			extra += "subtitle: Text(studioText(" + ex("subtitle") + ")), "
		}
		if has("icon") {
			extra += "leading: Icon(" + ex("icon") + "), "
		}
		return "ExpansionTile(title: Text(studioText(" + ex("title") + ")), " + extra + "initiallyExpanded: " + open + ", shape: const Border(), collapsedShape: const Border(), tilePadding: EdgeInsets.zero, childrenPadding: const EdgeInsets.only(bottom: 12), expandedCrossAxisAlignment: CrossAxisAlignment.start, children: [" + child() + "])"
	case "Table":
		e.args(node, "headers rows striped")
		return "StudioTable(" + join(", ",
			when(has("headers"), func() string { return "headers: " + ex("headers") }),
			"rows: "+ex("rows"),
			when(has("striped"), func() string { return "striped: studioTruthy(" + ex("striped") + ")" }),
		) + ")"
	case "Progress":
		e.args(node, "value color label")
		return "StudioProgress(" + join(", ",
			when(has("value"), func() string { return "value: " + ex("value") }),
			when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")" }),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
		) + ")"
	case "Spinner":
		e.args(node, "size color label")
		return "StudioSpinner(" + join(", ",
			when(has("size"), func() string { return "size: " + number("size") }),
			when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")" }),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
		) + ")"
	case "Skeleton":
		e.args(node, "width height radius")
		return "StudioSkeletonShape(" + join(", ",
			when(has("width"), func() string { return "width: " + number("width") }),
			when(has("height"), func() string { return "height: " + number("height") }),
			when(has("radius"), func() string { return "radius: " + number("radius") }),
		) + ")"
	case "Avatar":
		e.args(node, "src name size")
		return "StudioAvatar(" + join(", ",
			when(has("src"), func() string { return "src: studioText(" + ex("src") + ")" }),
			when(has("name"), func() string { return "name: studioText(" + ex("name") + ")" }),
			when(has("size"), func() string { return "size: " + number("size") }),
		) + ")"
	case "Link":
		e.args(node, "label to color")
		return "StudioLink(" + join(", ",
			"label: studioText("+ex("label")+")",
			"to: "+ex("to"),
			when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")" }),
		) + ")"
	case "Tooltip":
		e.args(node, "message child")
		return "Tooltip(message: studioText(" + ex("message") + "), child: " + child() + ")"
	case "Redirect":
		e.args(node, "to when")
		redirect := "StudioRedirect(to: " + ex("to")
		if has("when") {
			redirect += ", when: studioTruthy(" + ex("when") + ")"
		}
		return redirect + ")"
	case "Every":
		e.args(node, "seconds onTick")
		return "StudioEvery(seconds: studioNumber(" + ex("seconds") + "), onTick: " + e.callback(a.Get("onTick"), s) + ")"
	case "Switcher":
		e.args(node, "child value duration effect")
		duration := "300"
		if has("duration") {
			duration = "studioInt(" + ex("duration") + ")"
		}
		transition := ""
		if has("effect") {
			transition = "transitionBuilder: studioSwitchTransition(" + ex("effect") + "), "
		}
		return "AnimatedSwitcher(duration: Duration(milliseconds: " + duration + "), " + transition + "child: KeyedSubtree(key: ValueKey<String>(studioText(" + ex("value") + ")), child: " + child() + "))"
	case "FittedBox":
		e.args(node, "child fit alignment")
		return "FittedBox(" +
			when(has("fit"), func() string { return "fit: " + ex("fit") + ", " }) +
			when(has("alignment"), func() string { return "alignment: " + ex("alignment") + ", " }) +
			"child: " + child() + ")"
	case "Dismissible":
		e.args(node, "child onDismiss background endBackground direction")
		return "StudioDismissible(onDismiss: " + e.callback(a.Get("onDismiss"), s) +
			when(has("background"), func() string { return ", background: " + e.widget(a.Get("background"), s) }) +
			when(has("endBackground"), func() string { return ", endBackground: " + e.widget(a.Get("endBackground"), s) }) +
			when(has("direction"), func() string { return ", direction: " + ex("direction") }) +
			", child: " + child() + ")"
	case "On":
		// A package's trigger: what its custom/<Module>.dart's triggers start, while it's drawn.
		e.args(node, "trigger do child")
		trigger := a.Get("trigger")
		name := cdsl.TriggerName(trigger)
		pkg, hook := cdsl.FindTrigger(name)
		if hook == nil {
			e.fail(node, name+" isn't one of the project's packages' triggers.")
		}
		code := "StudioOn(package: " + q(pkg.Package) + ", source: " + e.hookSource(pkg, "triggers") + "[" + q(name[len(pkg.Module)+1:]) + "], params: " +
			e.hookParams(trigger, s) + ", run: " + e.callback(a.Get("do"), s)
		if has("child") {
			code += ", child: " + child()
		}
		return code + ")"
	case "Shortcut":
		e.args(node, "key onPress child")
		shortcut := "StudioShortcut(keys: studioText(" + ex("key") + "), onPress: " + e.callback(a.Get("onPress"), s)
		if has("child") {
			shortcut += ", child: " + child()
		}
		return shortcut + ")"
	case "Box":
		e.args(node, "child padding margin alignment background gradient radius border shadow shape width height minWidth minHeight maxWidth maxHeight widthFactor heightFactor aspectRatio rotate scale translateX translateY blur opacity clip ignoreTaps quarterTurns onTap onLongPress onHover onAppear transition ariaLabel id")
		code := child()
		// Its id marks it for ScrollTo. Inside the box, so the box keeps the
		// type its Row or Column lays out by (StudioFill).
		if has("id") {
			code = "StudioAnchor(id: studioText(" + ex("id") + "), child: " + code + ")"
		}
		if has("aspectRatio") {
			code = "StudioAspectRatio(aspectRatio: " + number("aspectRatio") + ", child: " + code + ")"
		}
		size := fields("width height", true)
		sizeSep := when(has("width") || has("height"), func() string { return "," })
		constraints := when(has("minHeight") || has("maxWidth") || has("minWidth") || has("maxHeight"), func() string {
			return "constraints: BoxConstraints(" + fields("minWidth minHeight maxWidth maxHeight", true) + "),"
		})
		padding := when(has("padding"), func() string { return "padding: studioInsets(" + ex("padding") + ")," })
		margin := when(has("margin"), func() string { return "margin: studioInsets(" + ex("margin") + ")," })
		alignment := when(has("alignment"), func() string { return "alignment: " + ex("alignment") + "," })
		// Moved by translateX/Y (pixels, not laid out again), rotated in
		// degrees and scaled, about the centre.
		transform := when(has("rotate") || has("scale") || has("translateX") || has("translateY"), func() string {
			moved := func(name string) string {
				if has(name) {
					return number(name)
				}
				return "0.0"
			}
			return "transform: Matrix4.identity()" +
				when(has("translateX") || has("translateY"), func() string {
					return "..translateByDouble(" + moved("translateX") + ", " + moved("translateY") + ", 0.0, 1.0)"
				}) +
				when(has("rotate"), func() string { return "..rotateZ(" + number("rotate") + " * 0.017453292519943295)" }) +
				when(has("scale"), func() string { return "..scaleByDouble(" + number("scale") + ", " + number("scale") + ", 1.0, 1.0)" }) +
				", transformAlignment: Alignment.center,"
		})
		clip := "Clip.none"
		if has("clip") {
			clip = "studioTruthy(" + ex("clip") + ") ? Clip.hardEdge : Clip.none"
		}
		background := when(has("background"), func() string { return "color: studioPaint(" + ex("background") + ")," })
		gradient := when(has("gradient"), func() string { return "gradient: " + ex("gradient") + "," })
		shape := when(has("shape"), func() string { return "shape: " + ex("shape") + "," })
		// A circle has no corner radius (Flutter asserts on both).
		// Corners(...) is a BorderRadius already; a Radius is all four.
		corners := "BorderRadius.circular(" + number("radius") + ")"
		if r := a.Get("radius"); r != nil && r.Kind == cdsl.Call && r.Name == "Corners" {
			corners = ex("radius")
		}
		radius := when(has("radius"), func() string {
			if has("shape") {
				return "borderRadius: " + ex("shape") + " == BoxShape.circle ? null : " + corners + ","
			}
			return "borderRadius: " + corners + ","
		})
		border := when(has("border"), func() string { return "border: " + ex("border") + "," })
		shadow := when(has("shadow"), func() string { return "boxShadow: studioBoxShadow(" + ex("shadow") + ")," })
		// transition: each change animated.
		animated := when(has("transition"), func() string {
			return "duration: Duration(milliseconds: studioInt(" + ex("transition") + ")), curve: Curves.easeOut, "
		})
		container := "Container("
		if animated != "" {
			container = "AnimatedContainer(" + animated
		}
		code = container + size + sizeSep + "\n          " + constraints + "\n          " + padding +
			"\n          " + margin + "\n          " + alignment + "\n          " + transform +
			"\n          clipBehavior: " + clip + ",\n          decoration: BoxDecoration(" + background +
			"\n            " + gradient + shape + radius + border + shadow + "), child: " + code + ")"
		// blur: what's behind it blurred, inside its own corners.
		if has("blur") {
			code = "StudioBlur(sigma: " + number("blur") + ", " +
				when(has("shape"), func() string { return "circle: " + ex("shape") + " == BoxShape.circle, " }) +
				when(has("radius"), func() string { return "radius: " + corners + ", " }) +
				"child: " + code + ")"
		}
		if has("opacity") {
			opacity := "Opacity("
			if animated != "" {
				opacity = "AnimatedOpacity(" + animated
			}
			code = opacity + "opacity: " + number("opacity") + ".clamp(0.0, 1.0), child: " + code + ")"
		}
		// Hover, a long press, coming on screen.
		if has("onHover") || has("onLongPress") || has("onAppear") {
			code = "StudioEvents(" + join(", ",
				when(has("onHover"), func() string { return "onHover: " + e.callback(a.Get("onHover"), s) }),
				when(has("onLongPress"), func() string { return "onLongPress: " + e.callback(a.Get("onLongPress"), s) }),
				when(has("onAppear"), func() string { return "onAppear: " + e.callback(a.Get("onAppear"), s) }),
				"child: "+code,
			) + ")"
		}
		if has("onTap") {
			code = "StudioTap(" + join(", ",
				when(!has("width"), func() string { return "fill: true" }),
				when(!has("width") && has("maxWidth"), func() string { return "maxWidth: " + number("maxWidth") }),
				when(has("ariaLabel"), func() string { return "label: studioText(" + ex("ariaLabel") + ")" }),
				"onTap: "+e.handler(a.Get("onTap"), s),
				"child: "+code,
			) + ")"
		} else if has("ariaLabel") {
			code = "Semantics(label: studioText(" + ex("ariaLabel") + "), child: " + code + ")"
		}
		// Turned a quarter at a time, its size turned with it.
		if has("quarterTurns") {
			code = "RotatedBox(quarterTurns: studioInt(" + ex("quarterTurns") + "), child: " + code + ")"
		}
		// Taps pass by it and all it holds.
		if has("ignoreTaps") {
			code = "IgnorePointer(ignoring: studioTruthy(" + ex("ignoreTaps") + "), child: " + code + ")"
		}
		// A share of the space it's offered, centred as Flutter centres it.
		if has("widthFactor") || has("heightFactor") {
			code = "FractionallySizedBox(" +
				when(has("widthFactor"), func() string { return "widthFactor: " + number("widthFactor") + ", " }) +
				when(has("heightFactor"), func() string { return "heightFactor: " + number("heightFactor") + ", " }) +
				"child: " + code + ")"
		}
		if has("width") || has("height") {
			return "StudioSized(" + join(", ",
				when(has("width"), func() string { return "width: true" }),
				when(has("height"), func() string { return "height: true" }),
				"child: "+code,
			) + ")"
		}
		return code

	case "Scaffold":
		e.args(node, "body appBar bottomNavigationBar background")
		background := when(has("background"), func() string { return "backgroundColor: studioPaint(" + ex("background") + ")," })
		bottom := when(has("bottomNavigationBar"), func() string {
			// Its own height: a bottom bar may be offered the whole screen.
			return "bottomNavigationBar: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [SafeArea(top: false, child: " + e.widget(a.Get("bottomNavigationBar"), s) + ")]),"
		})
		appBar := when(has("appBar"), func() string { return e.widget(a.Get("appBar"), s) + "," })
		return "Scaffold(" + background + "\n          " + bottom +
			"\n          body: SafeArea(bottom: false, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [\n            " +
			appBar + "Expanded(child: " + e.widget(a.Get("body"), s) + ")])))"

	case "ForEach":
		// On its own, a ForEach lays its items out like the preview: a
		// full-width vertical stack.
		synthetic := &cdsl.Expr{Kind: cdsl.List, Items: []*cdsl.Expr{node}, From: node.From, To: node.To}
		return "StudioFlex(direction: Axis.vertical, crossAxisAlignment: CrossAxisAlignment.stretch, children: " + e.children(synthetic, s, true) + ")"

	case "Fragment":
		// In a children list its children are the list's (children); on
		// its own, a full-width vertical stack, as a ForEach is.
		e.args(node, "children")
		return "StudioFlex(direction: Axis.vertical, crossAxisAlignment: CrossAxisAlignment.stretch, children: " + e.children(a.Get("children"), s, true) + ")"

	// The Library (library.go): its own widgets, in their own files.
	case "Lottie":
		e.args(node, "src loop autoplay fit width height alt")
		named := []string{"src: studioText(" + ex("src") + ")"}
		if has("loop") {
			named = append(named, "loop: studioTruthy("+ex("loop")+")")
		}
		if has("autoplay") {
			named = append(named, "autoplay: studioTruthy("+ex("autoplay")+")")
		}
		if has("fit") {
			named = append(named, "fit: "+ex("fit"))
		}
		if has("width") {
			named = append(named, "width: "+number("width"))
		}
		if has("height") {
			named = append(named, "height: "+number("height"))
		}
		if has("alt") {
			named = append(named, "label: studioText("+ex("alt")+")")
		}
		return "StudioLottie(" + strings.Join(named, ", ") + ")"

	case "GoogleMap":
		e.args(node, "latitude longitude zoom mapType height interactive markers onMarkerTap")
		list := a.Get("markers")
		if list != nil && list.Kind != cdsl.List {
			e.fail(list, "GoogleMap's markers are a list of MapMarker(...) items.")
		}
		var markers []string
		if list != nil {
			for _, marker := range list.Items {
				if marker.Kind != cdsl.Call || marker.Name != "MapMarker" {
					e.fail(marker, "GoogleMap's markers are MapMarker(...) items.")
				}
				e.args(marker, "latitude longitude title id")
				m := func(name string) string { return e.expr(marker.Arg(name), s) }
				fields := []string{"latitude: studioNumber(" + m("latitude") + ")", "longitude: studioNumber(" + m("longitude") + ")"}
				if marker.Args.Has("id") {
					fields = append(fields, "id: studioText("+m("id")+")")
				}
				if marker.Args.Has("title") {
					fields = append(fields, "title: studioText("+m("title")+")")
				}
				markers = append(markers, "StudioMapMarker("+strings.Join(fields, ", ")+")")
			}
		}
		configured := "false"
		if key := e.project.Config.Field("googleMapsKey"); key != nil && key.String != "" {
			configured = "true"
		}
		named := []string{"configured: " + configured, "latitude: " + number("latitude"), "longitude: " + number("longitude")}
		if has("zoom") {
			named = append(named, "zoom: "+number("zoom"))
		}
		if has("mapType") {
			named = append(named, "mapType: studioText("+ex("mapType")+")")
		}
		if has("height") {
			named = append(named, "height: "+number("height"))
		}
		if has("interactive") {
			named = append(named, "interactive: studioTruthy("+ex("interactive")+")")
		}
		if len(markers) > 0 {
			named = append(named, "markers: ["+strings.Join(markers, ", ")+"]")
		}
		if has("onMarkerTap") {
			named = append(named, "onMarkerTap: "+e.callback(a.Get("onMarkerTap"), s))
		}
		return "StudioGoogleMap(" + strings.Join(named, ", ") + ")"

	case "ScrollView":
		e.args(node, "child direction padding label onScrollEnd onRefresh header")
		direction := when(has("direction"), func() string { return "scrollDirection: " + ex("direction") + "," })
		padding := when(has("padding"), func() string { return "padding: studioInsets(" + ex("padding") + ")," })
		physics := when(has("onRefresh"), func() string { return " physics: const AlwaysScrollableScrollPhysics()," })
		var code string
		if has("header") {
			// A CollapsingBar over it: Flutter's own SliverAppBar, and what scrolls under it.
			code = e.collapsing(a, s)
		} else {
			code = "SingleChildScrollView(" + direction + padding + physics + " child: " + child() + ")"
		}
		// Pulled down from the top: onRefresh.
		if has("onRefresh") {
			code = "StudioRefresh(onRefresh: " + e.callback(a.Get("onRefresh"), s) + ", child: " + code + ")"
		}
		if has("onScrollEnd") {
			code = "StudioScrollEnd(onEnd: " + e.callback(a.Get("onScrollEnd"), s) + ", child: " + code + ")"
		}
		if has("label") {
			return "Semantics(label: studioText(" + ex("label") + "), child: " + code + ")"
		}
		return code

	case "If":
		e.args(node, "condition then else")
		condition := ex("condition")
		then := e.widget(a.Get("then"), s)
		return "(studioTruthy(" + condition + ") ? " + then + " : " + e.widget(a.Get("else"), s) + ")"

	case "Use":
		e.args(node, "part")
		name := cdsl.LiteralValue(a.Get("part")).String()
		part := e.definition.analysis.Parts.Get(name)
		if part == nil || e.parts[name] {
			e.fail(node, "Missing or cyclic part: "+name)
		}
		e.parts[name] = true
		code := e.widget(part, s)
		delete(e.parts, name)
		return code

	case "Icon":
		e.args(node, "name size color web mobile")
		// The app's own icon (mobile), else the one for every platform.
		name := ex("name")
		if has("mobile") {
			name = ex("mobile")
		}
		size := when(has("size"), func() string { return "size: " + number("size") + "," })
		color := when(has("color"), func() string { return "color: studioPaint(" + ex("color") + ")," })
		return "Icon(" + name + ", " + size + color + ")"

	case "Button":
		e.args(node, "label icon onTap style fullWidth disabled ariaLabel")
		style := "ButtonStyle.primary"
		if st := a.Get("style"); st != nil && st.Kind == cdsl.Ref {
			style = st.Name
		}
		kind := map[string]string{
			"ButtonStyle.primary": "FilledButton", "ButtonStyle.secondary": "OutlinedButton", "ButtonStyle.ghost": "TextButton",
		}[style]
		if kind == "" {
			target := a.Get("style")
			if target == nil {
				target = node
			}
			e.fail(target, "Button style must be a supported literal ButtonStyle token.")
		}
		var content string
		if has("icon") {
			icon := ex("icon")
			content = "Row(mainAxisSize: MainAxisSize.min, children: [Icon(" + icon + "), const SizedBox(width: 8), Text(studioText(" + ex("label") + "))])"
		} else {
			content = "Text(studioText(" + ex("label") + "))"
		}
		disabled := when(has("disabled"), func() string { return "studioTruthy(" + ex("disabled") + ") ? null :" })
		code := kind + "(onPressed: " + disabled + " " + e.handler(a.Get("onTap"), s) + ", child: " + content + ")"
		if has("fullWidth") {
			code = "SizedBox(width: studioTruthy(" + ex("fullWidth") + ") ? double.infinity : null, child: " + code + ")"
		}
		if has("ariaLabel") {
			return "Semantics(label: studioText(" + ex("ariaLabel") + "), child: " + code + ")"
		}
		return code

	case "TextField", "SearchField", "Slider":
		e.args(node, "state name label ariaLabel placeholder helperText type value rows required disabled error minLength maxLength min max step clearable prefixIcon suffixIcon prefixText suffixText onSuffixTap suffixLabel onChanged onSubmitted onFocus onBlur "+
			"background color border radius padding fontSize labelColor helperColor placeholderColor focusColor underline")
		state := cdsl.LiteralValue(a.Get("state"))
		set := ""
		if state.Truthy() {
			set = "setState(() { localState[" + q(state.String()) + "] = studioRead(event, ['input', 'value']); });"
		}
		action := e.action(a.Get("onChanged"), s)
		paint := func(name string) string {
			return when(has(name), func() string { return name + ": studioPaint(" + ex(name) + ")" })
		}
		controlled := "controlled: false"
		if state.Truthy() {
			controlled = "controlled: true"
		}
		named := join(", ",
			controlled,
			when(state.Truthy() || has("value"), func() string {
				if state.Truthy() {
					return "value: localState[" + q(state.String()) + "]"
				}
				return "value: " + ex("value")
			}),
			when(has("name") || has("state"), func() string {
				if has("name") {
					return "name: studioText(" + ex("name") + ")"
				}
				return "name: studioText(" + ex("state") + ")"
			}),
			when(node.Name == "SearchField", func() string { return "search: true" }),
			func() string {
				if node.Name == "Slider" {
					return "type: " + q("range")
				}
				return when(has("type"), func() string { return "type: studioText(" + ex("type") + ")" })
			}(),
			when(has("step"), func() string { return "step: studioNumber(" + ex("step") + ")" }),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
			when(has("ariaLabel"), func() string { return "semanticLabel: studioText(" + ex("ariaLabel") + ")" }),
			when(has("placeholder"), func() string { return "hint: studioText(" + ex("placeholder") + ")" }),
			when(has("helperText"), func() string { return "helper: studioText(" + ex("helperText") + ")" }),
			when(has("disabled"), func() string { return "enabled: !studioTruthy(" + ex("disabled") + ")" }),
			when(has("clearable"), func() string { return "clearable: studioTruthy(" + ex("clearable") + ")" }),
			when(has("rows"), func() string { return "rows: studioInt(" + ex("rows") + ")" }),
			when(has("prefixIcon"), func() string { return "prefixIcon: " + ex("prefixIcon") }),
			when(has("suffixIcon"), func() string { return "suffixIcon: " + ex("suffixIcon") }),
			when(has("prefixText"), func() string { return "prefixText: studioText(" + ex("prefixText") + ")" }),
			when(has("suffixText"), func() string { return "suffixText: studioText(" + ex("suffixText") + ")" }),
			when(has("onSuffixTap"), func() string { return "onSuffixTap: " + e.callback(a.Get("onSuffixTap"), s) }),
			when(has("suffixLabel"), func() string { return "suffixLabel: studioText(" + ex("suffixLabel") + ")" }),
			when(has("maxLength"), func() string { return "maxLength: studioInt(" + ex("maxLength") + ")" }),
			// Checked when its form is submitted, with the preview's rules.
			when(has("required"), func() string { return "required: studioTruthy(" + ex("required") + ")" }),
			when(has("minLength"), func() string { return "minLength: studioInt(" + ex("minLength") + ")" }),
			when(has("error"), func() string { return "check: studioText(" + ex("error") + ")" }),
			when(has("min"), func() string { return "min: studioNumber(" + ex("min") + ")" }),
			when(has("max"), func() string { return "max: studioNumber(" + ex("max") + ")" }),
			paint("background"),
			paint("color"),
			paint("labelColor"),
			paint("helperColor"),
			paint("placeholderColor"),
			paint("focusColor"),
			when(has("border"), func() string { return "border: " + ex("border") }),
			when(has("radius"), func() string { return "radius: " + number("radius") }),
			when(has("underline"), func() string { return "underline: studioTruthy(" + ex("underline") + ")" }),
			when(has("padding"), func() string { return "padding: studioInsets(" + ex("padding") + ")" }),
			when(has("fontSize"), func() string { return "fontSize: " + number("fontSize") }),
			when(set != "" || action != "", func() string { return "onChanged: (event) { " + set + " " + action + " }" }),
			when(has("onSubmitted"), func() string { return "onSubmitted: " + e.callback(a.Get("onSubmitted"), s) }),
		)
		input := "StudioTextInput(" + named + ")"
		// Coming into and going out of the field.
		if has("onFocus") || has("onBlur") {
			focus, blur := "(event) {}", "(event) {}"
			if has("onFocus") {
				focus = e.callback(a.Get("onFocus"), s)
			}
			if has("onBlur") {
				blur = e.callback(a.Get("onBlur"), s)
			}
			return "Focus(canRequestFocus: false, skipTraversal: true, onFocusChange: (focused) => (focused ? " + focus + " : " + blur + ")(<String, dynamic>{}), child: " + input + ")"
		}
		return input

	case "FileInput":
		// A file the visitor picks (the Library's StudioFileInput, file_picker).
		e.args(node, "state name label ariaLabel helperText accept maxSize required disabled onChanged")
		state := cdsl.LiteralValue(a.Get("state"))
		set := ""
		if state.Truthy() {
			set = "setState(() { localState[" + q(state.String()) + "] = studioRead(event, ['input', 'value']); });"
		}
		action := e.action(a.Get("onChanged"), s)
		return "StudioFileInput(" + join(", ",
			when(state.Truthy(), func() string { return "controlled: true, value: localState[" + q(state.String()) + "]" }),
			when(has("name") || has("state"), func() string {
				if has("name") {
					return "name: studioText(" + ex("name") + ")"
				}
				return "name: studioText(" + ex("state") + ")"
			}),
			when(has("label") || has("ariaLabel"), func() string {
				if has("label") {
					return "label: studioText(" + ex("label") + ")"
				}
				return "label: studioText(" + ex("ariaLabel") + ")"
			}),
			when(has("helperText"), func() string { return "helper: studioText(" + ex("helperText") + ")" }),
			when(has("accept"), func() string { return "accept: studioText(" + ex("accept") + ")" }),
			when(has("maxSize"), func() string { return "maxSize: studioNumber(" + ex("maxSize") + ")" }),
			when(has("disabled"), func() string { return "enabled: !studioTruthy(" + ex("disabled") + ")" }),
			when(has("required"), func() string { return "required: studioTruthy(" + ex("required") + ")" }),
			when(set != "" || action != "", func() string { return "onChanged: (event) { " + set + " " + action + " }" }),
		) + ")"

	case "Checkbox", "Switch":
		e.args(node, "state name label ariaLabel value required disabled helperText onChanged")
		state := cdsl.LiteralValue(a.Get("state"))
		set := ""
		if state.Truthy() {
			set = "setState(() { localState[" + q(state.String()) + "] = studioRead(event, ['input', 'value']); });"
		}
		action := e.action(a.Get("onChanged"), s)
		controlled := "controlled: false"
		if state.Truthy() {
			controlled = "controlled: true"
		}
		return "StudioCheckbox(" + join(", ",
			controlled,
			when(state.Truthy() || has("value"), func() string {
				if state.Truthy() {
					return "value: localState[" + q(state.String()) + "]"
				}
				return "value: " + ex("value")
			}),
			when(has("name") || has("state"), func() string {
				if has("name") {
					return "name: studioText(" + ex("name") + ")"
				}
				return "name: studioText(" + ex("state") + ")"
			}),
			when(has("label"), func() string { return "label: studioText(" + ex("label") + ")" }),
			when(has("ariaLabel"), func() string { return "semanticLabel: studioText(" + ex("ariaLabel") + ")" }),
			when(has("helperText"), func() string { return "helper: studioText(" + ex("helperText") + ")" }),
			when(has("disabled"), func() string { return "enabled: !studioTruthy(" + ex("disabled") + ")" }),
			when(has("required"), func() string { return "required: studioTruthy(" + ex("required") + ")" }),
			when(set != "" || action != "", func() string { return "onChanged: (event) { " + set + " " + action + " }" }),
			when(node.Name == "Switch", func() string { return "toggle: true" }),
		) + ")"

	case "Embed":
		// The catalog's card, compiled into the project (Compile), with the
		// product it's given: as the preview draws it.
		e.args(node, "ref component variant product products items title")
		refArg := a.Get("component")
		if refArg == nil {
			refArg = a.Get("ref")
		}
		ref := ""
		if v := cdsl.LiteralValue(refArg); !v.IsNullish() {
			ref = v.String()
		}
		card := e.components[embeddedCard]
		if !embedCatalog[ref] || card == nil {
			if ref == "" {
				ref = "this"
			}
			e.fail(node, "Embed can only show Studio's product card (core/product-card), not "+ref+".")
		}
		e.addDependency(card)
		sh, ok := e.shapes[card]
		if !ok {
			sh = fullShape()
		}
		product := "null"
		if has("product") {
			product = ex("product")
		}
		// The card's product is its option, as a page passes it.
		named := join(", ",
			when(sh.bindings, func() string { return "bindings: " + field("bindings") }),
			when(sh.variants && has("variant"), func() string { return "variant: " + ex("variant") }),
			when(sh.options, func() string { return "options: {" + q("product") + ": " + product + "}" }),
		)
		if named != "" {
			return card.className + "(" + named + ")"
		}
		return "const " + card.className + "()"
	}
	e.fail(node, node.Name+" is not supported by the Dart widget compiler yet.")
	return ""
}

// collapsing is ScrollView(header: CollapsingBar(...)): a CustomScrollView,
// the bar a SliverAppBar over the child.
func (e *emitter) collapsing(a *cdsl.Args, s scope) string {
	bar := a.Get("header")
	if !bar.IsCall("CollapsingBar") {
		e.fail(bar, "A ScrollView's header is a CollapsingBar(...).")
	}
	if a.Get("direction") != nil {
		e.fail(bar, "A ScrollView with a header scrolls up and down.")
	}
	e.args(bar, "height collapsedHeight pinned floating color title background leading barTitle actions")
	b := bar.Arg
	v := func(x *cdsl.Expr) string { return e.expr(x, s) }
	toolbar := "kToolbarHeight"
	if b("collapsedHeight") != nil {
		toolbar = "studioNumber(" + v(b("collapsedHeight")) + ").toDouble()"
	}
	pinned := "true"
	if b("pinned") != nil {
		pinned = "studioTruthy(" + v(b("pinned")) + ")"
	}
	parts := []string{"pinned: " + pinned, "automaticallyImplyLeading: false", "toolbarHeight: " + toolbar, "expandedHeight: studioNumber(" + v(b("height")) + ").toDouble()"}
	if b("floating") != nil {
		parts = append(parts, "floating: studioTruthy("+v(b("floating"))+")")
	}
	if b("color") != nil {
		parts = append(parts, "backgroundColor: studioPaint("+v(b("color"))+")")
	}
	if b("leading") != nil {
		parts = append(parts, "leading: "+e.widget(b("leading"), s))
	}
	if b("barTitle") != nil {
		parts = append(parts, "title: "+e.widget(b("barTitle"), s))
	}
	if b("actions") != nil {
		parts = append(parts, "actions: "+e.children(b("actions"), s))
	}
	if b("title") != nil || b("background") != nil {
		var space []string
		if b("title") != nil {
			space = append(space, "title: "+e.widget(b("title"), s))
		}
		if b("background") != nil {
			space = append(space, "background: "+e.widget(b("background"), s))
		}
		parts = append(parts, "flexibleSpace: FlexibleSpaceBar("+strings.Join(space, ", ")+")")
	}
	body := "SliverToBoxAdapter(child: " + e.widget(a.Get("child"), s) + ")"
	if a.Get("padding") != nil {
		body = "SliverPadding(padding: studioInsets(" + v(a.Get("padding")) + "), sliver: " + body + ")"
	}
	physics := ""
	if a.Get("onRefresh") != nil {
		physics = "physics: const AlwaysScrollableScrollPhysics(), "
	}
	return "CustomScrollView(" + physics + "slivers: [SliverAppBar(" + strings.Join(parts, ", ") + "), " + body + "])"
}
