---
path: /docs
nav: "Introduction"
group: "Start"
title: "Introduction | Duet"
description: "What Duet is, what it compiles to, and how a project is laid out."
order: 1
---

# Duet

Duet is a small language for interfaces. You write pages and components in `.duet` files, and the `duet` CLI checks them and compiles them to a React website, a Flutter app, or both.

```duet title="pages/home.duet"
Page(name: "Home", route: Route(path: "/"), seo: Seo(title: "Hello"))

State(
  count: Number(default: 0),
)

Build(
  Column(gap: Space.md, padding: Insets(x: 24, y: 48), children: [
    Text(child: "Hello from Duet", size: FontSize.display, weight: FontWeight.bold),
    Button(label: "Clicked ${state.count} times", onTap: SetState(state: "count", value: state.count + 1)),
  ])
)
```

## What it is for

- **Websites** rendered on the server, each page with its own head (title, description, image, structured data) and a sitemap.
- **Apps** in Flutter, for Android, iOS and the desktop, from the same pages.
- **Storefronts** on an Upskale business's API, through the [Upskale provider](/docs/providers).

## What it isn't

Duet isn't a general-purpose language. A page declares what it shows, the data it reads and what a tap does. There are no loops to write, no classes and no imports: `ForEach`, `If` and the built-in actions cover a screen, and anything beyond that belongs in the API the page reads.

## A project

```tree
my-app/
  duet.json              the project's settings
  pages/home.duet         a page: its file name is its id
  pages/about.duet
  components/Header.duet  a component of the project's own
  shell.duet              what every page is drawn inside (optional)
  packages/ui/            a Duet package it uses (duet add), committed with it
```

Next: [install the CLI and start one](/docs/getting-started).
