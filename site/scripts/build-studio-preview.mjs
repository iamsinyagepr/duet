import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const siteRoot = resolve(import.meta.dirname, "..");
const appRoot = resolve(siteRoot, "..", "..", "upskaleapp");
const sourceRoot = resolve(siteRoot, "scripts", "studio-preview");
const outputRoot = resolve(siteRoot, "public", "studio-preview");

if (!existsSync(resolve(appRoot, "src", "console", "components", "studio", "template-preview", "TemplatePreview.tsx"))) {
  throw new Error(`Studio source is missing at ${appRoot}; place upskaleapp beside flux to rebuild the preview bundle.`);
}

const appRequire = createRequire(resolve(appRoot, "package.json"));
const viteURL = pathToFileURL(appRequire.resolve("vite")).href;
const reactURL = pathToFileURL(appRequire.resolve("@vitejs/plugin-react")).href;
const tailwindURL = pathToFileURL(appRequire.resolve("@tailwindcss/vite")).href;
const { build } = await import(viteURL);
const { default: react } = await import(reactURL);
const { default: tailwindcss } = await import(tailwindURL);

await build({
  configFile: false,
  root: sourceRoot,
  base: "./",
  plugins: [react(), tailwindcss()],
  define: {
    "import.meta.env.VITE_APP": JSON.stringify("console"),
    "import.meta.env.VITE_EDITION": JSON.stringify("studio"),
  },
  build: {
    outDir: outputRoot,
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: resolve(sourceRoot, "index.html"),
    },
  },
});
