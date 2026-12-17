/**
 * Project folders in the browser: the File System Access API (Chrome and
 * Edge), the folder chosen once and its handle remembered in this browser's
 * IndexedDB, so a reload opens the same folder (after one click to allow it
 * again: browsers ask on each visit). Nothing leaves the computer.
 */
import { isFolderProjectFile } from "../lib/studio/projectFolder";
import type { FolderFile, FolderRef, ProjectFolders } from "./types";

type Handle = FileSystemDirectoryHandle & {
  queryPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
  values?(): AsyncIterable<FileSystemHandle>;
};

const DB = "duet-studio-folders";
const STORE = "handles";

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function remember(id: string, handle: Handle) {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function handleOf(id: string): Promise<Handle> {
  const db = await database();
  const handle = await new Promise<Handle | undefined>((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as Handle | undefined);
    request.onerror = () => reject(request.error);
  });
  if (!handle) throw new Error("This browser no longer remembers that folder: open it again.");
  return handle;
}

async function permitted(handle: Handle, ask: boolean): Promise<boolean> {
  const options = { mode: "readwrite" as const };
  if ((await handle.queryPermission?.(options)) === "granted") return true;
  if (!ask) return false;
  return (await handle.requestPermission?.(options)) === "granted";
}

async function ready(id: string): Promise<Handle> {
  const handle = await handleOf(id);
  if (!(await permitted(handle, false))) throw new Error("Allow Duet Studio to use this folder again (the browser asks after a reload).");
  return handle;
}

async function entries(dir: Handle): Promise<FileSystemHandle[]> {
  const out: FileSystemHandle[] = [];
  if (!dir.values) return out;
  for await (const entry of dir.values()) out.push(entry);
  return out;
}

/** Whether readAll goes into a folder: one a project's files are in. */
export function folderToRead(path: string): boolean {
  const parts = path.split("/");
  if (parts.length === 1) return ["pages", "components", "messages", "data", "packages"].includes(parts[0]);
  if (parts[0] === "data") return parts.length <= 4;
  return parts[0] === "packages" && (parts.length === 2 || (parts.length === 3 && parts[2] === "components"));
}

async function readAll(dir: Handle, prefix: string, out: FolderFile[]) {
  for (const entry of await entries(dir)) {
    const path = prefix + entry.name;
    if (entry.kind === "directory") {
      // Only the folders a project's files are in: never node_modules, .git, dist…
      // data/ and packages/ go deeper (data/menus/…, packages/<name>/components/).
      if (folderToRead(path)) await readAll(entry as Handle, path + "/", out);
      continue;
    }
    if (!isFolderProjectFile(path)) continue;
    const file = await (entry as FileSystemFileHandle).getFile();
    out.push({ path, content: await file.text() });
  }
}

async function directoryFor(root: Handle, path: string, create: boolean): Promise<{ dir: Handle; name: string }> {
  const parts = path.split("/");
  const name = parts.pop()!;
  let dir = root;
  for (const part of parts) dir = (await dir.getDirectoryHandle(part, { create })) as Handle;
  return { dir, name };
}

/** Folder access here, or undefined when this browser has none. */
export function webFolders(): ProjectFolders {
  // Absent outside a browser (tests), and in browsers without folder access.
  const host = typeof window === "undefined" ? undefined : (window as unknown as { showDirectoryPicker?: (options?: { mode?: "readwrite"; id?: string }) => Promise<Handle> });
  return {
    available: typeof host?.showDirectoryPicker === "function" && typeof indexedDB !== "undefined",
    async pick() {
      if (!host?.showDirectoryPicker) throw new Error("This browser can't open folders: use Chrome or Edge, or the desktop app.");
      let handle: Handle;
      try {
        handle = await host.showDirectoryPicker({ mode: "readwrite", id: "duet-project" });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return null;
        throw error;
      }
      const id = crypto.randomUUID();
      await remember(id, handle);
      return { id, name: handle.name } satisfies FolderRef;
    },
    async read(folder) {
      const out: FolderFile[] = [];
      await readAll(await ready(folder.id), "", out);
      return out.sort((a, b) => a.path.localeCompare(b.path));
    },
    async write(folder, write, remove) {
      const root = await ready(folder.id);
      for (const file of write) {
        const { dir, name } = await directoryFor(root, file.path, true);
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await writable.write(file.content);
        await writable.close();
      }
      for (const path of remove) {
        try {
          const { dir, name } = await directoryFor(root, path, false);
          await dir.removeEntry(name);
        } catch {
          // Already gone: what it was asked for.
        }
      }
    },
    async grant(folder) {
      return permitted(await handleOf(folder.id), true);
    },
    async granted(folder) {
      try {
        return await permitted(await handleOf(folder.id), false);
      } catch {
        return false;
      }
    },
  };
}
