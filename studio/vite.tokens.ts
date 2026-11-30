import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * Brand colours in HTML (theme-color), which can't read CSS variables:
 * `%color-NAME:light%` / `%color-NAME:dark%` in index.html and console.html
 * are filled from src/styles/tokens.css, the one source of brand tokens —
 * the first definition is the light theme's, the last the dark theme's.
 */
export function tokenHtml(): Plugin {
  const tokens = readFileSync(fileURLToPath(new URL('./src/styles/tokens.css', import.meta.url)), 'utf8');
  const value = (name: string, theme: string) => {
    const found = [...tokens.matchAll(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{3,8})`, 'g'))].map((match) => match[1]);
    const picked = theme === 'dark' ? found[found.length - 1] : found[0];
    if (!picked) throw new Error(`tokens.css has no --color-${name}`);
    return picked;
  };
  return {
    name: 'duet-token-html',
    transformIndexHtml: (html) => html.replace(/%color-([a-z-]+):(light|dark)%/g, (_, name: string, theme: string) => value(name, theme)),
  };
}
