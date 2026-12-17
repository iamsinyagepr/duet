---
path: /docs/getting-started
nav: "Getting started"
group: "Start"
title: "Getting started | Duet"
description: "Install Duet, run a site with duet dev, and use its visual editor for live page editing."
order: 2
---

# Getting started

You need Node.js 18 or later. The CLI is a native binary, and npm picks the one for your machine.

## Start a project

```sh
$ npm create @upskale/duet@latest my-app
```

It asks which template to start from:

| Template | Makes |
| --- | --- |
| `site` | A website: two pages and a header component. |
| `app` | The same pages, set up to build as a Flutter app. |
| `store` | A storefront on an Upskale business's API: its stores, and each store's products. |

## Run it

```sh
$ cd my-app
$ npm install
$ npx duet dev
```

`duet dev` builds the website into `.duet/web`, installs its packages the first time, and serves it at `http://localhost:5173`. Save a `.duet` file and only the files it changed are rewritten, so the page updates in place. With an error in a file, the page keeps its last good build and the error is printed with its line and column.

## Edit it on the page

`duet dev` puts an editor over the site it serves. Its one control is the round button with the Upskale mark at the bottom left. Its menu turns editing on and off (<kbd>E</kbd>), opens the page tree (<kbd>T</kbd>), opens the theme and settings, and adds data lists.

- hovering a widget outlines it, and clicking selects it;
- <kbd>Shift</kbd> + click (or <kbd>Ctrl</kbd> + click) selects several in the same file, and a bar above them can **Wrap in** a Column, Row, Wrap, Stack or Grid, **Move to** another widget (each one outlined on the page as you hover it in the list), or **Delete** them. <kbd>Delete</kbd> deletes what's selected too;
- drag a selected widget to move it: a line shows whether it lands before or after the widget under the pointer, and a dashed outline that it goes inside one that takes children;
- right-clicking opens the **menu**: on the selected widget or anything inside it, the selected widget's (the selection stays); on any other widget, that one's, selected first. Insert a widget before or after it, wrap it, replace it, duplicate or delete it, or choose a property under **Add property** or **Properties**;
- double-clicking a text edits its words where they are: <kbd>Enter</kbd> (or clicking away) saves them, <kbd>Esc</kbd> leaves them as they were, <kbd>Shift</kbd> + <kbd>Enter</kbd> starts a new line. A text that comes from data (`store.name`) says so instead. While editing, the page's words can't be selected, so a click or a drag always picks a widget;
- <kbd>Ctrl</kbd> + right-click (<kbd>⌘</kbd> on a Mac) lists the properties the selected widget has, and the ones it can still have;
- choosing a property opens its **card** beside the widget, with the right control for it (sizes, colours, text, an action, highlighted code with completion). Change it there, then **Done** saves it (<kbd>Ctrl</kbd> + <kbd>Enter</kbd>), and **Cancel** or <kbd>Esc</kbd> leaves it as it was;
- the **page tree** lists the widgets of each page and component on screen: hovering one outlines it on the page, clicking selects it there, and right-clicking opens its menu: the way to a widget with nothing to point at, such as an empty `Box` or `Column`;
- **Theme and settings** opens the theme: colours (light and dark), sizes, icons, page transitions, and the project's name and description, saved into `duet.json`;
- **Add a data list** puts a list of the business's products, categories, orders or stores on the page, after the selected widget, with the page's import of that data added for it. A page that reads data it doesn't import (the cart, a store, a menu) gets the import as it's saved;
- a condition or a loop is added from the menu like any widget: **Logic** under **Insert before**, **Insert after** or **Add to** puts in an `If` or a `For each`, and **Wrap with → Logic** puts one around the selected widget. Either way its card opens on what it needs, the condition or the list, with completion for what the page reads;
- drop an image file from your computer onto an image on the page to replace it: it's saved into `public/uploads` and the image's `src` points at it. An image whose `src` comes from data (`item.image_url`) is each item's, so it says so instead;
- **Undo** and **Redo** sit beside the editor's button (<kbd>Ctrl</kbd> + <kbd>Z</kbd>, <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd>). A file changed elsewhere since the edit is left alone;
- <kbd>Alt</kbd> + click selects the parent of the selected widget, one level out each time, and <kbd>Esc</kbd> deselects.

Saved changes are written to the `.duet` files, and the page updates as soon as it's rebuilt, so your code editor shows them too. While a file has an error, the page keeps its last version that built, a banner says where the error is, and editing waits until it's fixed. A file that changed on disk after you started an edit is never overwritten: the editor reloads it and asks you to make the change again. Images you add go into `public/uploads`. These are the same editors as Duet Studio's. `duet dev --no-editor` serves the site without them.

## Check it

```sh
$ npx duet check
pages/home.duet:11:43: error: Unknown token: FontSize.huge
1 error in 3 files
```

`duet check` exits with status 1 when there are errors, so it can gate a pull request.

## Build it

```sh
$ npx duet build --target web       # dist/web: a Node server
$ npx duet build --target flutter   # dist/flutter: a Flutter project
```

## Without npm

Download the binary for your platform from the [releases](https://github.com/iamsinyagepr/duet/releases) and put it on your PATH, or with Go:

```sh
$ go install github.com/iamsinyagepr/duet/cmd/duet@latest
```
