// The site is served from a folder, not a domain's root: GitHub Pages puts it at
// iamsinyagepr.github.io/duet/ (vite.config.ts's `base`). Pages keep their own
// paths ("/docs/cli") everywhere in the code; these turn one into a link and
// the address bar's path back into one.

/** "/duet", or "" if the site is ever served from a domain's root. */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

/** A page's path, or a file in public/, as a link on this site. */
export const url = (path: string) => BASE + path;

/** The page a URL path is for: "/duet/docs/cli" → "/docs/cli". */
export function pagePath(pathname: string): string {
  const path = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  return path.replace(/\.html$/, "").replace(/\/$/, "") || "/";
}
