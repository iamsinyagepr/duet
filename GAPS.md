# Duet: known gaps

A review of this repo on 2026-11-28, against README.md, PLAN.md and
RELEASING.md. Work top to bottom: section 1 blocks the first release.

State at review time: `go vet ./...` is clean, `gofmt -l .` is clean, and
`go test ./...` passes in every package, 456 golden cases included. Git
wasn't run during the review, so anything below about what is or isn't
committed is unverified. Check it with `git status` / `git ls-files`.

## 1. Blocks the first release (fix first)

- [ ] **CI still builds Flux.** `.github/workflows/ci.yml:29-33` runs
      `go build -o flux-ci ./cmd/flux`, and line 62 diffs
      `../cmd/flux/overlay/overlay.js`. The package is `cmd/duet` now, so CI
      fails on the first push. Rename to `./cmd/duet`, `duet-ci` and
      `cmd/duet/overlay/overlay.js`. Fix the comment on line 61 too.
- [ ] **The VS Code release ships a binary the extension can't find.**
      `.github/workflows/vscode.yml:20-25,37,43,47-51` builds `./cmd/flux`
      into `editors/vscode/bin/flux[.exe]` and names the packages
      `flux-<target>.vsix`. `editors/vscode/src/extension.ts:11` looks for
      `bin/duet.exe` / `bin/duet`. Rename everything in the workflow to duet.
- [ ] **A local `.vsix` has the same problem.** `editors/vscode/bin/` holds
      only `flux.exe`. Delete it and build `duet.exe` there. Also delete the
      stale `editors/vscode/flux-win32-x64*.vsix` files (they're ignored by
      `*.vsix`, but they mislead).
- [ ] **The release workflow still says Flux.** In `release.yml`, the header
      comment (lines 3-5) mentions `@upskale/flux` / `create-flux`, and
      line 39 titles the GitHub release `"Flux ${version}"`. Change both to
      Duet. `scripts/release.mjs` is already correct (`./cmd/duet`,
      `duet-<os>-<cpu>`).
- [ ] **Binaries that could go public.** `.gitignore` ignores `/duet.exe`
      but not the root `flux.exe` (14 MB) or `editors/vscode/bin/*`. Add
      `/flux.exe` and `editors/vscode/bin/`, delete `flux.exe`, and run
      `git ls-files | grep -E '\.exe$|\.vsix$|release'` before the first
      public push. Re-run the secrets scan from PLAN.md Phase 1 at the same
      time.
- [ ] **The one-time publishing setup** (RELEASING.md, "One-time setup",
      none of it done). It's the owner's job and needs accounts, so ask them
      rather than doing it: create the public repo
      `github.com/iamsinyagepr/duet`, the `@upskale` npm org, the `upskale`
      Marketplace publisher and Open VSX namespace, the secrets `NPM_TOKEN`,
      `VSCE_PAT` and `OVSX_PAT`, the Vercel project for `site/`, and the
      `duet.upskalelabs.dev` DNS record.
- [ ] Then check PLAN.md Phase 3's "done when":
      `npm create @upskale/duet@latest demo && cd demo && npx duet dev` on
      clean Windows, macOS and Linux machines.

## 2. Three copies of the compiler

- [ ] **`upskale-backend` moves onto the module.** Once the repo is public
      and tagged: `go get github.com/iamsinyagepr/duet@v0.1.0`, switch the
      imports in `internal/server/studio.go` and `storefront_builds.go`
      (`studio.` → `duet.`), then delete `internal/studio`. Its copy already
      differs from this one: it writes "CDSL" in the headers of generated
      files. It's done when a storefront build gives byte-identical output
      before and after.
- [ ] **Phase 7: Studio on the WebAssembly build** hasn't started. Until it
      lands, the TypeScript copy in `upskaleapp/src/lib/studio` stays, and
      every language feature gets written twice. Measure the Wasm build's
      size and start-up time before committing to it (see PLAN.md).
- [ ] Each repo's CI should run the golden cases against the other repo's
      published cases (PLAN.md "Risks"). Today only this repo checks them.

## 3. Language server and editor

`cmd/duet/lsp.go` advertises only `hoverProvider` and `completionProvider`,
plus diagnostics (line ~120). Missing:

- [ ] `textDocument/formatting`, calling the `format` package. `duet fmt`
      already exists, so this is the cheapest gap to close, and it gives
      format on save.
- [ ] `textDocument/definition` (a `Use(part:)`, a component, a data
      entry).
- [ ] `textDocument/documentSymbol` and `textDocument/foldingRange`.
- [ ] Richer hovers once the registry exports its descriptions.
- [ ] The VS Code extension has no "Duet: Format" or "Duet: Test" command
      (`editors/vscode/package.json`), and no Preview webview yet (PLAN.md
      Phase 6, "Duet: Preview").

## 4. Language and runtime work PLAN.md leaves open

- [ ] **The shop isn't separated from the core yet** (Phase 8 item 8). The
      shop's features are gated by `duet.json`, but the code still lives in
      the core compilers and runtimes (`flutter/sdk.json`,
      `web/runtime/src/studio/storefront.ts`, the `Tenant.*` handling in
      `cdsl/`). Move it into a `providers/upskale` package.
- [ ] **Decide how `Tenant.*` should behave without a provider.** PLAN.md's
      "Providers" section says `Tenant` is unknown unless
      `providers.upskale` is set. The code (item 8) instead falls back to
      the sandbox. Pick one, then update PLAN.md and the checker to match.
- [ ] **OAuth sign-in**: the redirect back isn't built (it needs a state
      check first).
- [ ] **Server render and sign-in**: the website's server render doesn't
      know who's signed in. It draws the page signed out, then redraws it as
      them after hydration.
- [ ] **A component's own data** isn't in the server render; only the
      browser fetches it.
- [ ] **Paging for `Tenant.*`** needs the tenant API (`live-upskale-labs`)
      to return paged results first.
- [ ] **Studio has no editor tab for `lib.duet`**, though its projects
      carry it (`libSource`). This is in `upskaleapp`, not here.
- [ ] **Internal names still say cdsl**: the Go package `cdsl`, Studio's
      `cdslString` and `CdslEditor`, and the CSS classes. A mechanical rename
      in a change of its own.
- [ ] **Leftover Flux compatibility**: `cmd/duet/migrate.go`, `dev.go`,
      `fmt.go`, `main.go` and the extension's `flux.json` activation still
      reference Flux. That's deliberate for 0.2 (README "Formerly Flux").
      Decide in which version it goes.

## 5. Tests

- [ ] `config`, `registry`, `dart` and `flutter` have no `_test.go` files.
      The golden cases probably cover `dart` and `flutter` indirectly.
      `config` matters most: `config/config.go` says it validates `duet.json`
      "exactly as upskaleapp's projectConfig.ts validates it", and nothing
      checks that. Add cases exported from the TypeScript version, the way
      the golden cases are.

## 6. Docs

- [ ] **README.md**: "360 golden cases" should be 456 (count
      `testdata/golden`). The command table is missing `duet fmt [--check]`
      and `duet test`.
- [ ] **PLAN.md**: the status section is dated 2026-11-17, and its "Still to
      do" list still includes `duet fmt` (done, Phase 8 item 9). Bring it up
      to date, or point it at this file.
- [ ] **The site** (`site/src/routes/Docs.tsx`) has no docs for
      `Request(...)`, `Custom(...)` or sign-in through `providers.auth`, all
      of which are marked done in PLAN.md Phase 8. Every sample added there
      must pass `duet check`, as the existing ones do.
- [ ] **Before 1.0**: the open questions in PLAN.md are still open: the
      name-collision and trademark check, whether the storefront components
      stay open, and governance (DCO).

When you close a gap, tick it here, or delete the line if it's fully gone.
