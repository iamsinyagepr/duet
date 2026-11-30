/**
 * Studio's keyboard and mouse shortcuts: one list that both drives the key
 * handler (StudioWorkspace) and documents itself (the shortcuts drawer), so
 * the two can't disagree. Ctrl means Cmd on a Mac.
 */
export type StudioCommand =
  | "undo"
  | "redo"
  | "add"
  | "duplicate"
  | "delete"
  | "moveUp"
  | "moveDown"
  | "canvas"
  | "tree"
  | "code"
  | "recenter"
  | "zoomIn"
  | "zoomOut"
  | "fold"
  | "inspect"
  | "device"
  | "switcher"
  | "search"
  | "save"
  | "help";

export interface Shortcut<C extends string = StudioCommand> {
  command?: C;
  /** As shown: ["Ctrl", "Z"]. */
  keys: string[];
  /** Another way to press it. */
  alternative?: string[];
  label: string;
  group: "Editing" | "Canvas" | "Views" | "Preview" | "Files" | "Mouse" | "Help" | "Add" | "Navigate";
  /** Where it doesn't apply, for the drawer: e.g. "not in the code editor". */
  note?: string;
}

export const SHORTCUTS: Shortcut[] = [
  { command: "undo", keys: ["Ctrl", "Z"], label: "Undo", group: "Editing" },
  { command: "redo", keys: ["Ctrl", "Y"], alternative: ["Ctrl", "Shift", "Z"], label: "Redo", group: "Editing" },
  { command: "duplicate", keys: ["Ctrl", "Shift", "D"], label: "Duplicate the selected widget", group: "Editing" },
  { command: "delete", keys: ["Delete"], label: "Delete the selected widget", group: "Editing", note: "from the tree" },
  { command: "moveUp", keys: ["Alt", "↑"], label: "Move the selected widget up", group: "Editing", note: "not in the code editor" },
  { command: "moveDown", keys: ["Alt", "↓"], label: "Move the selected widget down", group: "Editing", note: "not in the code editor" },
  { command: "add", keys: ["Ctrl", "A"], label: "Add a property, state, option or condition", group: "Canvas", note: "outside text fields and the code editor" },
  { command: "recenter", keys: ["Ctrl", "0"], label: "Back to the cards", group: "Canvas" },
  { command: "zoomIn", keys: ["Alt", "="], label: "Zoom the canvas in", group: "Canvas" },
  { command: "zoomOut", keys: ["Alt", "-"], label: "Zoom the canvas out", group: "Canvas" },
  { command: "canvas", keys: ["Ctrl", "1"], label: "Canvas view", group: "Views" },
  { command: "tree", keys: ["Ctrl", "2"], label: "Tree view", group: "Views" },
  { command: "code", keys: ["Ctrl", "3"], label: "Code view", group: "Views" },
  { command: "fold", keys: ["Ctrl", "D"], label: "Fold or unfold the preview", group: "Preview", note: "not in the code editor" },
  { command: "inspect", keys: ["Ctrl", "I"], label: "Turn Inspect on or off", group: "Preview", note: "not in the code editor" },
  { command: "device", keys: ["Ctrl", "R"], label: "Next preview size: phone, tablet, desktop", group: "Preview" },
  { command: "search", keys: ["Ctrl", "K"], label: "Search the Duet reference and guides", group: "Help" },
  { command: "switcher", keys: ["Ctrl", "P"], label: "Find a page or component", group: "Files" },
  { command: "save", keys: ["Ctrl", "S"], label: "Save the draft", group: "Files" },
  { command: "help", keys: ["?"], label: "Show these shortcuts", group: "Help", note: "not while typing" },
  { keys: ["Ctrl", "Right-click"], label: "Open a shared component's tree", group: "Mouse", note: "in the tree or the preview" },
  { keys: ["Right-click"], label: "Add a property, state, option or condition", group: "Mouse", note: "on the empty canvas" },
  { keys: ["Ctrl", "Click"], label: "Open the component under the cursor", group: "Mouse", note: "in the code editor" },
  { keys: ["Ctrl", "Wheel"], label: "Zoom the canvas", group: "Mouse" },
];

export interface ShortcutTarget {
  /** Typing in a field: an input, a textarea, something editable. */
  typing: boolean;
  /** In the Duet code editor, which has its own keys for some of these. */
  code: boolean;
}

/** The command a key press asks for, or undefined. */
export function shortcutCommand(
  event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  target: ShortcutTarget,
): StudioCommand | undefined {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (mod && !event.altKey) {
    // The code editor and fields keep their own undo, multi-cursor (Ctrl+D)
    // and syntax selection (Ctrl+I).
    if ((key === "z" || key === "y") && (target.typing || target.code)) return undefined;
    if (key === "z") return event.shiftKey ? "redo" : "undo";
    if (key === "y") return "redo";
    if (key === "d" && event.shiftKey) return target.typing || target.code ? undefined : "duplicate";
    if (key === "d") return target.code ? undefined : "fold";
    if (key === "i") return target.code ? undefined : "inspect";
    if (key === "r" && !event.shiftKey) return "device";
    // Ctrl+A adds; in a field or the code editor it still selects all.
    if (key === "a" && !event.shiftKey) return target.typing || target.code ? undefined : "add";
    if (key === "0" || event.code === "Digit0") return "recenter";
    if (key === "1" || event.code === "Digit1") return "canvas";
    if (key === "2" || event.code === "Digit2") return "tree";
    if (key === "3" || event.code === "Digit3") return "code";
    if (key === "k") return "search";
    if (key === "p") return "switcher";
    if (key === "s") return "save";
    return undefined;
  }
  if (event.altKey && !mod) {
    if (target.typing || target.code) return undefined;
    if (key === "ArrowUp") return "moveUp";
    if (key === "ArrowDown") return "moveDown";
    if (key === "=" || key === "+" || event.code === "Equal") return "zoomIn";
    if (key === "-" || event.code === "Minus") return "zoomOut";
    return undefined;
  }
  if (!mod && !event.altKey && !target.typing && !target.code) {
    if (key === "?") return "help";
    if (key === "Delete") return "delete";
  }
  return undefined;
}
