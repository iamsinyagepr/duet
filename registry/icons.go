package registry

import (
	"regexp"
	"strings"
)

// Any icon of a library, by its name, with no list of them (upskaleapp's
// lib/studio/iconNames.ts, which this matches): each library's names are its
// packages' own, so a name is turned into the glyph each package has for it,
// and the packages (react-icons on the website, Flutter's Icons,
// lucide_icons_flutter and bootstrap_icons in the app) say which exist.
//
//	MaterialIcons.local_pizza    MdLocalPizza, Icons.local_pizza
//	MaterialIcons.home_outlined  MdOutlineHome, Icons.home_outlined
//	FeatherIcons.shoppingBag     LuShoppingBag, LucideIcons.shoppingBag
//	BootstrapIcons.bag_fill      BsBagFill, BootstrapIcons.bag_fill
//
// The curated names (Icons.cart, BootstrapIcons.cart…, IconGlyphs) come
// first: they mean the same thing in every library.

var iconShapes = map[string]*regexp.Regexp{
	"MaterialIcons":  regexp.MustCompile(`^[a-z][a-z0-9]*(_[a-z0-9]+)*$`),
	"FeatherIcons":   regexp.MustCompile(`^[a-z][a-zA-Z0-9]*$`),
	"BootstrapIcons": regexp.MustCompile(`^[a-z][a-z0-9]*(_[a-z0-9]+)*$`),
}

// IsIconFamily is whether family names a library's own icons.
func IsIconFamily(family string) bool {
	_, ok := iconShapes[family]
	return ok
}

// IsIconName is whether family.name is an icon's name (its package decides
// whether it draws one).
func IsIconName(family, name string) bool {
	shape, ok := iconShapes[family]
	return ok && shape.MatchString(name)
}

func pascal(snake string) string {
	var b strings.Builder
	for _, part := range strings.Split(snake, "_") {
		if part != "" {
			b.WriteString(strings.ToUpper(part[:1]) + part[1:])
		}
	}
	return b.String()
}

// WebGlyph is an icon's react-icons component: MdLocalPizza, LuShoppingBag, BsBagFill.
func WebGlyph(family, name string) string {
	switch family {
	case "FeatherIcons":
		return "Lu" + strings.ToUpper(name[:1]) + name[1:]
	case "BootstrapIcons":
		return "Bs" + pascal(name)
	}
	if base, ok := strings.CutSuffix(name, "_outlined"); ok && base != "" {
		return "MdOutline" + pascal(base)
	}
	return "Md" + pascal(name)
}

// WebPackage is where react-icons keeps a family's glyphs.
func WebPackage(family string) string {
	return map[string]string{"MaterialIcons": "react-icons/md", "FeatherIcons": "react-icons/lu", "BootstrapIcons": "react-icons/bs"}[family]
}

// DartGlyph is an icon's glyph in the Flutter app: Icons.local_pizza,
// LucideIcons.shoppingBag, BootstrapIcons.bag_fill.
func DartGlyph(family, name string) string {
	return map[string]string{"MaterialIcons": "Icons.", "FeatherIcons": "LucideIcons.", "BootstrapIcons": "BootstrapIcons."}[family] + name
}
