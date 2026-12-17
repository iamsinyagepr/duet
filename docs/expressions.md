---
path: /docs/expressions
nav: "Expressions"
group: "Language"
title: "Expressions | Duet"
description: "Values, interpolation, conditions, lists and actions."
order: 7
---

# Expressions

| Write | For |
| --- | --- |
| `"Hello"` | text |
| `"${dish.name} · ${store.city}"` | text with values in it |
| `12, 0.5, true, null` | numbers, true or false, nothing |
| `[a, b, c]` | a list |
| `state.count + 1` | arithmetic: + - \* / % |
| `a == b, a != b, a < b` | comparison |
| `a && b, a \|\| b, !a, a ?? b` | logic, and a fallback for null |
| `open ? "Close" : "Open"` | a condition |
| `items[0], items[0].name, last(orders).total` | an item of a list, and a field of what a call gives |
| `{ name: "Tea", qty: 2 }` | a record |
| `row => row.qty * 2` | a function of each item, for map, filter, find, any, all, groupBy, sort, sum and unique |
| `Space.md, Color.primary` | a design token |

## Lists and conditions

```duet
ForEach(items: stores, as: "store", child: Text(child: store.name), empty: Text(child: "No stores yet."))

If(condition: state.open, then: Text(child: "Open"), else: Text(child: "Closed"))
```

## Functions

Functions are lower case, their arguments in order: text (`replace`, `split`, `trim`, `padStart`…), numbers (`formatNumber`, `percent`, `round`…), lists (`map`, `filter`, `sort`, `sum`, `groupBy`, `unique`…) and dates (`now`, `today`, `formatDate`, `addDays`, `daysBetween`, `timeAgo`). Dates are ISO text. The [reference](/docs/reference) has each, with an example.

```duet
Text(child: formatDate(order.created_at, "EEE d MMM, HH:mm"))
Text(child: join(map(cart.items, line => line.name), ", "))
ForEach(items: sort(products, "price_cents", true), as: "product", child: Text(child: product.name))
```

## Actions

What a tap does is an action: `Navigate(to:)`, `SetState(state:, value:)`, `Toggle(state:)`, `ShowMessage(message:)`, `ScrollTo(id:)`, `SubmitForm(form:)` and more. Run several with `Actions(actions: [...])`. The [reference](/docs/reference) lists them all.

Beyond the page: `OpenUrl(url:)` (a web page, `mailto:`, `tel:`), `CopyText(text:)`, `Share(url:)` and `Delay(seconds:, action:)`. A `Box` also has `onLongPress`, `onHover` and `onAppear`; a `ScrollView` `onScrollEnd`; a `TextField` `onFocus` and `onBlur`. `Every(seconds:, onTick:)` and `Shortcut(key:, onPress:)` run while they're on screen, and a state with `saved: true` is kept between visits.

```duet
Every(seconds: 30, onTick: Refetch(data: "orders"))
ScrollView(onScrollEnd: LoadMore(data: "posts"), child: PostList(posts: posts))
Shortcut(key: "ctrl+k", onPress: Navigate(to: "/search"))
State(theme: String(default: "light", saved: true))
```

## Light and dark

```duet
Button(label: isDarkMode() ? "Light mode" : "Dark mode", onTap: ToggleDarkMode())
```
