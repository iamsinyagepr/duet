# Duet Studio

The visual editor for [Duet](../README.md) projects: a live preview, a widget
tree, properties, the code beside them, and Claude Code if you have it. It's
open source (MIT) and needs no account.

**Your projects are yours.** A project is a Duet folder, the same one the
`duet` CLI builds (`duet.json`, `pages/`, `components/`). Studio reads it and
writes back only the files you changed; it never touches anything else in the
folder. Commit it with your own git, push it to your own GitHub (or anywhere),
copy it, open it in any editor.

- **Desktop** (Windows, macOS): open any project folder; Source control runs
  your own git, signed in however your git already is.
- **Web** (Chrome, Edge): open a folder through the browser's folder access;
  Source control can commit to your GitHub repository with a token you keep
  in that browser. Other browsers keep projects in the browser, and download
  them as files.

**From the CLI:** `duet studio` opens the project you're in in the desktop app
(already open: it comes to the front on that project). If Studio isn't
installed, it asks, then downloads and installs it (`--yes` doesn't ask).

Optional, in Settings: **Connect a business** (a Tillset business: its live
stores and menu in the preview, and releases to its storefront apps and
website).

## Develop

```sh
npm install
npm run dev            # http://localhost:5175
npm run build          # typecheck, then dist/
npm test               # Studio's tests (Go is needed for the folder ones)
npm run desktop:dev    # the desktop app (Tauri; Rust needed)
```

`src/` is the source of truth for Studio's editors: `duet dev`'s overlay
(`../editor`, `npm run sync` there) and the site's template preview build from
it, and `scripts/export-studio-compiler.mjs` keeps the Go compiler's golden
cases in step (`go test ./...` at the repo root checks them).

Connecting a business from the web app needs the business's control plane to
allow this app's origin (its `ALLOWED_ORIGIN`).
