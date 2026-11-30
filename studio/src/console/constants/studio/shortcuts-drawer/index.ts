import { type Shortcut } from "../../../../lib/studio/shortcuts";

export const GROUPS: Shortcut["group"][] = ["Editing", "Canvas", "Views", "Preview", "Files", "Mouse", "Help"];
export const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
