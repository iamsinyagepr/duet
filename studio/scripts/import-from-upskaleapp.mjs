// One-off: brings Studio over from upskaleapp, where it was a mode of the
// console, into this app, which is its home from now on. Every file Studio's
// pages import (followed through esbuild, type-only imports included) is
// copied to the same path under src/, so imports between them stay as they
// are. Run once; after it, this folder is the source of truth.
//
// usage: node scripts/import-from-upskaleapp.mjs [path/to/upskaleapp] [--add entry.tsx ...]
//
// --add copies only those entries and what they import that isn't here yet:
// files already here (and maybe changed) are left alone.
import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const here = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const addAt = args.indexOf("--add");
const added = addAt >= 0 ? args.slice(addAt + 1) : [];
const app = resolve((addAt === 0 ? undefined : args[0]) ?? join(here, "../../upskaleapp"));
const src = join(app, "src");
if (!existsSync(join(src, "lib/studio/parser.ts"))) throw new Error(`no upskaleapp at ${app}`);

// What Studio's routes render (src/console/routes/app.studio*.tsx,
// studio-panel.*, studio-preview.*), the platform it runs on, and the
// checker and Claude tools the desktop app bundles.
const ENTRIES = [
  "console/components/studio/StudioShell.tsx",
  "components/studio/StudioHome.tsx",
  "console/components/studio/new/NewProjectRoute.tsx",
  "console/components/studio/docs/DocsRoute.tsx",
  "console/components/studio/projects/project/StudioProjectPage.tsx",
  "components/studio/StudioWorkspace.tsx",
  "console/components/studio/panel-window/StudioPanelWindow.tsx",
  "console/components/studio/preview-window/StudioPreviewWindow.tsx",
  "platform/index.ts",
  "platform/desktop.ts",
  "platform/web.ts",
  "lib/queryClient.ts",
  "cli/upskale-studio.ts",
  "iconify.d.ts",
].map((file) => join(src, file));
if (added.length) ENTRIES.splice(0, ENTRIES.length, ...added.map((file) => join(src, file)));

const seen = new Set();
const { metafile } = await build({
  entryPoints: ENTRIES.filter(existsSync),
  bundle: true,
  write: false,
  outdir: join(here, ".import-out"),
  format: "esm",
  platform: "browser",
  packages: "external",
  metafile: true,
  logLevel: "silent",
  jsx: "automatic",
  loader: { ".css": "empty", ".svg": "empty", ".png": "empty", ".jpg": "empty", ".webp": "empty", ".json": "json", ".md": "text" },
  plugins: [
    {
      // Node's own modules (the CLI's) stay external.
      name: "node-builtins",
      setup(b) {
        b.onResolve({ filter: /^node:/ }, (args) => ({ path: args.path, external: true }));
      },
    },
  ],
});
for (const input of Object.keys(metafile.inputs)) {
  // esbuild names inputs relative to the working directory.
  const file = resolve(process.cwd(), input);
  if (file.startsWith(src)) seen.add(file);
}

// Type-only imports vanish in a bundle: follow them by hand.
const typeImport = /import\s+type\s+[^;]*?from\s+["']([^"']+)["']|import\s*\{[^}]*\btype\b[^}]*\}\s*from\s+["']([^"']+)["']/g;
const candidates = (base) => [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")];
let grew = true;
while (grew) {
  grew = false;
  for (const file of [...seen]) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(typeImport)) {
      const spec = match[1] ?? match[2];
      if (!spec.startsWith(".")) continue;
      const found = candidates(resolve(dirname(file), spec)).find((path) => existsSync(path) && /\.tsx?$/.test(path));
      if (found && !seen.has(found)) {
        seen.add(found);
        grew = true;
      }
    }
  }
}

// Studio's styles: its own sheet and the tokens it's drawn with.
if (!added.length) for (const sheet of ["styles/studio.css", "styles/tokens.css"]) seen.add(join(src, sheet));

let copied = 0;
for (const file of seen) {
  const target = join(here, "src", relative(src, file));
  if (added.length && existsSync(target)) continue;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(file, target);
  copied++;
}
console.log(`copied ${copied} files from ${src}`);
