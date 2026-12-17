---
path: /docs/language
nav: "Files and blocks"
group: "Language"
title: "Files and blocks | Duet"
description: "A .duet file: its header, then usingServer, usingClient, State, Let, Parts and Build."
order: 3
---

# Files and blocks

A `.duet` file is a header, then the blocks it needs, in this order, with no commas between them. A page starts with `Page(...)` and a component with `Component(...)`.

```duet title="pages/dish.duet"
Page(name: "Dish", route: Route(path: "/dishes/$dish"), seo: Seo(title: "${dish.name}"))

usingServer(
  dish<Product>(src: Tenant.product(id: route.dish)),
)

usingClient(
  cart<Cart>(src: Client.cart()),
)

State(
  quantity: Number(default: 1),
  notes: String(default: ""),
)

Parts(
  price: Text(child: formatMoney(dish.display_price_cents), weight: FontWeight.bold),
)

Build(
  Column(gap: Space.md, children: [
    Text(child: dish.name, size: FontSize.xl),
    Use(part: "price"),
    Text(child: "${cart.count} in your cart"),
  ])
)
```

| Block | Holds | Required |
| --- | --- | --- |
| `Page(...)` | `name`, `route` and `seo` | yes |
| `usingServer(...)` | data the website fetches on its server and renders into the page; the head can read it | no |
| `usingClient(...)` | data the browser fetches once the page is showing | no |
| `State(...)` | the page's own state | no |
| `Let(...)` | named values worked out from the rest | no |
| `Parts(...)` | named pieces of layout, placed with `Use(part: "…")` | no |
| `Build(...)` | the one widget the page draws | yes |

## State

Each entry is `name: Type(default: …)`, with type `String`, `Number`, `Bool`, `List` or `Record`. It's read as `state.quantity` and set with an action:

```duet
Button(label: "More", onTap: SetState(state: "quantity", value: state.quantity + 1))
```

A `List` changes with `Append(state:, value:)`, `RemoveAt(state:, index:)` and `Update(state:, index:, value:)`; a `Record`'s field with `Update(state:, field:, value:)`.

```duet
State(
  rows: List(default: []),
  draft: Record(default: { title: "", done: false }),
)

Button(label: "Add tea", onTap: Append(state: "rows", value: { name: "Tea", qty: 1 }))
```

## Let

`Let(...)` names values worked out from the data, state, options and the `Let` values before it. Each is read by its name, and worked out again when what it reads changes.

```duet
Let(
  total: sum(state.rows, row => row.qty),
  summary: "${total} in all",
)
```

## Parts

A part is a piece of layout with a name, for something a page draws in more than one place or wants out of the way of the main tree. `Use(part: "price")` places it.

## Across the project

`lib.duet`, beside `pages/`, is a `Let(...)` block every page and component can read: the project's own values and functions. A component with an `Outlet()` is a layout: placed with `child:`, it draws that content there. A page at `Route(path: "*")` opens for any address no other page has, and `Redirect(to:, when:)` lets a page send a visitor elsewhere.

```duet
// lib.duet
Let(
  vat: 0.15,
  withVat: cents => cents * (1 + vat),
)

// pages/account.duet
Build(CafeLayout(child: Column(children: [
  Redirect(to: "/sign-in", when: !session.signed_in),
  Text(child: formatMoney(withVat(1200))),
])))
```

## Packages

A package is a Duet project another one uses: its components, its `lib.duet` lets, its `types.duet` types and its `custom/` widgets, with the npm and pub packages they need. Give its `duet.json` a `package` name, and any project can `duet add` it from a folder or a git repository. In `duet dev` and `duet code`, the editor's Packages button does the same with a click: it lists the official packages and the project's own, and installs, updates (to the newest version tag) and uninstalls them. Nothing is added to a project until it's installed. Its files are copied into `packages/<name>/` and committed with the project, so a build, Duet Studio and a teammate all read the same ones; `duet.lock` pins the commit and the content.

```duet
// ui/duet.json: the package
{ "name": "Shop UI", "package": { "name": "shop-ui", "version": "0.1.0" } }

$ duet add github.com/acme/shop-ui@v0.1.0   // or a folder: duet add ../shop-ui

// pages/home.duet: its components and lets, as if they were the project's
Build(MenuCard(title: "Pizza"))
```

A package's names sit beside the project's own, in one set: a component, a let, a type or a custom widget with the same name in two places is an error that says where each comes from, and so are two versions of one npm or pub package. A package's files are read-only here: change them in the package's own project, then run `duet install --update`.

### Triggers and actions

A package can also bring triggers (something that happens: a notification arrives, the map moves, the phone comes back online) and actions (something a page asks it to do). A page reacts to a trigger with `On`, which listens while it's on screen (put it in the layout component every page is placed in, the one with an `Outlet()`, to listen on every page), and runs a package's action like a built-in one:

```duet
On(trigger: Notifications.message, do: ShowMessage(message: event.title))

Button(label: "Turn on order updates", onTap: Notifications.enable(
  onDone: ShowMessage(message: "You'll hear about your orders"),
  onError: ShowMessage(message: event.error),
))
```

A package's name in pages is its own, capitalised (`google-maps` is `GoogleMaps`). `event` holds what the trigger sends, or what the action gives back to `onDone`; `onError` gets `event.error`, and without one the failure is shown as a message. The package declares them in its `duet.json`, each param's and field's type `string`, `number`, `boolean` or `json`, a `!` after a param it needs:

```json
"package": {
  "name": "ticker",
  "version": "0.1.0",
  "triggers": {
    "tick": { "description": "Every so many seconds.", "params": { "seconds!": "number" }, "event": { "count": "number" } }
  },
  "actions": {
    "shout": { "description": "The text in capitals.", "params": { "text!": "string" }, "event": { "loud": "string" } }
  }
}
```

and carries them out in `custom/<Name>.tsx` for the website and `custom/<Name>.dart` for the apps (`custom/Ticker.tsx`, `custom/Ticker.dart`). A trigger is given `fire`, its params and a context, and returns how to stop; an action is given its params and the context, and returns its event (or a promise or future of it). The context calls the tenant API as the customer (`request(method, path, body)`, signing them in as a guest if they haven't) and shows a message (`notice`).

```tsx
// custom/Ticker.tsx
export const triggers = {
  tick(fire, params) {
    let count = 0;
    const timer = setInterval(() => fire({ count: ++count }), Number(params.seconds) * 1000);
    return () => clearInterval(timer);
  },
};
export const actions = {
  async shout(params) {
    return { loud: String(params.text).toUpperCase() };
  },
};
```

```dart
// custom/Ticker.dart
import 'dart:async';
import '../studio_runtime.dart';

class Ticker {
  static final Map<String, StudioTrigger> triggers = {
    'tick': (fire, params, context) {
      var count = 0;
      final timer = Timer.periodic(Duration(seconds: (params['seconds'] as num).round()), (_) => fire({'count': ++count}));
      return timer.cancel;
    },
  };
  static final Map<String, StudioPackageAction> actions = {
    'shout': (params, context) => {'loud': params['text'].toString().toUpperCase()},
  };
}
```

A package that needs setting up (its own Firebase project, a map key) asks for settings in its `duet.json`, and Packages shows a form for them. The project's values are kept in its `.env`, off GitHub, one a line (notifications' `apiKey` is `NOTIFICATIONS_API_KEY`), and the package's code reads them as `context.settings`. Values in `duet.json`'s `packageSettings`, where they used to be kept, still count, until the form saves them to `.env`. They are built into the website and the app, so they're only for values that can be public. A package's `public/` files are served at the website's root beside the project's own (a service worker), the project's winning on a clash.

```json
"settings": {
  "apiKey": { "label": "API key", "description": "Firebase console → Project settings.", "required": true, "order": 1 }
}
```

## Translations

`messages/<language>.json` say what `t("key")` shows in each language, with `{name}` placeholders and `zero`/`one`/`other` plural forms by `count`. A visitor sees their own language when there are messages in it; `SetLanguage(language:)` switches it, and `duet check` says which keys have no message.

```duet
Text(child: t("cart.items", { count: count(cart.items) }))
```

## Syntax

- Blocks are separated by whitespace or new lines, never commas. Entries inside a block are separated by commas, and a trailing one is fine.
- `// line` and `/* block */` comments go anywhere.
- Every argument is named: `Text(child: "Hi")`, never `Text("Hi")`.
