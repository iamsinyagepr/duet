import tailwindcss from "@tailwindcss/vite";
import tanstackRouter from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { tokenHtml } from "./vite.tokens";

const here = fileURLToPath(new URL(".", import.meta.url));

// Duet Studio: one single-page app, the same on the web (served from any
// folder: DUET_STUDIO_BASE, e.g. /duet/studio/app/ on GitHub Pages) and in
// the desktop app (src-tauri), which loads dist/.
export default defineConfig({
  base: process.env.DUET_STUDIO_BASE ?? "/",
  plugins: [
    tanstackRouter({
      routesDirectory: resolve(here, "src/routes"),
      generatedRouteTree: resolve(here, "src/routeTree.gen.ts"),
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
    tokenHtml(),
  ],
  define: {
    "import.meta.env.VITE_APP": JSON.stringify("studio"),
    "import.meta.env.VITE_EDITION": JSON.stringify("studio"),
  },
  // src-tauri: the desktop app's Rust build writes thousands of files there.
  // fs: the guides are ../docs/*.md (src/lib/studio/docsGuides.ts).
  server: { port: 5175, strictPort: true, fs: { allow: [".."] }, watch: { ignored: ["**/src-tauri/**"] } },
  build: { outDir: "dist" },
});
