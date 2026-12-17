---
path: /docs/targets
nav: "Targets"
group: "Tools"
title: "Targets | Duet"
description: "What duet build makes: a React website, or a Flutter app."
order: 11
---

# Targets

## web

`duet build --target web` writes a [TanStack Start](https://tanstack.com/start) project in `dist/web`: one route per page, server-rendered, with each page's head, a `robots.txt`, and a `sitemap.xml` when `duet.json` gives the site's `url`. Only the widgets and packages the pages use are included.

```sh
$ cd dist/web
$ npm install
$ npm run build     # one self-contained server bundle
$ npm start         # node server.mjs
```

### Assets and the icon

Assets (in the bar and the menu) is the website's files: `public/`, served as they are (`public/images/logo.png` at `/images/logo.png`). Browse by folder or search them; drop or pick files to upload (images, fonts, documents, audio and video, up to 25 MB each); and for the one picked, see it, where it's used, copy its address, rename or move it (the pages that name it follow), delete it, or make it the icon.

The icon is one square PNG or JPEG (1024 × 1024 is best), set in `duet.json` as `"icon": "images/icon.png"`. Duet makes every icon from it: the website's `favicon.png` and install icons (`icons/Icon-192.png`, `-512`, and maskable ones on the theme's background) with each build, and the app's launcher icons for Android and iOS when it's run on a phone. Assets' App icon shows each of them.

### Deploy

In `duet dev` or `duet code`, Deploy puts the website on Vercel, Cloudflare or GitHub Pages from your computer, with the host's own CLI: `vercel`, `wrangler` or `gh`.
- **Setup:** if the CLI is missing, Deploy installs it (`vercel` and `wrangler` with npm; `gh` with winget on Windows, Homebrew on a Mac). If you're not signed in, it opens the host's sign-in in your browser. There are no keys to make or paste: deploying uses your own login.
- **Deploying:** it builds the site for production in `.duet/deploy` and adds the small adapter the host needs:
  - **Vercel:** a Node function, using Vercel's Build Output API.
  - **Cloudflare:** a Worker, its files served by Workers Assets.
  - **GitHub Pages:** none: Pages serves files only, so each page is rendered into one, and any other address (a page with a parameter) gets the app's shell as `404.html`, where the app finds its page in the browser. The files go to the `gh-pages` branch of the project's own GitHub repo, or of a public repo named after the project if it has none, and Deploy switches Pages on for it. With no server there, page data from the Tenant API is fetched in the browser instead: add `https://<owner>.github.io` to the business's allowed sites (its console's CORS setting), and Deploy warns you when it isn't there yet. A site that needs a server of its own (requests, secrets from `.env`, sign-in) can't run there: deploy it to Vercel or Cloudflare.
- **First time:** the CLI creates the Vercel project, the Worker, or (GitHub Pages, without a repo of the project's own) the repo, named after the project.
- **Where:** Deploy is a console docked at the right, in the editor's theme. What it does prints there as it happens, the host's CLI's own output included, and everything is a button: Deploy to the last host used, Actions for the others (and installing or signing in), and Review changes, Commit, History, Status and Secrets under it.
- **The rocket:** the bar's rocket shows only while something is waiting to deploy: files changed since the last deploy (its badge says how many), or a project never deployed from this computer. Deploy is always in the menu too.
- **Review changes:** what changed since the last deploy, each file as it shipped and as it is now, side by side or one under the other, before you deploy. A deploy that works keeps a copy of what it shipped in `.duet/deployed/<host>` for this; a deploy made before that is compared with its commit.
- **Afterwards:** Deploy shows the live address.
- **Commit:** Claude Code writes a message for what changed (or Duet does, without it), and the console offers Commit and push, or Commit and deploy. A project not in git yet gets Set up GitHub: a private repo named after it, made with your `gh`.
- **History:** the deploys made from this computer: where, when, which commit, the address, or why one failed.
- **Secrets:** a site whose server sends secrets (`Http(secret: …)`) gets the project's `.env` with each deploy: Vercel's production environment, or the Worker's secrets.

## flutter

`duet build --target flutter` writes a Flutter project in `dist/flutter`: a `pubspec.yaml`, the pages and components as Dart, and the runtime they share.

```sh
$ cd dist/flutter
$ flutter create .   # adds the platform folders, once
$ flutter run
```

In `duet dev` or `duet code`, Run on mobile → App does this for you on a phone plugged into the computer, or a running emulator. It builds the app in `.duet/flutter` and runs `flutter run` there. After that, each save hot reloads the phone.

> The output is regenerated on every build, so edit the `.duet` files, not the output. `duet build` only ever clears a folder it made itself.
