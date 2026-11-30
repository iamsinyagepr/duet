import type { Shortcut, ShortcutTarget } from "./shortcuts";

/**
 * The brand editor's keys: one list that drives the key handler and documents
 * itself in the shortcuts drawer, like the Studio's. Every one is Ctrl (Cmd on
 * a Mac) plus a key, and only keys a page may take: Ctrl+N, Ctrl+T and Ctrl+W
 * belong to the browser and can't be caught, so new items use P and E.
 */
export type BrandCommand =
  | "add"
  | "product"
  | "section"
  | "optionGroup"
  | "option"
  | "stock"
  | "stockDrawer"
  | "search"
  | "previous"
  | "next"
  | "help";

export const BRAND_SHORTCUTS: Shortcut<BrandCommand>[] = [
  { command: "add", keys: ["Ctrl", "A"], label: "Open the Add menu", group: "Add", note: "outside text fields" },
  { command: "product", keys: ["Ctrl", "P"], label: "New product", group: "Add" },
  { command: "section", keys: ["Ctrl", "E"], label: "New section", group: "Add" },
  { command: "optionGroup", keys: ["Ctrl", "O"], label: "Link an option group", group: "Add", note: "with an item open" },
  { command: "option", keys: ["Ctrl", "I"], label: "Add or show an option", group: "Add", note: "with an item open" },
  { command: "stock", keys: ["Ctrl", "L"], label: "Use stock in the item", group: "Add", note: "with an item open" },
  { command: "stockDrawer", keys: ["Ctrl", "S"], label: "Open or close the stock drawer", group: "Navigate" },
  { command: "search", keys: ["Ctrl", "K"], label: "Search the items", group: "Navigate" },
  { command: "previous", keys: ["Ctrl", "↑"], label: "Previous item", group: "Navigate", note: "outside text fields" },
  { command: "next", keys: ["Ctrl", "↓"], label: "Next item", group: "Navigate", note: "outside text fields" },
  { command: "help", keys: ["Ctrl", "/"], label: "Show these shortcuts", group: "Help" },
  { keys: ["Right-click"], label: "Link options, an option or stock", group: "Mouse", note: "on the item, a group or an option" },
  { keys: ["Type"], label: "Search a menu's list", group: "Mouse", note: "in Options, Option and Stock" },
];

/** The menus' hint for a command's keys: "Ctrl+O". */
export function brandShortcutHint(command: BrandCommand): string {
  const shortcut = BRAND_SHORTCUTS.find((item) => item.command === command);
  return shortcut ? shortcut.keys.join("+") : "";
}

/**
 * The command a key press asks for, or undefined. Always Ctrl (or Cmd) and
 * never Alt or Shift. In a text field they still work, except the two a field
 * needs for itself: select all, and moving by paragraph.
 */
export function brandShortcutCommand(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  target: Pick<ShortcutTarget, "typing">,
): BrandCommand | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return undefined;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (target.typing && (key === "a" || key === "ArrowUp" || key === "ArrowDown")) return undefined;
  const commands: Record<string, BrandCommand> = {
    a: "add",
    p: "product",
    e: "section",
    o: "optionGroup",
    i: "option",
    l: "stock",
    s: "stockDrawer",
    k: "search",
    "/": "help",
    ArrowUp: "previous",
    ArrowDown: "next",
  };
  return commands[key];
}

/** The item before or after [current] in [order], wrapping round. */
export function stepItem(order: string[], current: string | undefined, step: 1 | -1): string | undefined {
  if (!order.length) return undefined;
  const index = current ? order.indexOf(current) : -1;
  if (index < 0) return order[step === 1 ? 0 : order.length - 1];
  return order[(index + step + order.length) % order.length];
}
