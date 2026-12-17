// Whether edits are locked to the device's size (lib/studio/viewportLock.ts):
// switched by the button above the device in Devices, read by the editor in
// the device's frame. Kept in localStorage, so both windows (the page and
// the device's frame, one origin) see it, and it lasts between visits.
import { useEffect, useState } from "react";

const KEY = "duet-viewport-lock";
const CHANGED = "duet-viewport-lock";

export function viewportLocked(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setViewportLocked(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "");
  } catch {
    /* not kept */
  }
  // This window hears it here; others (the device's frame) by the storage event.
  window.dispatchEvent(new Event(CHANGED));
}

export function useViewportLocked(): boolean {
  const [on, setOn] = useState(viewportLocked);
  useEffect(() => {
    const read = () => setOn(viewportLocked());
    const storage = (event: StorageEvent) => {
      if (event.key === KEY) read();
    };
    window.addEventListener(CHANGED, read);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener(CHANGED, read);
      window.removeEventListener("storage", storage);
    };
  }, []);
  return on;
}

/** The window's width, as it changes. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const measure = () => setWidth(window.innerWidth);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return width;
}
