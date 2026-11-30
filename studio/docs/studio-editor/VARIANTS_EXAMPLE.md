# Editing variants

Click a variant or any of its children in the Explorer, or place the source
cursor inside its declaration, options or build. The preview follows that
variant automatically. The preview stays on the current page. Editing a reusable
component shows its selected variant in every placement of that component on the
page, keeping each placement's data and callbacks.

Preview selection does not rewrite display rules. Developers choose production
behavior in source: Component.defaultVariant sets the default and a placement's
variant parameter overrides it. Both accept IDs and responsive or conditional
expressions. The source rules below are saved and exported with the project.

Create a reusable component named **VariantCard** using the first source and
use the second source on a page.

```cdsl
Component(
  dsl: 1, id: "example/variant-card", name: "VariantCard", kind: Kind.section,
  description: "A card with compact and detailed layouts.",
  defaultVariant: Responsive(base: "compact", lg: "detailed"),
  options: [
    StringOption(name: "title", maxLength: 100, default: "Card"),
    ActionOption(name: "onChoose"),
  ],
  variants: [
    Variant(id: "compact", label: "Compact", options: [
      StringOption(name: "note", maxLength: 100, default: "Compact note"),
    ], build: Column(gap: Space.sm, children: [
      Text(child: "Compact: ${options.title}"),
      Text(child: options.note),
      Button(label: "Choose compact", onTap: options.onChoose),
    ])),
    Variant(id: "detailed", label: "Detailed", options: [
      StringOption(name: "note", maxLength: 100, default: "Detailed note"),
    ], build: Column(gap: Space.sm, children: [
      Text(child: "Detailed: ${options.title}"),
      Text(child: options.note),
      Button(label: "Choose detailed", onTap: options.onChoose),
    ])),
  ],
)
```

```cdsl
Component(
  dsl: 1, id: "example/variant-page", name: "VariantPage", kind: Kind.section,
  description: "Choose page and component layouts independently.",
  defaultVariant: "standard",
  states: [StringState(name: "selected", default: "none")],
  variants: [
    Variant(id: "standard", label: "Standard", build: Column(gap: Space.md, children: [
      Text(child: "Standard page"),
      Text(child: "Selected: ${state.selected}"),
      VariantCard(title: "First"),
      VariantCard(variant: "detailed", title: "Second", onChoose: SetState(state: "selected", value: "second")),
      VariantCard(variant: isMobile() ? "compact" : "detailed", title: "Conditional"),
    ])),
    Variant(id: "alternate", label: "Alternate", build: Column(gap: Space.md, children: [
      Text(child: "Alternate page"),
      VariantCard(title: "Alternate"),
    ])),
  ],
)
```

For a state rule, declare a BoolState named expanded and use
variant: state.expanded ? "detailed" : "compact" on a placement. The preview
reevaluates the rule as state changes. Unknown literal IDs are reported by the
editor. The saved source contains the display rules for a future build compiler.
