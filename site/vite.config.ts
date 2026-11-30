import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves the site at iamsinyagepr.github.io/duet/ (src/base.ts).
  base: "/duet/",
  // The widget reference reads the compiler's own registry (../registry).
  server: { fs: { allow: [".."] } },
});
