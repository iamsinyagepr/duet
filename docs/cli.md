---
path: /docs/cli
nav: "The CLI"
group: "Tools"
title: "The CLI | Duet"
description: "duet new, check, fmt, test, build, dev, migrate and lsp."
order: 10
---

# The CLI

Every command finds its project by walking up from the current folder to the nearest `duet.json`.

| Command | Does |
| --- | --- |
| `duet new <name> [--template site\|app\|store\|<slug>]` | Starts a project from a built-in starter or one of 25 Duet Studio storefront templates. npm create @upskale/duet runs this. |
| `duet check` | Parses and checks every .duet file in the project and prints file:line:col: severity: message. Exits 1 on errors. |
| `duet test` | Runs tests/\*.duet: each a Tests(name: Expect(value: …, equals: …, given: { … })) worked out with lib.duet in scope; given adds names (state, data). Expect(draws: Frame(title: "Menu"), shows: \["TOP Menu"\], hides: …) draws a widget or component and checks the words it shows. Prints each check, exits 1 if any fails. |
| `duet fmt` | Lays every .duet file out one way: a group on one line when it fits in 100 columns, else an entry per line; comments kept. --check only lists the files that would change (exit 1 if any), for CI. It never writes a file whose meaning would change. |
| `duet build [--target web\|flutter] [--out dir]` | Compiles the project. The default target is web for a project with pages, flutter for a single main.duet. |
| `duet dev [--port 5173] [--no-editor]` | Builds the website into .duet/web, installs its packages, serves it with the editor over it (press E on the page), and rebuilds as you save. In the editor, C opens the code (Studio's code editor, with completion and checks) and K opens Claude: your own Claude Code, run in the project's folder, with duet check after each of its edits. |
| `duet migrate [dir]` | Renames .cdsl files to .duet. |
| `duet migrate <file>.upskale.json` | Lays out a project exported from Duet Studio as a Duet project. |
| `duet add <folder \| github.com/owner/repo[@version]>` | Uses a Duet package: copies its components, lib, types and custom widgets into packages/<name>, adds it to duet.json's use and pins it in duet.lock. Commit both with the project. |
| `duet install [--update]` | Puts back every package duet.json uses, as duet.lock pins it (its commit, checked against its content), and removes the ones it no longer uses. A package from a folder is copied again each time. --update fetches each from its source again and pins that. |
| `duet remove <package>` | Stops using a package: its folder, its use entry and its pin go. |
| `duet lsp` | The language server, over stdio, for editors. |
| `duet version` | The CLI's version, and the compiler's. |

Browse the [storefront template gallery](/templates). For example, `duet new my-bakery --template maison-crumb` creates the Maison Crumb project. Storefront templates start on sample data; set `providers.upskale.api` in `duet.json` to connect a business.

## duet.json

```json
{
  "name": "my-shop",
  "description": "Our storefront",
  "entry": "home",
  "theme": { "colors": { "primary": "#0f766e" } },
  "transitions": { "cart": "slideUp" },
  "site": { "url": "https://shop.example.com" },
  "providers": { "upskale": { "api": "https://api.example.com" } }
}
```

| Field | Is |
| --- | --- |
| `name` | the project's name; its folder's by default |
| `entry` | the page the app opens on, by id; home, or else the first page |
| `theme` | colours, fonts, sizes, the icon library, the page transition and the breakpoints (tablet, desktop) |
| `transitions` | pages' own transitions, by page id |
| `site` | the website's address, head and structured data |
| `providers` | data sources beyond Http (see Providers) |
| `packages` | the npm and pub packages the project's custom widgets need, by name and version |
| `use` | the Duet packages it uses, by name: where each comes from (a folder, or a git address with @version) |
| `package` | this project's name and version as a package other projects can use |

## In CI

```sh
$ npx duet fmt --check && npx duet check && npx duet test && npx duet build --target web
```
