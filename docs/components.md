---
path: /docs/components
nav: "Components"
group: "Language"
title: "Components | Duet"
description: "A project's own components: options, state, parts and variants."
order: 6
---

# Components

A component is a piece of interface a project uses on several pages. It lives in `components/<Name>.duet` and is placed by its name, like any widget: `DishCard(product: dish)`.

```duet title="components/DishCard.duet"
Component(id: "acme/dish-card", name: "DishCard", kind: Kind.section, description: "A dish, passed in.")

Options(
  product<Product>(required: true),
  title: String(label: "Title", maxLength: 40, default: "Today's pick"),
  featured: Bool(label: "Featured", default: false),
  onTap: Action(label: "When tapped"),
)

State(
  expanded: Bool(default: false),
)

Build(
  Column(gap: Space.sm, children: [
    Text(child: options.title, color: Color.textMuted),
    Text(child: options.product.name, weight: FontWeight.bold),
  ])
)
```

A component has no route. What it shows of a page's data is passed in through a typed option, read as `options.product.name`. It may read the visitor's own data in its own `usingClient`, such as a header's cart count, and fetch data of its own there too, its parameters from its options. It's fetched where the component is drawn, by each one it's drawn as, and asked for again when the options it reads change.

```duet
usingClient(
  stock<Json>(src: Http(url: "https://api.example.com/stock/{sku}", params: [Param(name: "sku", value: options.sku)])),
)

Build(If(condition: imports.stock.loading, then: Spinner(), else: Text(child: "In stock: ${stock.count}")))
```

## Options

| Option | Takes |
| --- | --- |
| `name<Type>() / name<Type[]>()` | data: required, label |
| `name: String(...)` | label, maxLength, default |
| `name: Number(...)` | label, min, max, step, default |
| `name: Bool(...)` | label, default |
| `name: Color(...)` | label, default, allowCustom |
| `name: Enum(...)` | label, values, default |
| `name: Slot(...)` | another component placed in this one: label, kind, default |
| `name: Action(...)` | something a placement runs (onTap): label |

## Variants

One layout is `Build(...)`. Several are `Variants(...)`, each with an id and, if it needs them, its own options:

```duet
Variants(
  default: Variant(label: "Default", Build(
    Column(children: [Text(child: options.title)])
  )),
  compact: Variant(label: "Compact", options: Options(dense: Bool(default: true)), Build(
    Row(children: [Text(child: options.title)])
  )),
)
```

A placement picks one with `DishCard(variant: "compact")`. `defaultVariant:` in the header says which one it gets otherwise.
