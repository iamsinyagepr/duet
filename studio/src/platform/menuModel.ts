import { BRAND_SHORTCUTS } from "../lib/studio/brandShortcuts";
import { SHORTCUTS, type Shortcut } from "../lib/studio/shortcuts";
import { STORE_SHORTCUTS } from "../lib/studio/storeShortcuts";
import { APP_NAME } from "./edition";

/**
 * The desktop menu bar's page menu, from the same shortcut lists that drive
 * each page's keys and its "?" drawer (DESKTOP.md: "the drawer and the menu
 * can't disagree"). Choosing an item replays its keys in the page, so the
 * page's own handler does the work. No Tauri imports: tested in Node.
 */

export interface MenuEntry {
  /** "page:<index into the list>", what the menu sends back. */
  id: string;
  label: string;
  /** Shown beside the label ("Ctrl+Shift+D"). Not a native accelerator: a
   *  native Ctrl+A would take select-all away from every text field. */
  keys: string;
}

export interface PageMenu {
  title: string;
  groups: { name: string; items: MenuEntry[] }[];
}

type AnyShortcut = Shortcut<string>;

/** One menu of the desktop header: File, View, the page's, Window, Help. */
export interface HeaderMenu {
  title: string;
  /** null: a separator. */
  items: (MenuEntry | null)[];
}

/**
 * The app's own menus, around the page's. Their ids are run by Rust's menu
 * handler (`menu_run`), except the window's own (minimize, maximize) and
 * "help", which the page does itself.
 */
export const APP_MENUS: { before: HeaderMenu[]; after: HeaderMenu[] } = {
  before: [
    {
      title: "File",
      items: [
        { id: "new-window", label: "New window", keys: "Ctrl+Shift+N" },
        { id: "close-window", label: "Close window", keys: "Ctrl+W" },
        null,
        { id: "quit", label: `Quit ${APP_NAME}`, keys: "Ctrl+Q" },
      ],
    },
    {
      title: "View",
      items: [
        { id: "reload", label: "Reload", keys: "F5" },
        { id: "fullscreen", label: "Full screen", keys: "F11" },
      ],
    },
  ],
  after: [
    {
      title: "Window",
      items: [
        { id: "minimize", label: "Minimize", keys: "" },
        { id: "maximize", label: "Maximize or restore", keys: "" },
      ],
    },
    {
      title: "Help",
      items: [
        { id: "help", label: "Keyboard shortcuts", keys: "" },
        null,
        { id: "docs", label: "Documentation", keys: "" },
        { id: "contact", label: "Get in touch", keys: "" },
      ],
    },
  ],
};

/** The header's menus at `pathname`: the app's, with the page's in the middle. */
export function headerMenusFor(pathname: string): HeaderMenu[] {
  const page = pageMenuFor(pathname);
  const middle: HeaderMenu[] = page
    ? [{ title: page.title, items: page.groups.flatMap((group, index) => [...(index ? [null] : []), ...group.items]) }]
    : [];
  return [...APP_MENUS.before, ...middle, ...APP_MENUS.after];
}

/** Which page's keys apply at `pathname`, if any. */
export function shortcutsFor(pathname: string): { title: string; list: AnyShortcut[] } | null {
  if (/^\/app\/studio\/projects\/[^/]+\/?$/.test(pathname)) return { title: "Studio", list: SHORTCUTS };
  if (/^\/app\/[^/]+\/instances\/[^/]+\/franchises\/[^/]+\/?$/.test(pathname)) return { title: "Brand", list: BRAND_SHORTCUTS };
  if (/^\/app\/[^/]+\/instances\/[^/]+\/stores\/[^/]+\/?$/.test(pathname)) return { title: "Store", list: STORE_SHORTCUTS };
  return null;
}

/** The page menu for `pathname`: its shortcuts by group, in list order. */
export function pageMenuFor(pathname: string): PageMenu | null {
  const page = shortcutsFor(pathname);
  if (!page) return null;
  const groups: PageMenu["groups"] = [];
  page.list.forEach((shortcut, index) => {
    // A row that only documents a key ("Type" to search) has nothing to run.
    if (!shortcut.command) return;
    let group = groups.find((candidate) => candidate.name === shortcut.group);
    if (!group) groups.push((group = { name: shortcut.group, items: [] }));
    group.items.push({
      id: "page:" + index,
      label: shortcut.label + (shortcut.note ? ` (${shortcut.note})` : ""),
      keys: shortcut.keys.join("+"),
    });
  });
  return { title: page.title, groups };
}

const KEY_NAMES: Record<string, string> = {
  "↑": "ArrowUp",
  "↓": "ArrowDown",
  "←": "ArrowLeft",
  "→": "ArrowRight",
};

export interface ReplayedKey {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** The key press that runs `keys` (["Ctrl", "Shift", "D"]) in a page handler. */
export function keyEventFor(keys: string[]): ReplayedKey {
  const modifiers = new Set(keys.slice(0, -1));
  const last = keys[keys.length - 1] ?? "";
  const key = KEY_NAMES[last] ?? (last.length === 1 ? last.toLowerCase() : last);
  return {
    key,
    ctrlKey: modifiers.has("Ctrl"),
    shiftKey: modifiers.has("Shift"),
    altKey: modifiers.has("Alt"),
  };
}

/**
 * The app's own keys, the ones a browser keeps for itself: New window, Close
 * window, Quit, Full screen. Caught in the page and run by Rust's menu
 * handler (`menu_run`): on Windows a native menu accelerator never fires while
 * the webview has the keyboard, and none of these is a page shortcut.
 */
export function appCommandFor(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): string | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (event.altKey) return null;
  if (mod && event.shiftKey && key === "n") return "new-window";
  if (mod && !event.shiftKey && key === "w") return "close-window";
  if (mod && !event.shiftKey && key === "q") return "quit";
  if (!mod && !event.shiftKey && key === "F11") return "fullscreen";
  return null;
}

/** Help → Keyboard shortcuts: the page's own help key (Studio's is "?", the
 *  brand and store editors' Ctrl+/), from its list. */
export function helpReplayFor(pathname: string): ReplayedKey {
  const help = shortcutsFor(pathname)?.list.find((shortcut) => shortcut.command === "help");
  return keyEventFor(help?.keys ?? ["Ctrl", "/"]);
}

/** The key press for a menu item's id at `pathname`, or null if it's stale. */
export function replayFor(pathname: string, id: string): ReplayedKey | null {
  const page = shortcutsFor(pathname);
  const index = Number(id.replace(/^page:/, ""));
  const shortcut = page?.list[index];
  return shortcut?.command ? keyEventFor(shortcut.keys) : null;
}
