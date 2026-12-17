// The editor's own light or dark: its bar, panels, menus and code, never the
// page being edited (that's the project's theme). Chosen in View (the
// Devices bar), else the machine's, and kept for every project on this
// address. The device's editor and the one around it follow one choice:
// they share the page's storage, and say when it changes.
import { useEffect, useState } from "react";

export type EditorTheme = "light" | "dark";
export type ThemeChoice = EditorTheme | "system";

const KEY = "duet-editor-theme";
const EVENT = "duet-editor-theme";

const dark = () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined);

export function themeChoice(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

export function chooseTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* not kept: this page only */
  }
  // This window, and the device's (or the one around it), at once.
  const tell = (w: Window) => w.dispatchEvent(new CustomEvent(EVENT));
  tell(window);
  try {
    if (window.parent !== window) tell(window.parent);
    document.querySelectorAll("iframe").forEach((frame) => frame.contentWindow && tell(frame.contentWindow));
    document.querySelector("duet-editor")?.shadowRoot?.querySelectorAll("iframe").forEach((frame) => frame.contentWindow && tell(frame.contentWindow));
  } catch {
    /* another site's frame */
  }
}

const resolve = (choice: ThemeChoice): EditorTheme => (choice === "system" ? (dark()?.matches ? "dark" : "light") : choice);

/** The editor's theme as drawn, what was chosen, and a way to choose. */
export function useEditorTheme(): { theme: EditorTheme; choice: ThemeChoice; choose: (choice: ThemeChoice) => void } {
  const [choice, setChoice] = useState<ThemeChoice>(themeChoice);
  const [theme, setTheme] = useState<EditorTheme>(() => resolve(themeChoice()));
  useEffect(() => {
    const changed = () => {
      const next = themeChoice();
      setChoice(next);
      setTheme(resolve(next));
    };
    const query = dark();
    window.addEventListener(EVENT, changed);
    window.addEventListener("storage", changed);
    query?.addEventListener("change", changed);
    return () => {
      window.removeEventListener(EVENT, changed);
      window.removeEventListener("storage", changed);
      query?.removeEventListener("change", changed);
    };
  }, []);
  return { theme, choice, choose: chooseTheme };
}

/**
 * Puts the theme on the editor's shadow hosts, where its tokens are
 * switched (:host([data-theme="dark"])): this page's, and, in a device, the
 * one around it, whose shadow root draws this editor's bar and panels.
 */
export function applyEditorTheme(theme: EditorTheme) {
  const hosts: Element[] = [];
  const own = document.querySelector("duet-editor");
  if (own) hosts.push(own);
  try {
    const around = window.parent !== window ? window.parent.document.querySelector("duet-editor") : null;
    if (around) hosts.push(around);
  } catch {
    /* another site around it */
  }
  for (const host of hosts) host.setAttribute("data-theme", theme);
}
