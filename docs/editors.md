---
path: /docs/editors
nav: "Editor support"
group: "Tools"
title: "Editor support | Duet"
description: "The VS Code extension, and any editor that speaks LSP."
order: 13
---

# Editor support

## VS Code

Install **Duet** (`upskale.duet`) from the Visual Studio Marketplace, or from Open VSX for VSCodium and Cursor. It brings:

- highlighting for blocks, widgets, parameters, typed data, tokens and interpolation;
- the checker's diagnostics as you type, across the project, the same ones `duet check` gives;
- completion of widgets, actions, functions, a call's parameters (required ones first) and a token family's values;
- hover with a widget's parameters and their types;
- snippets (`page`, `component`, `server`, `client`, `state`, `foreach`), and commands to check, build, run the dev server and migrate;
- validation of `duet.json`.

The extension ships with `duet` inside. In a project that installed `@upskale/duet`, it uses that copy instead, so the editor and the build always agree. The `duet.path` setting overrides both.

## Any other editor

`duet lsp` is a Language Server Protocol server over stdio. Point your editor's LSP client at it for files ending in `.duet`. In Neovim:

```lua
vim.filetype.add({ extension = { duet = "duet" } })
vim.lsp.start({ name = "duet", cmd = { "duet", "lsp" }, root_dir = vim.fs.root(0, { "duet.json" }) })
```
