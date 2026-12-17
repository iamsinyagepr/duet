// The project's pages by their routes: which one an address is, and where
// each was last seen (a route with $parameters needs one to open it).
import type { ProjectPage } from "../host/channel";

/** Kept for the tab, shared by the page's editor and every device's. */
const SEEN_KEY = "duet-editor:pages-seen";
/** The address the editor in a device is on: Devices opens the next device there. */
export const FRAME_ADDRESS_KEY = "duet-editor:frame-address";

const segments = (path: string) => path.split("/").filter(Boolean);

/** A route's parameters, in order: /stores/$storeId/items/$id → storeId, id. */
export function routeParams(route: string): string[] {
  return segments(route)
    .filter((segment) => segment.startsWith("$") && segment.length > 1)
    .map((segment) => segment.slice(1));
}

/**
 * How well a route matches a pathname: undefined if it doesn't, else higher
 * for more fixed segments (/stores/new beats /stores/$id). A lone $ takes the
 * rest of the path.
 */
export function routeScore(route: string, pathname: string): number | undefined {
  const want = segments(route);
  const have = segments(decodeURI(pathname));
  let score = 0;
  for (let index = 0; index < want.length; index++) {
    const segment = want[index];
    if (segment === "$") return score;
    if (index >= have.length) return undefined;
    if (segment.startsWith("$")) continue;
    if (segment !== have[index]) return undefined;
    score += 2;
  }
  return want.length === have.length ? score + 1 : undefined;
}

/** The page an address is, by its route. */
export function pageAt(pages: readonly ProjectPage[], pathname: string): ProjectPage | undefined {
  let best: ProjectPage | undefined;
  let bestScore = -1;
  for (const page of pages) {
    if (!page.path) continue;
    const score = routeScore(page.path, pathname);
    if (score !== undefined && score > bestScore) {
      best = page;
      bestScore = score;
    }
  }
  return best;
}

/** A route with its parameters filled in. */
export function fillRoute(route: string, values: Record<string, string>): string {
  return (
    "/" +
    segments(route)
      .map((segment) => (segment.startsWith("$") && segment.length > 1 ? encodeURIComponent(values[segment.slice(1)] ?? "") : segment))
      .join("/")
  );
}

/** Where each page was last seen, by its id. */
export function pagesSeen(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function rememberSeen(pageId: string, address: string): void {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify({ ...pagesSeen(), [pageId]: address }));
  } catch {
    /* not remembered */
  }
}
