import type { Shortcut, ShortcutTarget } from "./shortcuts";

/**
 * The store editor's keys: one list that drives the key handler and documents
 * itself in the shortcuts drawer. Ctrl (Cmd on a Mac) plus a key, like the
 * brand editor's, and only keys a page may take.
 */
export type StoreCommand = "store" | "section" | "previous" | "next" | "save" | "openClose" | "help";

export const STORE_SHORTCUTS: Shortcut<StoreCommand>[] = [
  { command: "store", keys: ["Ctrl", "K"], label: "Switch store", group: "Navigate" },
  { command: "section", keys: ["Ctrl", "E"], label: "Choose a section", group: "Navigate" },
  { command: "previous", keys: ["Ctrl", "↑"], label: "Previous section", group: "Navigate", note: "outside text fields" },
  { command: "next", keys: ["Ctrl", "↓"], label: "Next section", group: "Navigate", note: "outside text fields" },
  { command: "save", keys: ["Ctrl", "S"], label: "Save changes", group: "Editing", note: "Delivery, Payments, Trading, Profile" },
  { command: "openClose", keys: ["Ctrl", "O"], label: "Open or close the store", group: "Editing" },
  { command: "help", keys: ["Ctrl", "/"], label: "Show these shortcuts", group: "Help" },
  { keys: ["Type"], label: "Search the store list", group: "Help", note: "once it's open, with many stores" },
];

/** The command a key press asks for, or undefined. Always Ctrl (or Cmd), never Alt or Shift. */
export function storeShortcutCommand(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  target: Pick<ShortcutTarget, "typing">,
): StoreCommand | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return undefined;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  // A field keeps moving by paragraph.
  if (target.typing && (key === "ArrowUp" || key === "ArrowDown")) return undefined;
  const commands: Record<string, StoreCommand> = {
    k: "store",
    e: "section",
    ArrowUp: "previous",
    ArrowDown: "next",
    s: "save",
    o: "openClose",
    "/": "help",
  };
  return commands[key];
}
