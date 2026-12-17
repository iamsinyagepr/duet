---
path: /docs/best-practices
nav: "Best practices"
group: "Language"
title: "Best practices | Duet"
description: "Lay out with properties, not arithmetic; use the theme's tokens; reuse with parts, components, Fragments and lib.duet."
order: 8
---

# Best practices

Duet compiles one source to a website and an app, so the habits that pay off are the ones that let each target lay a page out its own way: say what you mean (stretch, fill the rest, centre, at most this wide) and let the layout work out the numbers. A page written like that is shorter, reads the same on every screen and stays right when the design changes.

## Say how it lays out, don't work it out

A width worked out from the screen, such as `viewport.width - 32`, is a guess about what's around the widget: the padding, a sidebar, a scrollbar. It's wrong the moment any of those change. Every common case has a property that says it directly, and the layout does the sum on every screen.

| Instead of | Write |
| --- | --- |
| `Box(width: viewport.width - 32, …)` in a column | `Column(crossAxisAlignment: CrossAxisAlignment.stretch, …)`: every child as wide as the column |
| `Box(width: viewport.width - 120, …)` beside a button | `Row(children: [Expanded(child: …), Button(…)])`: the rest of the row, whatever the button takes |
| `Box(margin: Insets(x: (viewport.width - 640) / 2), …)` | `Box(maxWidth: 640, alignment: Anchor.center, …)`: centred, never wider than 640 |
| `If(condition: viewport.width > 768, then: …, else: …)` for a column count | `Grid(cols: Responsive(base: 1, md: 2, lg: 3), …)`, or `Grid(minItemWidth: 220, …)` |
| `SizedBox(height: 16)` between each child | `Column(gap: Space.md, …)`: one gap, spaced the same everywhere |
| `Box(width: viewport.width * 0.5)` for half the row | `Expanded(child: …)` on each of two children, or `Box(widthFactor: 0.5, …)` |

```duet title="pages/home.duet"
Page(name: "Home", route: Route(path: "/"))

Build(
  ScrollView(child: Column(gap: Space.lg, padding: Space.md, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Row(gap: Space.sm, children: [
      Expanded(child: Text(child: "Search the menu")),
      Button(label: "Go", onTap: ShowMessage(message: "Searching")),
    ]),
    Box(maxWidth: 640, alignment: Anchor.center, child: Text(child: "Centred, never wider than 640")),
    Grid(minItemWidth: 220, gap: Space.md, children: [
      DishCard(name: "Pizza", cents: 8900),
      DishCard(name: "Kota", cents: 4500),
    ]),
  ]))
)
```

`viewport.width` and `viewport.height` are for what really is a share of the screen, such as a hero 40% of the screen tall: `Box(height: viewport.height * 0.4, …)`. Resizing a widget by its handles with **% screen** on writes exactly that.

## Use the theme's tokens

`Space.md`, `Color.textMuted`, `FontSize.lg` and `Radius.md` come from the project's theme, so a page follows it when the theme changes, light and dark included. A hex code or a raw number is the one place that won't. Keep raw numbers for what is really a measurement of the thing itself, such as an image's `aspectRatio` or a column's `maxWidth`.

## Reuse at the right size

Each way of reusing something has its reach. Pick the smallest one that covers every place it's used:

| When it's used | Make it |
| --- | --- |
| More than once in one file | A part: `Parts(heading: …)`, placed with `Use(part: "heading")` |
| On several pages, or with different content each time | A component in `components/`, with options for what changes |
| The same group of siblings in several lists | A component whose `Build` is a `Fragment`: its widgets join the list they're placed in |
| A value or a small function every file needs | A let in `lib.duet` |
| In several projects | A [package](/docs/language): `duet add` it |

```duet title="lib.duet"
Let(
  cardRadius: Radius.lg,
  rands: cents => "R${cents / 100}",
)
```

```duet title="components/DishCard.duet"
Component(id: "acme/dish-card", name: "DishCard", kind: Kind.section, description: "A dish: its picture, name and price.")
Options(
  name: String(label: "Name", maxLength: 60, default: "Dish"),
  cents: Number(label: "Price in cents", min: 0, max: 10000000, default: 0),
  image: String(label: "Picture", maxLength: 200, default: ""),
)
Build(
  Box(radius: cardRadius, background: Color.surface, padding: Space.md, child: Column(gap: Space.sm, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Image(src: options.image, alt: options.name, aspectRatio: 1.5, radius: Radius.md),
    Text(child: options.name, weight: FontWeight.bold),
    Text(child: "From ${rands(options.cents)}", color: Color.textMuted),
  ]))
)
```

A component's options are its contract: give each a label and a default, so it draws sensibly before anything is passed in and Studio can show a form for it. When a component draws differently depending on a mode, make each mode a variant rather than an `If` on an option: each one is drawn and edited on its own.

## Group without nesting

`Fragment(children: [...])` groups widgets without adding a widget around them. In a children list its children are the list's own, laid out and spaced by it, so a group can be placed, moved or reused without a `Column` in between that would bring its own spacing and alignment. A component whose `Build` is a Fragment does the same wherever it's placed in a list. On its own, such as a `child:`, it's a full-width stack. A component with state, or one that fetches its own data, keeps its widgets together in a stack.

```duet title="components/PriceLines.duet"
Component(id: "acme/price-lines", name: "PriceLines", kind: Kind.section, description: "A price and what it includes.")
Options(cents: Number(label: "Price in cents", min: 0, max: 10000000, default: 0))
Build(Fragment(children: [
  Text(child: rands(options.cents), weight: FontWeight.bold),
  Text(child: "Includes VAT", size: FontSize.sm, color: Color.textMuted),
]))
```

Placed in a list, it gives the list its two widgets: this column has three children, with one gap between each.

```duet
Column(gap: Space.xs, children: [Text(child: "Pizza"), PriceLines(cents: 8900)])
```

## Keep a file shallow

When a `Build` nests more than four or five levels, name the inner pieces: a part if it's only this file's, a component if it isn't. The tree in the editor, the problems `duet check` reports and a reader of the file all get shorter.

## Money, data and lists

- Money is whole cents, end to end: `cents: 8900`, never `89.00`. Format it only where it's shown.
- Fetch what a page needs in its `usingServer` when it can be. It's on the page when it opens, and search engines see it. Keep `usingClient` for what's the visitor's own, such as a cart or a session.
- Give a `ForEach` an `empty:` so a list with nothing in it says so, and a `limit` when the list could be long.

## Accessible by default

- Every `Image` has an `alt` that says what it shows, or `decorative: true`.
- A tappable `Box` or an icon-only button has an `ariaLabel`: it's what a screen reader says.
- Headings are text with a role and a level, not just bigger text, so a page has an outline.

## Check as you go

`duet check` finds what wouldn't compile on either target, `duet fmt` keeps every file laid out the same, and `duet test` runs the checks in `tests/`. Run all three before a commit, or in CI.
