# @upskale/duet

The `duet` CLI: check, build and serve [Duet](https://duet.upskalelabs.dev)
projects. One `.duet` source compiles to a React website and a Flutter app.

```sh
npm create @upskale/duet@latest my-app
cd my-app
npx duet dev
```

Or add it to a project: `npm install -D @upskale/duet`, then `npx duet check`.

npm installs the native build for your machine (Windows, macOS and Linux, x64
and arm64). There's nothing to compile, and you don't need Go.

MIT. Source: <https://github.com/iamsinyagepr/duet>
