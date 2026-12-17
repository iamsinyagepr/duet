---
path: /docs/contributing
nav: "Contributing"
group: "More"
title: "Contributing | Duet"
description: "How Duet is built and tested, and how to send a change."
order: 15
---

# Contributing

Duet is MIT licensed and developed in the open at [github.com/iamsinyagepr/duet](https://github.com/iamsinyagepr/duet).

## The repository

```tree
cmd/duet/         the CLI
cdsl/             lexer, parser and checker
registry/         the widgets, functions and tokens the checker knows
pagedata/         a page's route, data and SEO
dart/, flutter/   the Flutter compiler and its runtime
web/              the website compiler and its React runtime
testdata/golden/  the parity cases
editors/vscode/   the VS Code extension
site/             this site
```

## Tests

```sh
$ go test ./...
```

The golden cases in `testdata/golden` are the exact output of Duet Studio's in-browser compiler for 360 projects. The Go compiler must reproduce every file byte for byte, and every diagnostic exactly. A change to what a compiler writes changes both, with the cases regenerated in the same change.

## Sending a change

- Open an issue first for anything bigger than a fix, so the design can be agreed before the code.
- Sign off your commits (`git commit -s`): the Developer Certificate of Origin, no CLA.
- Run `gofmt`, `go vet ./...` and `go test ./...` before you push.
