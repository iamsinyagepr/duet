# Duet

A small, readable language for interfaces. Write a page once in `.duet`, then
compile it to a server-rendered React website, a Flutter app, or both.

```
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

```sh
npm create @upskale/duet@latest my-app
cd my-app
npm install
npx duet dev
```

| Command | Does |
|---|---|
| `duet new <name> [--template site\|app\|store\|<slug>]` | start a project |
| `duet check` | check every `.duet`, as `file:line:col: severity: message` |
| `duet build [--target web\|flutter]` | compile to `dist/web` (React) or `dist/flutter` |
| `duet dev` | serve the website, rebuilding as you save |
| `duet studio [--yes] [--web]` | open the project in [Duet Studio](studio/), installing it first if you say so (Windows; elsewhere, or with `--web`, its web app) |
| `duet migrate` | `.cdsl` → `.duet`, or an Upskale Studio export into a folder |
| `duet lsp` | the language server, for editors |

Docs: <https://duet.upskalelabs.dev>. The VS Code extension is in
[editors/vscode](editors/vscode).

Start from an Upskale Studio storefront with
`duet new my-bakery --template maison-crumb`. Browse all 25 templates at
<https://duet.upskalelabs.dev/templates>. Until you set
`providers.upskale.api` in `duet.json`, their `Tenant` data comes from the
sandbox, a sample business's stores and menu (`DUET_SANDBOX_URL` points it
elsewhere).

Duet was CDSL, the language [Upskale Studio](https://upskalelabs.dev) is
written in, and Studio still runs on it. [PLAN.md](PLAN.md) covers how it
got here and what's next.

### Formerly Flux

Duet was called Flux until 0.2 (`@upskale/flux`, `flux.json`, `.flx`). A
Flux project still checks and builds as it is; `duet migrate` renames its
files (`.flx` → `.duet`, `flux.json` → `duet.json`, `.flux/` → `.duet/`).

## Developing

```sh
go test ./...                  # includes the 360 golden cases
go run ./cmd/duet check        # in a project
node scripts/release.mjs 0.1.0 # every platform's binary and npm package, in release/
```

## License

[MIT](LICENSE)
