import type { KeyValue, Platform } from "./types";
import { webFolders } from "./webFolders";
import { appUrl } from "../lib/appUrl";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The browser's storage, made safe: blocked or full storage is never an error. */
export function storageOf(store: Store | undefined): KeyValue {
  return {
    get(key) {
      try {
        return store?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        store?.setItem(key, value);
      } catch {
        /* Not remembered; the app carries on. */
      }
    },
    remove(key) {
      try {
        store?.removeItem(key);
      } catch {
        /* as above */
      }
    },
  };
}

function browserStorage(): Store | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    // Reading `localStorage` itself throws where site data is blocked.
    return undefined;
  }
}

/**
 * The browser. Secrets share `localStorage` with everything else, under the
 * keys they always had, so moving them behind this signs nobody out.
 */
export function createWebPlatform(store: Store | undefined = browserStorage()): Platform {
  const keyValue = storageOf(store);
  // Popups this page opened, by key.
  const popups = new Map<string, Window>();
  return {
    kind: "web",
    storage: keyValue,
    secrets: keyValue,
    // A browser tab doesn't sit in a tray; the dashboard's own queries are enough.
    runsBackgroundWork: false,
    folders: webFolders(),
    async openExternal(url) {
      window.open(url, "_blank", "noopener,noreferrer");
    },
    async openWindow(key, path, { width, height }) {
      const open = popups.get(key);
      if (open && !open.closed) {
        open.focus();
        return;
      }
      const popup = window.open(appUrl(path), key, `popup,width=${Math.round(width)},height=${Math.round(height)}`);
      if (!popup) throw new Error("The browser blocked the new window. Allow pop-ups for this site and try again.");
      popups.set(key, popup);
    },
    async closeWindow(key) {
      // From the popup itself (its name is its key), or from the page that opened it.
      if (window.name === key) {
        window.close();
        return;
      }
      popups.get(key)?.close();
      popups.delete(key);
    },
    pickFile(accept) {
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = accept.join(",");
        input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
        input.addEventListener("cancel", () => resolve(null), { once: true });
        input.click();
      });
    },
    async saveFile(name, data) {
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    },
    async notify(title, body) {
      if (typeof Notification === "undefined") return;
      if (Notification.permission === "default") await Notification.requestPermission();
      if (Notification.permission === "granted") new Notification(title, { body });
    },
  };
}
