/**
 * Two apps from one codebase: the public site (upskalelabs.dev) and the
 * console (console.upskalelabs.dev) — the dashboard, Studio, and sign-in.
 * A link from one to the other is a full URL to the other's address.
 *
 * Each address can be set per deploy (VITE_SITE_URL, VITE_CONSOLE_URL); in
 * development they default to the two dev servers.
 */

/** Which app this bundle is: set by each app's Vite config. */
export const APP: 'site' | 'console' = import.meta.env.VITE_APP === 'console' ? 'console' : 'site';

const trim = (url: string) => url.replace(/\/+$/, '');

export const SITE_URL = trim(
  import.meta.env.VITE_SITE_URL ?? (import.meta.env.DEV ? 'http://localhost:5173' : 'https://upskalelabs.dev'),
);

export const CONSOLE_URL = trim(
  import.meta.env.VITE_CONSOLE_URL ?? (import.meta.env.DEV ? 'http://localhost:5174' : 'https://console.upskalelabs.dev'),
);

/** Reggie Sinyage's portfolio: its own deploy (src/portfolio, vite.portfolio.config.ts). */
export const PORTFOLIO_URL = trim(
  import.meta.env.VITE_PORTFOLIO_URL ?? (import.meta.env.DEV ? 'http://localhost:5176' : 'https://sinyagepr.me'),
);

/**
 * Upskale Studio on the web: its own deploy, the console's code built as
 * Studio (src/platform/edition.ts), once VITE_STUDIO_URL names it. Until then,
 * the console, where Studio still lives.
 */
export const STUDIO_URL = trim(import.meta.env.VITE_STUDIO_URL || CONSOLE_URL);

/** A path in Studio, as a full URL. */
export const studioHref = (path: string) => STUDIO_URL + path;

/** A path on the site, as a full URL. */
export const siteHref = (path: string) => SITE_URL + path;

/** A path in the console, as a full URL. */
export const consoleHref = (path: string) => CONSOLE_URL + path;
