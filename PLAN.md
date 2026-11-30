# Duet: the plan

Duet is the language Upskale Studio is written in. Until now it was called
CDSL and lived inside two private repos. This plan takes it out into its own
open-source project, with its own name, file extension, website, CLI and
editor support. Upskale then becomes one user of Duet instead of its owner.

| | |
|---|---|
| Language | **Duet** (was CDSL) |
| Files | **`.duet`** (was `.cdsl`) |
| Repo | `github.com/iamsinyagepr/duet` (public), this directory |
| Go module | `github.com/iamsinyagepr/duet` |
| npm | **`@upskale/duet`** (the CLI), `@upskale/create-duet` (`npm create @upskale/duet`) |
| CLI | `duet` |
| License | MIT |
| Site | **duet.upskalelabs.dev**, from `site/` in this repo, on its own Vercel project |
| Compiler | **Go**, one native binary (the code that is `upskale-backend/internal/studio` today) |

## Status (2026-11-17)

**Done, and checked:**
- **Phase 1, the move.** The compiler is here as module
  `github.com/iamsinyagepr/duet`, copied as files without the backend's
  history and scanned for secrets (none found; the only key-like string is
  a test's fake one). All 360 golden cases pass. New in Go:
  `pagedata.FromSource`, a port of Studio's `readPageFields`. It reads a
  page's route, data and SEO from its own source, and matches Studio on all
  409 Page-form golden pages.
- **Phase 2, the rename.** CDSL became Duet and `.cdsl` became `.duet` in
  Studio (`upskaleapp`): the editor's text, Claude's brief and tools, the
  docs, the desktop app's session files (which still accept `.cdsl`, so an
  older session's files get cleared) and the generated code's headers. The
  TypeScript compiler regenerated the golden cases into this repo
  (`export-studio-compiler.mjs` and `export-web-runtime.mjs` now write
  here), and Go still matches them byte for byte. `CDSL.md` is now
  `DUET.md`.
- **Phase 3, the CLI.** `cmd/duet` provides `new` (templates `site`, `app` and
  `store`), `check`, `build --target web|flutter`, `dev` (watch, rebuild
  only what changed, Vite serving it), `migrate` (renames `.cdsl` files, or
  lays out a Studio `.upskale.json` export), `lsp` and `version`.
  `project/` reads `duet.json`, merging a partial theme over Studio's
  defaults, along with the `.duet` sources. The npm packages work the way
  esbuild's do (`npm/`, `scripts/release.mjs`): one launcher plus six platform
  packages, tested by installing the packed tarballs. CI and release
  workflows are in `.github/workflows`.
- **Phase 4, the site** (`site/`). It has a landing page and 14 docs pages,
  prerendered. The widget reference is generated from `registry/registry.json`,
  and every Duet sample on the site passes `duet check`. It builds, but
  isn't deployed: that's the owner's.
- **Phase 5.** The Upskale site's Studio pages say Duet and link to
  duet.upskalelabs.dev.
- **Phase 6, the VS Code extension** (`editors/vscode`). It has the grammar,
  language configuration, snippets, `duet.json` schema, the language client
  for `duet lsp`, and commands. A packaged `.vsix` (3.5 MB, with `duet.exe`
  inside) builds, and a release workflow publishes per platform to the
  Marketplace and Open VSX.

- **The editor in `duet dev`** (`editor/`, 2026-11-18). Upskale Studio's context
  menu and properties panel run over the site `duet dev` serves: press E,
  click a widget to edit its properties, or right-click for the menu. Each
  edit rewrites the widget's `.duet` file. The editors are Studio's own code,
  synced from upskaleapp by `editor/scripts/sync-from-studio.mjs` (88
  files, with Studio's console API and desktop bridge replaced by stand-ins),
  and built into `cmd/duet/overlay/overlay.js`, which is embedded in the
  binary. Dev builds mark each widget with its source position
  (`duet.WebOptions{Marks}`); shipped builds don't, and a test holds that.
  `duet dev`'s editing server listens on 127.0.0.1 only, and needs the
  session's token and the dev site's origin. It refuses a save to a file
  that changed on disk since the edit was made. Tested in Edge: select, a
  panel edit written to disk with the panel staying open, the menu,
  and no console errors. Next: the VS Code extension shows this page in
  a panel beside the code.

**Found and fixed on the way:** the generated website's `npm run dev`
always failed (`ssr.noExternal: true` made Vite's module runner evaluate
React's CommonJS). It now applies to `vite build` only. Builds were never
affected.

**Still to do:**
- Create `github.com/iamsinyagepr/duet` (public) and push, then tag
  `v0.1.0`. Add the `NPM_TOKEN`, `VSCE_PAT` and `OVSX_PAT` secrets, the
  `@upskale` npm scope, and the `upskale` Marketplace publisher.
- **`upskale-backend` switches to the module.** This needs the public repo
  first: `go get github.com/iamsinyagepr/duet@v0.1.0`, change the imports in
  `internal/server/studio.go` and `storefront_builds.go`
  (`studio.` → `duet.`), then delete `internal/studio`. Until then the
  backend's copy still writes "Edit the CDSL source" in generated headers,
  while Studio's preview writes "Duet". That's cosmetic, and the TypeScript
  compiler is the source of truth.
- **`duet fmt`**: port `formatter.ts`, with golden cases from it.
- **Internal names**: the Go package `cdsl`, Studio's `cdslString` and
  `CdslEditor`, and CSS classes still say cdsl. Renaming them is a
  mechanical pass that nobody sees, so it's left for its own change.
- **Language server**: go to definition, document symbols, folding and
  format on save (after `duet fmt`), plus richer hovers once the registry
  exports its descriptions.
- **Providers as a real boundary**: `Tenant.*` is still built into the
  checker rather than turned on by `duet.json`. The config shape is ready
  (`providers.upskale`), but the checker doesn't yet refuse `Tenant`
  without it.
- **Phase 7**, Studio on the Wasm build, is unchanged.

## Where things are today

Duet has two implementations, kept identical by golden tests:

- **Go**: `upskale-backend/internal/studio` (~11k lines). It has the parser
  and checker (`cdsl/`), the registry, page data, the Dart/Flutter compiler
  (`dart/`, `flutter/`) and the website compiler with its React runtime
  (`web/`). It imports nothing from the rest of the backend. Only
  `internal/server/studio.go` and `storefront_builds.go` call it, through
  `studio.Compile`, `CompileWeb`, `Validate`, `Project` and `Result`. It
  holds 360 golden cases in `testdata/golden`.
- **TypeScript**: `upskaleapp/src/lib/studio` (~10k lines of language code).
  It has the parser, language service (completion, hover, diagnostics),
  formatter, evaluator, registry and Dart compiler, all running in Studio's
  browser editor. `scripts/export-studio-compiler.mjs` writes the golden
  cases the Go tests check against.

Some of it is Upskale's own and gets in the way of a general-purpose
language:

- `Tenant.*` data sources (`Tenant.product(id:)`, `Tenant.history()`), with
  their types (`Store`, `Product`, `Order`, …) from the tenant API's schema;
- the storefront components and the storefront SDK (`flutter/sdk.json`,
  `web/runtime/src/studio/storefront.ts`);
- the compile entry points taking an Upskale `apiURL` and store ID.

## Shape of the open-source project

```
duet/
  cmd/duet/            the CLI (one binary)
  syntax/              lexer, parser, AST            (was cdsl/parser.go, ast.go)
  check/               the checker, diagnostics      (was cdsl/analysis.go, blocks.go, …)
  registry/            built-in widgets, functions, tokens
  format/              the formatter                 (new in Go: port of formatter.ts)
  lsp/                 language server               (new in Go: port of languageService.ts)
  data/                data sources: Http, plus providers
  providers/upskale/   the Tenant.* provider (Upskale's public tenant API)
  compile/flutter/     .duet → Flutter project        (was dart/, flutter/)
  compile/web/         .duet → React website          (was web/)
  runtime/             the Dart and web runtimes the output uses
  testdata/golden/     the parity cases
  npm/                 @upskale/duet and its per-platform binary packages
  create-duet/         npm create @upskale/duet
  editors/vscode/      the VS Code extension
  site/                duet.upskalelabs.dev
```

**Providers** are how Duet stays general and Upskale stays first-class.
Core Duet knows `Http(...)`. A provider adds a named source with its types,
and `duet.json` turns it on:

```json
{ "name": "my-shop", "targets": ["web", "flutter"], "providers": { "upskale": { "api": "https://api.example.com" } } }
```

With the `upskale` provider turned on, `Tenant.product(id:)` and its types
work exactly as they do in Studio today. Without it, the checker says
`Tenant` is unknown and suggests turning the provider on. The storefront
components belong to the same provider, so a plain Duet project doesn't ship
them.

## The CLI

Install it the way people install React tooling:

```sh
npm create @upskale/duet@latest my-app     # scaffold a project
npm install -D @upskale/duet               # or: npm i -g @upskale/duet
go install github.com/iamsinyagepr/duet/cmd/duet@latest   # Go users
```

The npm package works like esbuild's. `@upskale/duet` is a small JS shim,
and `optionalDependencies` pull in the one native binary that fits the
machine: `@upskale/duet-win32-x64`, `-darwin-arm64`, `-darwin-x64`,
`-linux-x64` and `-linux-arm64`. Nothing compiles on install, and Go isn't
needed. A GitHub release also attaches the bare binaries. Scoop and Homebrew
come later.

| Command | Does |
|---|---|
| `duet new <name> [--template app\|site\|store\|<slug>]` | scaffold from a built-in or storefront template |
| `duet check` | parse and check every `.duet`, with diagnostics as `file:line:col` |
| `duet fmt [--check]` | format in place, or fail CI when files aren't formatted |
| `duet build --target web\|flutter` | compile to `dist/web` (a React site) or `dist/flutter` (a Flutter project) |
| `duet dev` | watch, rebuild and serve the web target with live reload |
| `duet lsp` | the language server, over stdio (the VS Code extension uses it) |
| `duet migrate` | rename `.cdsl` → `.duet` and rewrite old syntax |
| `duet version` | the compiler version, which is stamped into every build |

A project:

```
my-app/
  duet.json
  pages/home.duet
  components/Header.duet
  shell.duet
```

## Phases

Each phase ends with something working and committed. No phase leaves Studio
or the storefront builds broken.

### Phase 0: repo and identity (this commit)
- [x] This directory, `LICENSE` (MIT), `README.md` and this plan.
- [ ] Create `github.com/iamsinyagepr/duet` (public) and push it. **Needs
      your go-ahead: it's public from the first push.**
- [ ] Claim the `@upskale` npm scope and add the `duet.upskalelabs.dev`
      DNS record.

### Phase 1: move the Go compiler out
- Copy `upskale-backend/internal/studio` here as fresh files with no backend
  history (that history may name tenants, URLs or secrets). Change the
  module path. Rename the `cdsl` package to `syntax`/`check`.
- Bring the golden cases with it. `upskaleapp/scripts/export-studio-compiler.mjs`
  now writes them into `duet/testdata/golden`.
- Remove the Upskale-specific parameters from the compile API: replace
  `apiURL`/`storeID` with provider config. The `Tenant.*` resolution moves
  to `providers/upskale`.
- Scan the code for secrets and internal URLs before going public
  (gitleaks, plus a manual read of `testdata`).
- `upskale-backend` requires `github.com/iamsinyagepr/duet` and deletes
  `internal/studio`. The `internal/server` changes are import paths plus
  turning on the `upskale` provider. Done when the golden tests pass in both
  repos and a storefront build gives byte-identical output before and after.

### Phase 2: rename CDSL → Duet, `.cdsl` → `.duet`
- Rename the language everywhere: identifiers, messages, docs, `CDSL.md` →
  the Duet language reference.
- Studio (`upskaleapp`): file names become `pages/<id>.duet`,
  `components/<Name>.duet`, `shell.duet` and `main.duet`. A saved project
  with `.cdsl` paths is renamed as it opens, the way `storeRoutes.ts` moves
  store pages. The desktop CLI (`upskale-studio.mjs`) and Studio's MCP tools
  accept both extensions for one release, then only `.duet`.
- Update `StudioDocs.tsx`, the registry's descriptions and Claude's brief in
  the same change (see "Document CDSL changes").
- Check the syntax for anything that only made sense under the old name.
- The TypeScript implementation stays in `upskaleapp` for now, because
  Studio's editor needs it in the browser. Golden parity keeps it identical
  to the Go one. Phase 7 replaces it.

### Phase 3: the CLI
- `cmd/duet`: `check`, `fmt`, `build`, `dev`, `new`, `migrate`, `version`.
- Port the formatter from `formatter.ts` to Go, with golden cases from the
  TS one so `duet fmt` and Studio's formatter agree byte for byte.
- `duet.json`: its schema, published for editors.
- The templates `create-duet` offers: `app` (Flutter), `site` (web) and
  `store` (with the `upskale` provider).
- The release workflow: tag `v*`, then GoReleaser cross-compiles five
  binaries, attaches them to the GitHub release and publishes the six npm
  packages with provenance.
- Done when `npm create @upskale/duet@latest demo && cd demo && npx duet dev`
  works on a clean Windows, macOS and Linux machine.

### Phase 4: the site, duet.upskalelabs.dev
A Vite + React site in `site/`, prerendered like the Upskale site. It uses
Duet's own visual identity, derived from Upskale's tokens but not
Upskale-branded. One `tokens.css` is its single source for colours and type.
- **Landing**: what Duet is in one line, a side-by-side `.duet` and its
  rendered output, the install command, and the three things that set it
  apart (one source compiles to a website and a Flutter app; a checker that
  says what's wrong and where; typed data from any API). Then links to the
  docs and GitHub, and "Used by Upskale Studio".
- **Docs**: Getting started; the language (from `CDSL.md`: files, pages,
  components, data, state, parts, build, expressions); the widget and
  function reference, generated from the registry so it can't drift; the
  CLI; targets (web, Flutter); providers (Http, Upskale, writing one);
  editor setup; contributing.
- **Playground** (later): the Go compiler built to WebAssembly, in the
  browser, like the Studio playground on the Upskale site.

### Phase 5: the Upskale site lets go
- `docs.studio.tsx`, `products.studio.tsx`, `products.index.tsx` and
  `StudioPlayground.tsx` say "written in **Duet**" and link to
  duet.upskalelabs.dev for the language. The Upskale site stops documenting
  the language itself and only covers Studio.
- The `Welcome.cdsl` labels become `Welcome.duet`.

### Phase 6: the VS Code extension
In `editors/vscode`, published as `upskale.duet` to the VS Code Marketplace
and Open VSX (for Cursor, VSCodium and others).
- **Grammar**: a TextMate grammar for `.duet` (blocks, constructors, named
  arguments, `${…}` interpolation, tokens like `Space.md`, types in
  `name<Type>`) and `language-configuration.json` (brackets, comments,
  auto-close, folding).
- **Language server**: `duet lsp` in Go, ported from Studio's
  `languageService.ts`, `editorHover.ts`, `completionContext.ts` and
  `folding.ts`. It gives diagnostics as you type, completion (widgets,
  parameters, tokens, data fields from declared types), hover docs from the
  registry, format on save, go to definition (a `Use(part:)`, a component,
  a data entry), document symbols and folding.
- **Binary**: the extension ships per-platform builds (`vsce --target`),
  each with its `duet` binary inside. If the project has a `duet` in
  `node_modules`, the extension uses that instead, so the editor and the
  build always agree.
- **Commands**: Duet: Build, Duet: Preview (`duet dev` in a webview), Duet:
  Migrate from CDSL.
- **Snippets** for `Page`, `Component`, `usingServer` and `State`.
- **Release**: a tag `vscode-v*` triggers CI, which publishes with
  `VSCE_PAT` and `OVSX_PAT`.
- Done when a `.duet` file opened in VS Code gets highlighting, the same
  diagnostics `duet check` gives, completion and format on save.

### Phase 7: Studio on Duet
- Build the Go compiler to WebAssembly and make it an npm package
  (`@upskale/duet-wasm`). Studio's browser editor moves to it piece by
  piece (checker, then formatter, then language service), each step
  covered by the golden cases. Once nothing in `upskaleapp/src/lib/studio`
  duplicates Duet, the TypeScript copy is deleted and Duet has one
  implementation.
- If the Wasm build turns out too heavy for the browser (size, start-up
  time), keep the TypeScript copy and keep parity through the published
  golden cases. Decide after measuring, not before.

### Phase 8: a general-purpose language
Duet draws screens well, but an app's logic, data flow and interaction each
need a built-in made for it, and the built-ins are a storefront's. Phase 8
closes the gaps a review of the language found (2026-11-21), so a Duet app
needn't be a shop.

**Every feature lands in all of these, or it isn't done:** Studio's
registry, checker and preview; Studio's Flutter compiler and runtime; the
export to this repo (`registry.json`, the Dart runtime, the golden cases,
byte for byte); the Go checker, Flutter emitter and website emitter with
its React runtime; and the docs (`DUET.md`, the site's reference). Until
Phase 7 makes Go the one implementation, each feature is written twice:
doing Phase 7 first would halve Phase 8.

In order:

1. **Writing to a backend.** A `Request` action: `url` (https, with
   `{placeholders}` filled by `params`, as `Http`), `method`
   (`Method.post` by default; get, put, patch, delete), `body` (a list of
   `Param`, or any value such as `form.values`, sent as JSON), `secret` and
   `header` (as `Http`), `onSuccess` (`event.value` is the answer) and
   `onError` (`event.error`, `event.status`). A website sends it through
   its own server (`/studio-request/<page>/<n>`): the address and any
   secret stay there, and there's no CORS. The apps call that same
   endpoint, as they do `/studio-data` for imports with secrets. Studio's
   preview doesn't send it: it says what would be sent. `Form(onSubmit:
   Request(…, body: form.values))` is a form that submits.
   **Done (2026-11-22):** in Studio's registry, checker (`event.value` read
   as `json`, `event.error`, `event.status`), preview and Flutter compiler and
   runtime; exported, with the Go Flutter emitter matching byte for byte
   (golden cases `usage-request`, `corpus-market-contact-form`); the website
   emitter, runtime and `/studio-request` route (`web/requests.go`); and
   `DUET.md`. Checked end to end on a website (success, a 422 with the API's
   message, a PUT, a secret sent by the server and in none of the 176 files
   the browser loaded) and with `flutter analyze` on an app that sends them.
   Fixed on the way: a `Form`'s `onSubmit` reads `form.values` on the
   website too (it read nothing there before).
2. **Data states.** Each import has `.loading`, `.error` and `.empty`; a
   server import that fails no longer fails the page (it reads as empty,
   with `.error` set). `Refetch(data: "name")` asks again; `poll:` on a
   `usingClient` entry; `LoadMore` and paging for lists; `ForEach` past 100
   items, drawn lazily.
   **Done (2026-11-22):** the states, read as `imports.<name>.loading`,
   `.error`, `.empty` (a root of its own, so a record's own `error` field
   never clashes; `imports` is reserved), and `Refetch`, in Studio's checker
   (type `ImportStatus`), preview and Flutter compiler and runtime, the Go
   checker and both emitters (golden `usage-refetch`), and the website
   (`rt.settled`, `rt.queryStatus`). A failed server import no longer fails
   the page, and an empty `providers.upskale.api` no longer crashes a
   template. Checked on a website (a 422 import read as "The data source
   answered 422.", a browser import loading then loaded around a Refetch
   that asked again) and with `flutter analyze`. `Http` imports, like
   `Request`, may be http to localhost while developing.
   **Done since:** `poll:` on a `usingClient` entry (seconds, 5 to 86400:
   TanStack's `refetchInterval` on the website, a timer per import in the
   apps; golden `pagedata-market-green-basket`), and `ForEach` up to 1000
   items, the website drawing a hundred at a time as the list's end comes
   near and the apps building past-100 lists' items as they scroll near
   (`StudioLazyItem`). Both checked on a website.
   And paging: `pages: Pages(param:, start:, size:, next:)` on a
   `usingClient` Http entry (by number, `?page=` counting up until a page
   comes back short or empty; by cursor, `next` a path into the answer),
   `LoadMore(data:)`, and `imports.<name>.more`/`.loadingMore`. One rule in
   Studio's preview (`previewImports.ts`, pages so far from its cache), the
   apps (`StudioPages`, `_StudioPageDataState.loadMore`) and the website
   (`useInfiniteQuery` over the server function, which sends a page as
   `{ items, next }`, as `/studio-data` does for an app's import sent with a
   secret). Goldens `usage-pages`, `usage-loadmore`; `flutter analyze`;
   checked on a website (10, 20, 25 posts by number; 3, 7 notes by cursor;
   each ending). Upskale's own API has no paged answer yet, so Tenant
   sources don't page. Fixed on the way: Studio's type check (`npm run
   typecheck`; `tsc -p .` checks nothing here) had four errors from earlier
   steps, and `Json[]` is a declared type in both checkers.
3. **Values and logic.** A `Let(...)` block of named, computed values;
   `x => …` functions for lists: `map`, `filter`, `find`, `any`, `all`,
   `sort`, `sum`, `groupBy`, `unique`; reading on after an index
   (`items[0].name`); record literals (`{ name: "A", qty: 2 }`); `List` and
   record state, with `Append`, `RemoveAt` and `Update`; dates (`now()`,
   `formatDate`, `addDays`, `daysBetween`), numbers (`formatNumber`,
   `percent`) and strings (`replace`, `split`, `trim`, `startsWith`,
   `endsWith`, `padStart`).
   **Done (2026-11-22):** all of it, in Studio (registry, checker, preview,
   Flutter compiler and runtime), the Go checker and both emitters, and the
   website runtime. The functions are one file in Studio
   (`duetFunctions.ts`) and the website (`web/runtime/src/studio/functions.ts`)
   and `studioLibraryFunction` in Dart, checked to agree on 38 cases; dates
   are ISO text. Arguments after the required ones can be left out (`a?`
   in the registry). `x => …` takes the place of a field in `map`,
   `filter`, `find`, `any`, `all`, `groupBy`, `sort`, `sum` and `unique`,
   its item typed as the list's; `.name` after a call or an index is an
   index by a text key, checked against the type. Records `{ … }`, and
   `List`/`Record` state with `Append`, `RemoveAt` and `Update`. `Let(...)`
   is a block; a let's value is compiled where its name is read. Golden
   cases `edge-library-functions`, `edge-members`, `edge-lambdas`,
   `edge-list-state`, `blocks-let` and their misused twins; each checked
   with `flutter analyze` and on a website (`duet dev`). Fixed on the way:
   a record a website's arrow function returns is parenthesised.
4. **Actions and events.** `Delay`, `Every` (a timer), `OpenUrl` (and
   `mailto:`, `tel:`), `CopyText`, `Share`; `onHover`, `onFocus`,
   `onLongPress`, `onAppear`, `onScrollEnd`; `Shortcut(key:, onPress:)`;
   saved state (`State(… saved: true)`, kept between visits); sign-in
   that isn't the shop's (an OAuth or session provider in `duet.json`).
   **Done (2026-11-22):** all but sign-in, in Studio, both compilers, the
   Dart runtime (`StudioEvents`, `StudioScrollEnd`, `StudioEvery`,
   `StudioShortcut`, `studioOpenUrl`, `studioCopyText`, `studioShare`,
   `studioLoadState`/`studioSaveState` in secure storage) and the website
   runtime (`rt.useSavedState` in localStorage, read after hydration). Box's
   `onLongPress`, `onHover`, `onAppear`; ScrollView's `onScrollEnd`;
   TextField's `onFocus`/`onBlur`; `Every` and `Shortcut` are widgets that
   draw nothing (the website passes Shortcut's `key` as `keys`: React keeps
   `key`). The apps have no share sheet without a plugin, so `Share`
   copies there and says so. Golden `edge-events-and-actions`, `flutter
   analyze`, and every one checked on a website (saved state across a
   reload). Studio's preview runs them all but doesn't keep saved state.
   Then sign-in that isn't the shop's: `duet.json`'s `providers.auth`
   (`signIn`, `me`, optional `signUp`, `signOut`, and where the answer
   keeps `token` and `user`). The same `SignIn`/`SignUp`/`SignOut` and
   `Client.session()` (now with `user`) go to the project's API, and
   `Http(…, auth: true)` is sent with the visitor's token. The website signs
   in through its own server (`/studio-auth/sign-in|sign-up|sign-out|me`,
   `web/account.go`), the token in an HttpOnly cookie, sent with `auth`
   imports by the data server function (and from an app's `Authorization`
   through `/studio-data`); the apps keep it in secure storage
   (`StudioAccount`, `StudioAccountScope`). `duet check` validates the
   addresses and wants `providers.auth` for `auth: true`. Golden
   `project-own-sign-in`; `flutter analyze`; checked on a website (a wrong
   password in the API's words, both imports there at once after signing
   in, a reload still signed in, signing out, the cookie hidden from
   script). Fixed on the way: the website runtime's own `useRouter`
   shadowed TanStack's, so `useStudio` emptied the router Navigate goes
   through, and Refetch never re-ran a page's loader; and a server import
   only a loader reads is now dropped before asking again
   (`ensureQueryData` kept it). Not yet: OAuth's redirect back (a state
   check is needed first), and the website's server render knowing who's
   signed in (it draws the page signed out, then as them).
5. **Widgets.** `Dialog`, `Tooltip`, `Menu` (a popover), `Accordion`,
   `Switch`, `RadioGroup`, `Slider`, `DatePicker`, `TimePicker`,
   `FileInput`, `Progress`, `Spinner`, `Skeleton`, `Table`, `Video`,
   `Audio`, `Markdown`, `Avatar`, `Link` (a real link), `Svg`, `Chart`;
   the whole Material icon set; `Tabs` past eight.
   **Done (2026-11-22):** all but `FileInput`, natively in all three
   renderers (Studio's preview, the website, Flutter) and both Dart
   compilers, each with a golden `usage-*` case checked with `flutter
   analyze` and on a website. `Progress`, `Spinner`, `Skeleton`, `Avatar`,
   `Link` (a real `<a>` on the website), `Tooltip`; `Switch` is a Checkbox
   drawn as a switch, `RadioGroup` a SelectField drawn as radios and
   `Slider` a number field (`type: "range"`), so each has state, forms and
   onChanged as they do; `DatePicker`/`TimePicker` became
   `InputType.date`/`InputType.time` on TextField (the platform's pickers;
   ISO text); `Dialog` (open by state, Escape/outside/close run onClose),
   `Menu` with `MenuItem`s, `Accordion`, `Table` (rows as lists, so
   `map(…, x => [...])` fills it), `Markdown` (one small reader in Studio,
   the website and Dart: headings, lists, bold, italic, code, links),
   `Chart` (bars or a line), and `Video`, `Audio`, `Svg`, which are Library
   files an app gets only when it draws them (`video_player`,
   `flutter_svg`). `MaterialIcons.<name>` takes any of the 2,103 icons
   Flutter and react-icons both have, by Flutter's name
   (`MaterialIcons.local_pizza`): the website imports just that glyph and
   Studio loads the set when one is drawn. Tabs had no real limit (the bar
   scrolls); only its description and the preview's `initial` said eight.
   Then `FileInput(name:, label:, accept:, maxSize:)`: its value a record
   `{ name, type, size, data }` (base64), in its form's values or a Record
   state, with one rule for what it takes (`fileProblem` in Studio's
   `formRuntime.ts`, the website's widgets, the apps' `studioFileProblem`):
   over `maxSize` MB (5, at most 10) it isn't read, and a type `accept`
   doesn't take is refused. The apps' picker is a Library file
   (`studio_library/files.dart`, `file_picker ^13.4.1`: `^10` can't
   share `win32` with `flutter_secure_storage`). `Request(multipart:
   true)` makes the website's server send the body as multipart/form-data,
   each file a file part, for the browser and the apps alike. Golden
   `usage-fileinput`; `flutter analyze`; checked on a website (required,
   too big, wrong type, a Record state, and a multipart upload arriving as
   a text field and a file part).
6. **Styling and motion.** `hover:`, `pressed:`, `focused:` and
   `disabled:` style overrides; the project's own tokens in `duet.json`
   (more colours, spaces and sizes); `Transition` (a change animates);
   breakpoints set in `duet.json`.
   **Done (2026-11-22):** a Box's `hover:`, `pressed:` and `focused:` take
   a `Style(...)` (background, border, shadow, radius, opacity, scale,
   rotate; pressed wins, then hover): one rewrite (`stateStyles.ts`,
   `cdsl/states.go`) folds them into conditionals on `#states` inside a
   wrapper that tracks them (`StudioStates`, `W.States`, `SourceStates`),
   so each renderer's Box code is unchanged. `transition:` (ms) animates
   every change (`AnimatedContainer`/`AnimatedOpacity` in the apps, a CSS
   transition on the website and in the preview). `duet.json`'s
   `breakpoints: { tablet, desktop }` move isTablet()/isDesktop() and
   Responsive's md/lg in all three (validated by both config checkers).
   The project's own colours, spaces, radii and sizes were already
   tokens. Goldens `edge-state-styles`, `breakpoints-market-bento-box`;
   checked with `flutter analyze` and on a website.
7. **Structure and extension.** Shared values and functions in `lib/`;
   components that fetch their own server data; layouts (`Layout` files
   with an `Outlet`), route guards and redirects, a not-found page; and a
   way out: `Custom(name:)` widgets the project writes itself (a React
   component for the website, a Dart widget for the apps, in `custom/`),
   with npm and pub packages in `duet.json`.
   **Started (2026-11-22):** functions of a page's or component's own: a
   `Let` whose value is `x => …` is called by its name (`withVat(price)`),
   checked (one value; a Let can't take a function's name), compiled as a
   closure called in place in both Dart compilers and on the website, and
   run in Studio's preview. Goldens `blocks-own-functions` and its misused
   twin; `flutter analyze`; checked on a website.
   Then: `lib.duet`, a `Let(...)` block checked once on its own (built-ins
   and its own names only) whose lets are in scope first in every page and
   component (`analyzeLib`/`AnalyzeLib`, `Context.Lib`; Studio's projects
   carry it as `libSource`, the CLI reads `lib.duet`); layouts, as a
   component with an `Outlet()` placed with `child:` (its content compiled
   in the caller's scope: a `child` field in the app's class, a `child`
   prop on the website); `Redirect(to:, when:)`, a page's guard, replacing
   the page; and a not-found page, `Route(path: "*")` (TanStack's `/$`
   catch-all on the website, the fallback route in the app, the preview's
   unknown addresses). Goldens `project-lib`, `project-layout`,
   `project-not-found`, `usage-redirect` and misused twins; `flutter
   analyze`; each checked on a website (the not-found page server-rendered,
   Back skipping a redirected page). Studio has no editor tab for
   `lib.duet` yet (its projects carry it; the file tree doesn't show it).
   And `Custom(name:, values:, onEvent:)`: the project's own React
   (`custom/<Name>.tsx`, copied to `src/custom/`) and Flutter
   (`custom/<Name>.dart`, to `lib/custom/<name>.dart`, replacing a
   stand-in both Dart compilers write so a project without it still
   builds), with `duet.json`'s `packages.npm`/`packages.pub` in
   package.json and pubspec.yaml; `duet dev` watches `custom/`. Golden
   `usage-custom`; checked on a website (values in, onEvent setting state)
   and a `duet build --target flutter` app with the project's own widget,
   lib, layout, not-found page and redirect passing `flutter analyze`.
   Then components' own data: a component's `usingClient` may fetch from
   `Tenant.…` (not the signed-in customer's) and `Http(...)`, its params
   reading its options (`options.sku`, param source `option`), checked by
   one reader (`readComponentData`/`pagedata.ReadComponentData`, which the
   Go checker reaches through `cdsl.ReadComponentData`, set as pagedata
   loads). Fetched where it's drawn, each instance its own and asked again
   when its options change: the apps wrap the component's build in
   `StudioPageData(page: "component:<Name>", options: …)`, whose data sits
   over the page's so a layout's child still reads the page's; the website
   asks through its server function (the import table has a
   `component:<Name>` entry; `/studio-data` serves it to the apps); Studio's
   preview through `ComponentData` and `usePreviewImports`. One import
   writer for both (`dartImports.ts`, `dart.StudioImport`). Goldens
   `project-component-data` and its misused twin; `flutter analyze`;
   checked on a website (two instances, an option changed, the child reading
   the page's session). A component's data isn't in the server's render:
   it's the browser's.
8. **The shop out of the core.** `Tenant.*`, `Client.*`, the commerce
   actions, `Route.menu`/`cart`/`checkout`, the shop's `Kind` values and
   `formatMoney`/`discountPercent` move into an `upskale` provider, used
   when `duet.json` names it; the preview-era names go (`SavePreviewAddress`
   becomes `SaveAddress`, and so on, projects migrated as they open);
   `Schema` takes any schema.org type; the registry's descriptions stop
   talking about "the preview".
   **Done (2026-11-22):** `SavePreviewAddress` → `SaveAddress`,
   `ResetPreviewPassword` → `ResetPassword`, `SignOutPreviewCustomer` →
   `SignOut`: one table (`renames.ts`, `cdsl/renames.go`) and a rewrite of
   called names outside strings and comments, run by Studio as a project
   opens (with its import migration) and by `duet migrate`; the old names
   still run, with a warning (`SubmitExampleOrder` too, not rewritten: its
   arguments differ); the templates use the new names. In a duet project
   whose `duet.json` doesn't name `providers.upskale`, `duet check` reports
   the shop's data (`Client.`), actions, record routes,
   `formatMoney`/`discountPercent` and its schemas as the provider's.
   `Schema(type:, values:)` writes any schema.org type into the website's
   head as JSON-LD (records take quoted keys for `"@type"`). `Tenant.`
   queries need no provider: with no `providers.upskale.api` they read the
   sandbox (`project.SandboxAPI`, or `DUET_SANDBOX_URL`). The registry
   says what each thing does everywhere, not "in the preview".
   **Still to do:** moving the shop's code itself out of the compilers
   and runtimes into a provider package (today it's gated, not separate).
9. **Tooling.** `duet fmt`; `duet test` (expressions and components,
   checked against expected output); translations (`t("key")`, messages
   per language in `messages/`, plurals); the Flutter integration
   warnings only where an integration is really missing.
   **Done (2026-11-22):** `duet fmt [--check]` (package `format`): token
   based, so comments stay; a group on one line when it fits in 100
   columns, else an entry per line with a trailing comma; parenthesised
   expressions never broken; and it refuses to write a file whose parsed
   tree would change (tested on every .duet in the repository, 600+: same
   meaning, and idempotent). `duet test`: `tests/*.duet`, each a
   `Tests(name: Expect(value:, equals:, given:))`, worked out by a Go port
   of the preview's evaluator and the function library (package `eval`,
   held to Studio's answers on the library's 38 cases). Components too:
   `Expect(draws: Frame(title: "Menu"), shows: ["TOP Menu"], hides: …)`
   draws the tree with the project's components (their options'
   defaults, state, lets, variants and `Outlet`) and checks the words it
   shows, saying what it showed when a check fails.
   Then translations: `messages/<language>.json` (Studio: the project's
   `messages`, `defaultLanguage`), `t(key, values)` with `{name}`
   placeholders and zero/one/other plurals, `language()`, `SetLanguage`.
   One rule file (`duetMessages.ts`, the website's `messages.ts`, Dart's
   `studioTranslate`); the apps rebuild what calls `t` through an
   `InheritedNotifier` and keep the choice in secure storage; the website's
   components read the language with `useLanguage()` (the server's while
   hydrating, so no mismatch) and keep it in localStorage; `duet check`
   warns of keys without a message. Golden `project-messages`; `flutter
   analyze`; checked on a website (switching at once, kept across a
   reload). And the "uses the StudioPlatform runtime integration" warning
   now only for what the runtime's own platform doesn't draw or run (read
   from its source): none in a template, 51 before.

### duet dev's edit loop (done, 2026-11-23)

An edit took 0.8–1.1 s to show: the save, a full reload of the project,
recompiling all ~80 site files (370 ms, half of it the runtime-module scan),
then Vite's file watcher and hot reload, the page's server code reloading
too. Now about 150–300 ms, with one build per save:

- **Compiling.** The runtime-module scan matches by hand what its regexps
  matched (`modules_scan_test.go` holds it to them) and remembers each file's
  needs by content; each document's emitted code is kept between compiles,
  keyed by its source and everything it can depend on (`web/emitcache.go`);
  page fields and the checks' parse trees are kept per source. 370 → 35 ms.
- **Saving.** A save reads only its file (to check it hasn't changed on
  disk), and is compiled from the project the last build read with that file
  changed (`project.Patched`, held to `Load` by a test): no reading every
  file again. The poll knows each file, so the save isn't built twice.
- **Showing it.** duet dev pushes the changed files straight to the site's
  dev server (`duet-hot`, a Vite plugin in dev builds only, behind the
  editor's token), which serves them from memory and updates the page at
  once; the files are written just after, and that write doesn't update the
  page a second time. The server's own copy is only marked stale, not
  reloaded on every edit. The editor is told what the page is built from
  before it changes, so its outlines are right at once.
- **The editor.** A file's saves go one at a time, edits made meanwhile in
  the next (`saveQueue.ts`); a refresh never drops an edit still saving;
  "Updating…" shows only for an update that takes a while. Reading the
  project no longer runs the full check (the dev loop's latest diagnostics).
- **Requests** are named by their number in their file, not their offset,
  so an edit above one no longer changes the server's request table (both
  Dart compilers and the website).

What's left is Vite's own hot update (~70–120 ms). Compiling in the browser
(the Go compiler as WebAssembly) was the plan's second phase; measured, the
server's compile is now ~40 ms, which WebAssembly wouldn't beat, so it wasn't
built: the push gives what it was for.

## Open questions

- **The storefront components.** Product cards, cart, checkout: do they
  stay open in `providers/upskale`, or become a private Upskale package?
  Recommended: open. They only call the tenant API, which is documented
  publicly, and an open storefront kit is good marketing for the platform.
- **Name collisions.** InfluxDB also has a query language called Duet (files
  `.duet`), and npm's `duet` is Facebook's. Using `.duet`, the `@upskale`
  scope and "Duet UI language" on the site keep them apart. Check the
  trademark question before the 1.0 announcement.
- **Versioning.** Start at `0.x`. A `.duet` that checks under 0.N should
  keep checking under 0.N+1, or `duet migrate` rewrites it.
- **Governance.** Contributions are under MIT with a DCO sign-off and no
  CLA. Upskale holds the repo.

## Risks

- **Drift between Go and TypeScript** until Phase 7. The golden tests
  already catch it. Each repo's CI runs them against the other's published
  cases.
- **Publishing private history.** Phase 1 copies files into a fresh history
  and never moves the backend's git history. Scan everything before the
  first public push.
- **Breaking saved Studio projects.** The `.cdsl` → `.duet` rename has to
  happen as a project opens and must never require a manual step. Test it
  against the sandbox business's projects and a desktop project folder.
