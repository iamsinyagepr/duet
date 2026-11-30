import { validSnapshot } from "../lib/studio/localRepository";
import type { StudioRepository } from "../lib/studio/repository";
import type { StorageMode, StudioSnapshot } from "../lib/studio/types";
import type { Invoke, SharedKeyValue } from "./keychain";
import type { KeyValue } from "./types";

/**
 * The desktop app's own database (src-tauri/src/store.rs, SQLite in the app's
 * data folder) behind the platform's `storage` and Studio's repository. Kept
 * free of Tauri imports so the tests can hand it a fake `invoke`.
 */

/** Read straight from the webview's storage by console.html's pre-paint
 *  script (the theme, before any of the app has loaded), so kept there too. */
const MIRRORED = new Set(["upskale.theme"]);
/** Set once the webview's remembered UI has been copied in. */
export const MIGRATED_MARKER = "__desktop.migrated-from-webview";
/** Credentials: the keychain's, never copied into the database. */
const isSecret = (key: string) => key === "upskale.session" || key.startsWith("upskale.tenant.");

/** What the webview's own storage offers to copy across on first launch. */
export interface WebviewStorage extends KeyValue {
  keys(): string[];
}

export async function sqliteStorage(invoke: Invoke, webview: WebviewStorage): Promise<SharedKeyValue> {
  const values = new Map(Object.entries(await invoke<Record<string, string>>("store_load")));
  let queue = Promise.resolve();
  const persist = (command: string, args: Record<string, unknown>) => {
    queue = queue
      .then(() => invoke<void>(command, args))
      .catch((error) => console.error(`store: ${command} failed`, error));
  };

  if (!values.has(MIGRATED_MARKER)) {
    for (const key of webview.keys()) {
      if (isSecret(key) || values.has(key)) continue;
      const value = webview.get(key);
      if (value === null) continue;
      values.set(key, value);
      persist("store_set", { key, value });
    }
    values.set(MIGRATED_MARKER, new Date().toISOString());
    persist("store_set", { key: MIGRATED_MARKER, value: values.get(MIGRATED_MARKER) });
  }

  return {
    get: (key) => values.get(key) ?? null,
    set(key, value) {
      values.set(key, value);
      if (MIRRORED.has(key)) webview.set(key, value);
      persist("store_set", { key, value });
    },
    remove(key) {
      values.delete(key);
      if (MIRRORED.has(key)) webview.remove(key);
      persist("store_remove", { key });
    },
    receive(key, value) {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}

const empty = (): StudioSnapshot => ({ schemaVersion: 1, projects: [], library: [] });

/**
 * Studio's projects in the database. The first load for an account with
 * nothing there yet brings across what this computer's browser storage
 * (IndexedDB, `legacy`) held, so nobody loses drafts by moving to desktop.
 * The IndexedDB copy is left as it was.
 */
export class DesktopStudioRepository implements StudioRepository {
  mode: StorageMode = "device";

  constructor(
    private invoke: Invoke,
    private accountId: string,
    private legacy: StudioRepository,
  ) {}

  async load(): Promise<StudioSnapshot> {
    try {
      const saved = await this.invoke<string | null>("studio_load", { accountId: this.accountId });
      if (saved !== null) {
        const snapshot: unknown = JSON.parse(saved);
        if (!validSnapshot(snapshot, this.accountId)) throw new Error("Saved Studio data could not be read");
        return snapshot;
      }
      // Studio used to keep projects per signed-in account: the projects
      // this computer kept for any of them are this device's now.
      const adopted = await this.adoptOthers();
      if (adopted.projects.length) {
        await this.save(adopted);
        return adopted;
      }
      const old = await this.legacy.load();
      if (old.projects.length || old.library.length) {
        const mine = { ...old, projects: old.projects.map((project) => ({ ...project, accountId: this.accountId })) };
        await this.save(mine);
        return mine;
      }
      return empty();
    } catch (error) {
      console.error("studio: could not load from the app's database", error);
      this.mode = "memory";
      return empty();
    }
  }

  /** Every other owner's projects, re-owned by this one: the newest copy of each project, once. */
  private async adoptOthers(): Promise<StudioSnapshot> {
    const others = await this.invoke<string[]>("studio_load_others", { accountId: this.accountId }).catch(() => [] as string[]);
    const seen = new Set<string>();
    const projects: StudioSnapshot["projects"] = [];
    for (const text of others) {
      try {
        const snapshot = JSON.parse(text) as StudioSnapshot;
        for (const project of snapshot.projects ?? []) {
          if (seen.has(project.id)) continue;
          seen.add(project.id);
          projects.push({ ...project, accountId: this.accountId });
        }
      } catch {
        // One unreadable snapshot doesn't keep the others from coming across.
      }
    }
    return { schemaVersion: 1, projects, library: [] };
  }

  async save(snapshot: StudioSnapshot): Promise<void> {
    if (!validSnapshot(snapshot, this.accountId)) throw new Error("This draft could not be saved");
    if (this.mode === "memory") return;
    try {
      await this.invoke<void>("studio_save", { accountId: this.accountId, snapshot: JSON.stringify(snapshot) });
    } catch (error) {
      console.error("studio: could not save to the app's database", error);
      this.mode = "memory";
    }
  }
}
