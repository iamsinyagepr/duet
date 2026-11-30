/**
 * Where the app's pages are. On the desktop and a normal web host, a page's
 * path under the app's base (DUET_STUDIO_BASE). On GitHub Pages, which has
 * no fallback to index.html for a single-page app, routes live in the hash
 * (VITE_HASH_ROUTING=1): /duet/studio/app/#/projects/… reloads to the app,
 * not to a 404.
 */
export const HASH_ROUTING = import.meta.env.VITE_HASH_ROUTING === "1";

/** The app's own path of the page shown now: "/projects/…". */
export function currentRoute(): string {
  return HASH_ROUTING ? location.hash.replace(/^#/, "") || "/" : location.pathname;
}

/** A page's address to open in another window: "/studio-preview/…" under the app's base. */
export function appUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return HASH_ROUTING ? `${base}/#${path}` : `${base}${path}`;
}
