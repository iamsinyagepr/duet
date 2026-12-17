---
path: /docs/migrating
nav: "From CDSL"
group: "More"
title: "Migrating from CDSL | Duet"
description: "Duet was CDSL: .cdsl files and Duet Studio projects, moved over."
order: 14
---

# Migrating from CDSL

Duet was CDSL, the language Duet Studio projects were written in. The language is the same; the name and the file extension changed.

## .duet files

```sh
$ duet migrate
pages/home.cdsl → pages/home.duet
components/Header.cdsl → components/Header.duet
```

## A Studio project

In Studio, download the project (it saves as `<name>.upskale.json`), then:

```sh
$ duet migrate my-shop.upskale.json
$ cd my-shop
$ duet check
```

Its pages, components and shell become files, and its theme, transitions and store go into `duet.json`. A project converted to Dart in Studio has no Duet sources left, and can't be migrated.
