import type { KeyValue } from "./types";

/** Tauri's `invoke`, passed in (tests pass a fake). */
export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** Removals the keychain hasn't confirmed yet (in webview storage: names only, never values). */
const PENDING = "upskale.keychain.pending-removals";

/**
 * The keychain, read once into memory so `get` stays synchronous (route
 * guards read the session before anything renders). Writes update memory at
 * once and reach the keychain in the background, in order.
 *
 * Tokens a person had from before (in the webview's storage) move to the
 * keychain the first time each is read, and are deleted from storage **only
 * once the keychain has them**: a failed write mustn't lose the token.
 *
 * **A removal is kept until the keychain confirms it** (REPORT.md S05). If
 * deleting fails (a locked keychain), the name is remembered and the delete
 * is tried again at the next start, before anything can read it: signing out
 * must not leave a credential behind that comes back on restart.
 */
/** A store whose value can also change in another window (see `receive`). */
export interface SharedKeyValue extends KeyValue {
  /** Another window changed `key` (null: removed). Updates memory only; it's already saved. */
  receive(key: string, value: string | null): void;
}

export async function keychainSecrets(invoke: Invoke, legacy: KeyValue): Promise<SharedKeyValue> {
  const values = new Map(Object.entries(await invoke<Record<string, string>>("secrets_load")));
  let queue = Promise.resolve();
  const persist = (command: string, args: Record<string, unknown>, done?: () => void) => {
    queue = queue
      .then(() => invoke<void>(command, args))
      .then(() => done?.())
      .catch((error) => console.error(`keychain: ${command} failed`, error));
  };

  const pending = (): string[] => {
    try {
      const saved: unknown = JSON.parse(legacy.get(PENDING) ?? "[]");
      return Array.isArray(saved) ? saved.filter((name): name is string => typeof name === "string") : [];
    } catch {
      return [];
    }
  };
  const setPending = (names: string[]) => {
    if (names.length) legacy.set(PENDING, JSON.stringify(names));
    else legacy.remove(PENDING);
  };
  const removeFromKeychain = (key: string) => {
    if (!pending().includes(key)) setPending([...pending(), key]);
    persist("secret_remove", { name: key }, () => setPending(pending().filter((name) => name !== key)));
  };
  // Removals that failed last time: gone from memory now, and tried again.
  for (const key of pending()) {
    values.delete(key);
    removeFromKeychain(key);
  }

  const set = (key: string, value: string, done?: () => void) => {
    values.set(key, value);
    // A new value supersedes a removal still waiting.
    if (pending().includes(key)) setPending(pending().filter((name) => name !== key));
    persist("secret_set", { name: key, value }, done);
  };
  return {
    get(key) {
      const value = values.get(key);
      if (value !== undefined) return value;
      const old = legacy.get(key);
      if (old === null) return null;
      set(key, old, () => legacy.remove(key));
      return old;
    },
    set: (key, value) => set(key, value),
    remove(key) {
      values.delete(key);
      legacy.remove(key);
      removeFromKeychain(key);
    },
    receive(key, value) {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}

/** A window with no keychain access (a Studio preview): secrets in memory only, for its own life. */
export async function memorySecrets(): Promise<SharedKeyValue> {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
    receive(key, value) {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}
