// Duet's Deploy, for Vercel: turns the built website (after npm run build)
// into Vercel's Build Output API layout, .vercel/output: its files served as
// they are, and every page rendered by one Node function. duet dev then runs
// vercel deploy --prebuilt with the person's own login. Run from the build.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const out = ".vercel/output";
rmSync(out, { recursive: true, force: true });

// The site's own files (scripts, styles, images), served before the function.
cpSync("dist/client", `${out}/static`, { recursive: true });

// The function: the server bundle, and a handler that hands it each request.
const fn = `${out}/functions/index.func`;
mkdirSync(fn, { recursive: true });
cpSync("dist/server", `${fn}/dist/server`, { recursive: true });
writeFileSync(`${fn}/package.json`, JSON.stringify({ type: "module" }));
writeFileSync(
  `${fn}/index.mjs`,
  `import { Readable } from "node:stream";
import handler from "./dist/server/server.js";

// A Node request, as the web Request the site's handler takes, and its answer back.
export default async function (req, res) {
  try {
    const url = new URL(req.url ?? "/", "https://" + (req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost"));
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : Readable.toWeb(req);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) value.forEach((each) => headers.append(name, each));
      else if (value !== undefined) headers.set(name, value);
    }
    const response = await handler.fetch(new Request(url, { method: req.method, headers, body, duplex: "half" }));
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (!response.body) return res.end();
    Readable.fromWeb(response.body).pipe(res);
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain");
    res.end("Something went wrong.");
  }
}
`,
);
writeFileSync(
  `${fn}/.vc-config.json`,
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true }, null, 2),
);

// Files first; every other address is a page.
writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "/assets/(.*)", headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true },
        { handle: "filesystem" },
        { src: "/(.*)", dest: "/index" },
      ],
    },
    null,
    2,
  ),
);
console.log("wrote .vercel/output");
