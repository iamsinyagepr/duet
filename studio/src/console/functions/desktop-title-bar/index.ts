import { type PointerEvent as ReactPointerEvent, useState, useEffect } from "react";
import type { Frame, Os } from "../../../components/DesktopTitleBar";

/**
 * A header's empty space moves the window: from a pointer-down that isn't on
 * a control. The move starts once the pointer moves while pressed, not on the
 * press: Windows' move loop would swallow the second click of a double click.
 */
export function moveWindowFrom(event: ReactPointerEvent<HTMLElement>, frame: Frame) {
  if (event.button !== 0 || (event.target as Element).closest("button, a, select, input, [role=menu]")) return;
  const start = { x: event.screenX, y: event.screenY };
  const header = event.currentTarget;
  const move = (moved: PointerEvent) => {
    if (Math.abs(moved.screenX - start.x) + Math.abs(moved.screenY - start.y) < 4) return;
    stop();
    void frame.startMoving();
  };
  const stop = () => {
    header.removeEventListener("pointermove", move);
    header.removeEventListener("pointerup", stop);
  };
  header.addEventListener("pointermove", move);
  header.addEventListener("pointerup", stop);
}

/** Whether the window is maximized, kept current. */
export function useMaximized(frame: Frame) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let stop: (() => void) | undefined;
    void frame.isMaximized().then(setMaximized);
    void frame.onMaximizedChange(setMaximized).then((unsubscribe) => (stop = unsubscribe));
    return () => stop?.();
  }, [frame]);
  return maximized;
}

/** Which system's window buttons to draw. `upskale.titlebar-os` in the
 *  webview's storage overrides it, to see another system's on this one. */
export function titleBarOs(): Os {
  try {
    const forced = localStorage.getItem("upskale.titlebar-os");
    if (forced === "windows" || forced === "mac" || forced === "linux") return forced;
  } catch {
    /* No storage: go by the system. */
  }
  const platform = (
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent
  ).toLowerCase();
  return platform.includes("mac") ? "mac" : platform.includes("win") ? "windows" : "linux";
}

/** Where a page puts its own controls in the desktop title bar. */
export const TITLE_BAR_SLOT = "desktop-titlebar-slot";
/** Where the app's navigation goes (DesktopNav), after the app's mark. */
export const TITLE_BAR_NAV = "desktop-titlebar-nav";
/** Where a page's search went before it moved onto the page: unused now. */
export const TITLE_BAR_SEARCH = "desktop-titlebar-search";
/** Where the account goes: the right, just before the window's buttons. */
export const TITLE_BAR_ACCOUNT = "desktop-titlebar-account";

/** One of the desktop title bar's slots, or null in a browser (no title bar): portal into it. */
export function useTitleBarSlot(id: string = TITLE_BAR_SLOT): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(id)), [id]);
  return slot;
}
