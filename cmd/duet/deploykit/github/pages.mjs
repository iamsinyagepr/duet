// GitHub Pages serves files only, so Duet's Deploy (duet dev, with the
// person's own gh login) turns the built site into them: each page rendered
// once into dist/client/<path>/index.html, and the app's shell as 404.html,
// which GitHub Pages serves for any other address (a page with a parameter,
// such as /orders/123), where the app then finds its page in the browser.
//
//   node pages.mjs <base> '<the pages' paths as JSON>'
import fs from "node:fs";
import path from "node:path";

const [base, pagesJSON] = process.argv.slice(2);
// As TanStack Start's own prerendering does: its server renders the shell
// (the X-TSS_SHELL request) only then.
process.env.TSS_PRERENDERING = "true";
const { default: handler } = await import("./dist/server/server.js");
const out = "dist/client";
const at = (page) => new URL(base.replace(/\/$/, "") + page, "http://localhost");

for (const page of JSON.parse(pagesJSON)) {
  const res = await handler.fetch(new Request(at(page)));
  if (!res.ok) throw new Error(`${page} answered ${res.status}`);
  const file = path.join(out, page, "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, await res.text());
  console.log("page " + page);
}

// The shell: the site's frame with no page in it (TanStack Start's SPA shell).
const shell = await handler.fetch(new Request(at("/"), { headers: { "X-TSS_SHELL": "true" } }));
if (!shell.ok) throw new Error(`the shell answered ${shell.status}`);
fs.writeFileSync(path.join(out, "404.html"), await shell.text());
fs.rmSync(path.join(out, "_shell.html"), { force: true }); // the build's own copy
// Not a Jekyll site: files and folders starting with _ are served too.
fs.writeFileSync(path.join(out, ".nojekyll"), "");
console.log("404.html (any other address)");
