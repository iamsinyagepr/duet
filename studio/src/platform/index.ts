import type { KeyValue, Platform } from "./types";
import { createWebPlatform } from "./web";

export type { KeyValue, Platform } from "./types";

let current: Platform = createWebPlatform();

/** Where the app is running. The web until `initPlatform` finds the desktop shell. */
export function platform(): Platform {
  return current;
}

/** True inside the desktop app (Tauri puts this on the window before any script). */
export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Called once, before the app renders: on desktop, loads the desktop
 * implementation (a separate chunk the web never downloads) and reads the
 * keychain into memory so `secrets.get` can stay synchronous.
 */
export async function initPlatform(): Promise<Platform> {
  if (isDesktop()) {
    const { createDesktopPlatform } = await import("./desktop");
    current = await createDesktopPlatform();
  }
  return current;
}

/** Remembered UI, wherever the app runs. See `Platform.storage`. */
export const storage: KeyValue = {
  get: (key) => current.storage.get(key),
  set: (key, value) => current.storage.set(key, value),
  remove: (key) => current.storage.remove(key),
};

/** Credentials, wherever the app runs. See `Platform.secrets`. */
export const secrets: KeyValue = {
  get: (key) => current.secrets.get(key),
  set: (key, value) => current.secrets.set(key, value),
  remove: (key) => current.secrets.remove(key),
};
