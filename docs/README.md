# Duet's guides

One Markdown file a page. The same files are read by three things:

- the website (`site/`, at `/docs/...`), prerendered at build time;
- Duet Studio's Docs (bundled with Studio, loaded when Docs first shows a guide);
- the Docs panel in `duet dev` / `duet code` (built into `duet`, served at `/__duet/docs`; press `?` in the editor).

Change a page here and all three have it. The widget reference isn't here: it's drawn from `registry/registry.json`.

## A page

```markdown
---
path: /docs/best-practices
nav: "Best practices"
group: "Language"
title: "Best practices | Duet"
description: "One sentence: the page's meta description, and its line in search results."
order: 8
---

# Best practices

The first paragraph is the page's intro.
```

`order` places the page in the menu (the reference is 9); `group` is the heading it's under.

## What the Markdown can do

A small part of Markdown (`studio/src/lib/studio/docsMarkdown.ts` reads it):

- `#` to `####` headings, paragraphs, `-` and `1.` lists, `| tables |`, and `> ` notes
- ```` ```duet title="pages/home.duet" ```` code blocks: `duet`, `sh` (lines starting `$ `), `json`, `lua`, `tree`, `text`
- `**bold**`, `*italic*`, `` `code` ``, `[words](/docs/cli)`, `<kbd>E</kbd>`, and `\` before a character to write it as it is

Link to another page by its path (`/docs/components`); the site, Studio and the editor each turn that into their own link.

## Examples are checked

`go test ./cmd/duet` runs `TestDocsExamplesCheck`. A page's code blocks titled as a project's file (`title="pages/home.duet"`, `title="components/DishCard.duet"`, `title="lib.duet"`) make one project, and `duet check` must find no errors in it. A block without a file's title is a fragment and isn't checked. Write examples as whole files where you can.
