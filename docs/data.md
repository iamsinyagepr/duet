---
path: /docs/data
nav: "Data"
group: "Language"
title: "Data | Duet"
description: "Typed data from any API: usingServer, usingClient, Http(...) and providers."
order: 4
---

# Data

A page says what it reads, what type it is and where it comes from. Nothing is read without being declared: a name the page didn't import is an error that says which import to add.

```duet
usingServer(
  stores<Store[]>(src: Tenant.stores(city: query.city)),
  weather<Json>(src: Http(url: "https://api.example.com/w?city={city}", params: [Param(name: "city", value: query.city)]), select: "data"),
)
```

## An entry

Each entry is `name<Type>(src: …)`:

- The name is how the page reads it: `stores.length`, `weather.temp`.
- The type is what it is. For another API it's what the page reads it as: one of the provider's types, or `Json` for any shape. `Type[]` is a list of them.
- `select: "results.0"` keeps one part of the answer.

## Where a parameter comes from

| Write | For |
| --- | --- |
| `route.x` | a `$x` in the page's path |
| `query.x` | `?x=` in the address (declared with the route's `search`) |
| `dish.store_id` | a field of an entry above it |
| `"en"`, `20` | a value |

## Server or client

`usingServer` data is fetched by the website's server before the page is sent, so the page arrives with it, and its head (`seo`) can read it. `usingClient` data is fetched by the browser once the page is showing: use it for anything about the signed-in visitor, which only the browser can ask for. A server entry can't read a client one, because the server fetches first. The Flutter app fetches both when the page opens.

## Kept up to date

A `usingClient` entry is fetched once, when the page shows it. To keep it current, either:

- `poll: 30`: ask again every 30 seconds (5 to 86400) while the page is open. Works for any API.
- `live: true`: follow the tenant API's event stream for it, and ask again the moment it changes.

```duet title="pages/tracking.duet"
Page(name: "Tracking", route: Route(path: "/orders/$orderId"))

usingClient(
  order<Order>(src: Tenant.order(id: route.orderId), live: true),
)

Build(
  Text(child: order.status)
)
```

`live` is for the tenant data the API streams:

| Data | Changes when | Who can follow it |
|---|---|---|
| `Tenant.order(id:)` | its status changes | the customer whose order it is |
| `Tenant.menu(store:)` | a price, a product or a category is edited, or something sells out | the store's staff, signed in |

The stream only says that something changed; the page then asks for the data again, so it always shows what the API says now. If the connection drops, it reconnects and asks again. If the visitor isn't allowed to follow it, the data stays as it was fetched, only not live. `live` and `poll` don't go together.

## Only what the page reads

On a website, each server entry goes to the browser with only the fields the page reads. A list of stores shown by name sends names, and the rest of each record never leaves the server.

## Another API

```duet
usingServer(
  stock<Json>(src: Http(url: "https://stock.example.com/{sku}", secret: "STOCK_KEY", params: [Param(name: "sku", value: query.sku)])),
)
```

`Http` takes an https address with `{placeholders}`, filled from `params`. `secret` names one of the project's secrets, kept in its `.env` (Secrets in the editor's menu; `.gitignore` keeps it off GitHub). It's sent as a bearer token (or in `header`) by the website's server only, and never reaches the browser. `duet dev` and `duet code` give the server a change to `.env` at once; Deploy sends them to Vercel or Cloudflare. Elsewhere, the website's server reads `SECRET_<NAME>` from its environment.

## Pages of a list

```duet
usingClient(
  posts<Json[]>(src: Http(url: "https://api.example.com/posts"), select: "items", pages: Pages(param: "page", size: 20)),
  notes<Json[]>(src: Http(url: "https://api.example.com/notes"), select: "data", pages: Pages(param: "cursor", next: "meta.next")),
)
```

`pages` fetches a `usingClient` list a page at a time, and `LoadMore(data: "posts")` adds the next page to its end. By number, `param` counts up from `start` (1) in the query until a page has fewer than `size` items. By cursor, each next page is asked with the answer's value at `next` until there is none. `imports.posts.more` says whether there's another page, and `imports.posts.loadingMore` whether one is coming.
