---
path: /docs/routes
nav: "Routes and SEO"
group: "Language"
title: "Routes and SEO | Duet"
description: "A page's route, its search params, and the head the website renders."
order: 5
---

# Routes and SEO

```duet
Page(name: "Stores", route: Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1))))
```

- `path` is where the page lives. Each `$param` in it is read as `route.param`.
- `search` declares its search params, `?city=` in its address. Each is a `String`, `Number` or `Bool` with an optional default. A `query.x` the route doesn't declare is a mistake, and one the address leaves out is its default.
- `Navigate(to: "/stores", search: Search(city: state.city, page: 2))` opens it with them.

A page's id is its file name: `pages/stores.duet` is `stores`. Without a route, a page is at `/<id>`, and `home` is at `/`.

## SEO

```duet
seo: Seo(title: "${dish.name} | ${store.name}", description: dish.description, image: dish.image_url, schema: Schema.product(of: dish))
```

- `title`, `description` and `image` are expressions over the page's server data.
- `schema` adds schema.org structured data: `Schema.product(of:)` or `Schema.restaurant(of:)`.
- `sitemap: false` leaves the page out of `sitemap.xml`. A page with `$params` is at many addresses, so it's never listed.
- `index: false` asks search engines not to index it, and leaves it out of the sitemap too.
- The website has a `sitemap.xml` once it knows its address: `"site": { "url": "https://…" }` in `duet.json`. Without one it has only a `robots.txt`.
