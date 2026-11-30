import { validAppFiles } from "./appFiles";
import type { StudioRepository } from "./repository";
import {
  MAX_SOURCE_BYTES,
  sourceBytes,
  type StorageMode,
  type StudioSnapshot,
} from "./types";

const memory = new Map<string, StudioSnapshot>();
const empty = (): StudioSnapshot => ({
  schemaVersion: 1,
  projects: [],
  library: [],
});
let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("upskale-studio", 1);
      let finished = false;
      const timer = window.setTimeout(() => {
        finished = true;
        reject(new Error("Storage timed out"));
      }, 4000);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("accounts");
      request.onblocked = () => {
        window.clearTimeout(timer);
        finished = true;
        reject(new Error("Storage unavailable"));
      };
      request.onerror = () => {
        window.clearTimeout(timer);
        finished = true;
        reject(request.error);
      };
      request.onsuccess = () => {
        window.clearTimeout(timer);
        if (finished) {
          request.result.close();
          return;
        }
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          database = undefined;
        };
        resolve(db);
      };
    });
    database.catch(() => {
      database = undefined;
    });
  }
  return database;
}
function validPreview(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const preview = value as Record<string, unknown>;
  return (
    typeof preview.variant === "string" &&
    [
      "standard",
      "no-image",
      "no-description",
      "long-name",
      "discounted",
      "unavailable",
      "needs-selection",
      "empty",
      "single",
      "many",
    ].includes(String(preview.fixture)) &&
    ["mobile", "tablet", "desktop"].includes(String(preview.device)) &&
    ["light", "dark"].includes(String(preview.theme)) &&
    typeof preview.columns === "number" &&
    Number.isInteger(preview.columns) &&
    preview.columns >= 1 &&
    preview.columns <= 4 &&
    typeof preview.showDescription === "boolean" &&
    typeof preview.rounded === "boolean" &&
    (preview.values === undefined ||
      (preview.values !== null &&
        typeof preview.values === "object" &&
        !Array.isArray(preview.values) &&
        Object.entries(preview.values).length <= 48 &&
        Object.entries(preview.values).every(
          ([name, value]) =>
            /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
            !["__proto__", "constructor", "prototype"].includes(name) &&
            (typeof value === "boolean" ||
              (typeof value === "number" && Number.isFinite(value)) ||
              (typeof value === "string" && value.length <= 2000)),
        )))
  );
}
function validDetails(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.description === "string" &&
    typeof item.exampleId === "string" &&
    typeof item.source === "string" &&
    sourceBytes(item.source) <= MAX_SOURCE_BYTES &&
    typeof item.createdAt === "string" &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    validAppFiles(item) &&
    validPreview(item.preview)
  );
}
export function validSnapshot(
  value: unknown,
  accountId: string,
): value is StudioSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as StudioSnapshot;
  return (
    snapshot.schemaVersion === 1 &&
    Array.isArray(snapshot.projects) &&
    Array.isArray(snapshot.library) &&
    snapshot.library.every((id) => typeof id === "string") &&
    snapshot.projects.every(
      (project) =>
        validDetails(project) &&
        project.accountId === accountId &&
        ["component", "template"].includes(project.type) &&
        typeof project.updatedAt === "string" &&
        Number.isFinite(Date.parse(project.updatedAt)) &&
        Array.isArray(project.revisions) &&
        project.revisions.length <= 50 &&
        project.revisions.every(
          (revision) =>
            validDetails(revision) && typeof revision.label === "string",
        ),
    )
  );
}
/** No account/session credentials are stored in the Studio database. */
export class LocalStudioRepository implements StudioRepository {
  mode: StorageMode = "device";
  constructor(private accountId: string) {}
  async load(): Promise<StudioSnapshot> {
    try {
      const db = await openDatabase();
      const snapshot = await new Promise<unknown>((resolve, reject) => {
        const transaction = db.transaction("accounts", "readonly");
        const request = transaction
          .objectStore("accounts")
          .get(`v1:${this.accountId}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.onabort = () => reject(transaction.error);
      });
      if (snapshot === undefined)
        return structuredClone(memory.get(this.accountId) ?? empty());
      if (!validSnapshot(snapshot, this.accountId))
        throw new Error("Saved Studio data could not be read");
      memory.set(this.accountId, structuredClone(snapshot));
      return snapshot;
    } catch {
      this.mode = "memory";
      return structuredClone(memory.get(this.accountId) ?? empty());
    }
  }
  async save(snapshot: StudioSnapshot): Promise<void> {
    if (!validSnapshot(snapshot, this.accountId))
      throw new Error("This draft could not be saved");
    memory.set(this.accountId, structuredClone(snapshot));
    if (this.mode === "memory") return;
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("accounts", "readwrite");
        transaction
          .objectStore("accounts")
          .put(snapshot, `v1:${this.accountId}`);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } catch {
      this.mode = "memory";
    }
  }
}
