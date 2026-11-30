// The platform layer (src/platform): the browser's storage made safe, and the
// desktop's keychain-backed secrets against a fake Tauri `invoke`.
import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const web = loadStudioModule("../../platform/web");
const keychain = loadStudioModule("../../platform/keychain");

function memoryStore() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test("web: storage and secrets read and write the browser's storage under the same keys", () => {
  const store = memoryStore();
  store.setItem("upskale.session", "existing-token");
  const platform = web.createWebPlatform(store);
  assert.equal(platform.kind, "web");
  assert.equal(platform.secrets.get("upskale.session"), "existing-token", "nobody is signed out by the move");
  platform.storage.set("upskale.rail", "collapsed");
  assert.equal(store.map.get("upskale.rail"), "collapsed");
  platform.secrets.remove("upskale.session");
  assert.equal(platform.secrets.get("upskale.session"), null);
  assert.equal(platform.studioRepository, undefined, "Studio keeps its IndexedDB repository on the web");
});

test("web: blocked or missing storage is never an error", () => {
  const blocked = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  const kv = web.storageOf(blocked);
  assert.equal(kv.get("x"), null);
  assert.doesNotThrow(() => kv.set("x", "1"));
  assert.doesNotThrow(() => kv.remove("x"));
  const none = web.storageOf(undefined);
  assert.equal(none.get("x"), null);
  assert.doesNotThrow(() => none.set("x", "1"));
});

function fakeKeychain(initial = {}) {
  const entries = new Map(Object.entries(initial));
  const calls = [];
  const invoke = async (command, args = {}) => {
    calls.push([command, args]);
    if (command === "secrets_load") return Object.fromEntries(entries);
    if (command === "secret_set") return void entries.set(args.name, args.value);
    if (command === "secret_remove") return void entries.delete(args.name);
    throw new Error("unknown command " + command);
  };
  return { entries, calls, invoke };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("desktop: secrets are read from the keychain once, then synchronously", async () => {
  const fake = fakeKeychain({ "upskale.session": "from-keychain" });
  const secrets = await keychain.keychainSecrets(fake.invoke, web.storageOf(memoryStore()));
  assert.equal(secrets.get("upskale.session"), "from-keychain");
  assert.equal(secrets.get("upskale.tenant.abc"), null);
  assert.deepEqual(fake.calls.map(([command]) => command), ["secrets_load"]);
});

test("desktop: writes land in memory at once and in the keychain in order", async () => {
  const fake = fakeKeychain();
  const secrets = await keychain.keychainSecrets(fake.invoke, web.storageOf(memoryStore()));
  secrets.set("upskale.session", "one");
  secrets.set("upskale.session", "two");
  assert.equal(secrets.get("upskale.session"), "two", "readable before the keychain answers");
  secrets.remove("upskale.session");
  assert.equal(secrets.get("upskale.session"), null);
  await settle();
  await settle();
  assert.deepEqual(
    fake.calls.slice(1).map(([command, args]) => [command, args.name, args.value]),
    [
      ["secret_set", "upskale.session", "one"],
      ["secret_set", "upskale.session", "two"],
      ["secret_remove", "upskale.session", undefined],
    ],
  );
  assert.equal(fake.entries.has("upskale.session"), false);
});

test("desktop: a token left in the webview's storage moves to the keychain on first read", async () => {
  const fake = fakeKeychain();
  const old = memoryStore();
  old.setItem("upskale.tenant.abc", "legacy");
  const secrets = await keychain.keychainSecrets(fake.invoke, web.storageOf(old));
  assert.equal(secrets.get("upskale.tenant.abc"), "legacy");
  await settle();
  assert.equal(fake.entries.get("upskale.tenant.abc"), "legacy");
  assert.equal(old.map.has("upskale.tenant.abc"), false, "no longer in plain storage, once the keychain has it");
});

test("desktop: a migration the keychain refuses keeps the plain copy (nothing lost)", async () => {
  const fake = fakeKeychain();
  const invoke = async (command, args) => {
    if (command === "secret_set") throw new Error("keychain locked");
    return fake.invoke(command, args);
  };
  const old = memoryStore();
  old.setItem("upskale.session", "legacy");
  const secrets = await keychain.keychainSecrets(invoke, web.storageOf(old));
  assert.equal(secrets.get("upskale.session"), "legacy");
  await settle();
  assert.equal(old.map.get("upskale.session"), "legacy", "still there to migrate next time");
});

test("desktop: a removal the keychain refuses is retried at the next start, before anything reads it", async () => {
  const fake = fakeKeychain();
  fake.entries.set("upskale.session", "token");
  let refuse = true;
  const invoke = async (command, args) => {
    if (command === "secret_remove" && refuse) throw new Error("keychain locked");
    return fake.invoke(command, args);
  };
  const store = memoryStore();
  const first = await keychain.keychainSecrets(invoke, web.storageOf(store));
  first.remove("upskale.session");
  await settle();
  assert.equal(fake.entries.get("upskale.session"), "token", "the keychain refused the delete");
  // Next start: the keychain still has it, but it's never handed out.
  refuse = false;
  const second = await keychain.keychainSecrets(invoke, web.storageOf(store));
  assert.equal(second.get("upskale.session"), null, "a removed sign-in doesn't come back on restart");
  await settle();
  assert.equal(fake.entries.has("upskale.session"), false, "and the retry deletes it");
  assert.equal(store.map.has("upskale.keychain.pending-removals"), false, "nothing left pending");
});

test("desktop: a keychain failure doesn't throw, and later writes still go through", async () => {
  const fake = fakeKeychain();
  let fail = true;
  const invoke = async (command, args) => {
    if (command === "secret_set" && fail) {
      fail = false;
      throw new Error("keychain locked");
    }
    return fake.invoke(command, args);
  };
  // (The module logs the failure; it runs in the loader's own context, so
  // that console isn't this one.)
  const secrets = await keychain.keychainSecrets(invoke, web.storageOf(memoryStore()));
  secrets.set("a", "1");
  secrets.set("b", "2");
  await settle();
  await settle();
  await settle();
  assert.equal(secrets.get("a"), "1", "still in memory for this session");
  assert.equal(fake.entries.get("b"), "2");
});
