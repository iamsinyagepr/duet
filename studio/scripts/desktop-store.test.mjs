// Phase 2 of DESKTOP.md: the desktop database behind `storage` and Studio
// (src/platform/desktopStore.ts, against a fake Tauri `invoke`), and Studio
// projects as files (src/lib/studio/projectFile.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const store = loadStudioModule("../../platform/desktopStore");
const files = loadStudioModule("projectFile");
const { defaultPreview } = loadStudioModule("types");

function project(overrides = {}) {
  const now = "2026-10-20T10:00:00.000Z";
  return {
    id: "p1",
    accountId: "acc-a",
    name: "Card",
    description: "",
    exampleId: "product-card",
    source: "first",
    type: "component",
    createdAt: now,
    updatedAt: now,
    preview: defaultPreview("vertical"),
    revisions: [],
    ...overrides,
  };
}
const snapshot = (projects = [project()]) => ({ schemaVersion: 1, projects, library: [] });
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

// --- Project files -------------------------------------------------------------------

test("a project survives the round trip through a file, as a new project of this account", () => {
  const original = project({ name: "Menu card" });
  const text = files.projectFileOf(original, new Date("2026-10-20T12:00:00Z"));
  assert.equal(files.projectFileName(original), "menu-card.upskale.json");
  const imported = files.readProjectFile(text, "acc-b", [], () => "new-id", new Date("2026-10-21T00:00:00Z"));
  assert.equal(imported.id, "new-id", "a fresh id: another account's project, or one not here");
  assert.equal(imported.accountId, "acc-b", "owned by whoever imports it");
  assert.equal(imported.name, "Menu card");
  assert.equal(imported.source, original.source);
  assert.equal(imported.updatedAt, "2026-10-21T00:00:00.000Z");
});

test("the file of a project already here keeps its id: importing it updates that project", () => {
  const original = project({ name: "Card" });
  const text = files.projectFileOf({ ...original, description: "Edited elsewhere" });
  const imported = files.readProjectFile(text, original.accountId, ["card"], () => "n", new Date(), [original.id]);
  assert.equal(imported.id, original.id, "the same project, by its id");
  assert.equal(imported.name, "Card", "not renamed: it's the same project");
});

test("an imported name that's already taken is marked as imported", () => {
  const text = files.projectFileOf(project({ name: "Card" }));
  const imported = files.readProjectFile(text, "acc-a", ["card"], () => "n");
  assert.equal(imported.name, "Card (imported)");
});

test("files that aren't Studio projects are refused with a reason", () => {
  const read = (text) => () => files.readProjectFile(text, "acc-a", [], () => "n");
  assert.throws(read("not json"), /isn't JSON/);
  assert.throws(read(JSON.stringify({ hello: 1 })), /isn't a Studio project/);
  assert.throws(read(JSON.stringify({ format: files.PROJECT_FILE_FORMAT, version: 2, project: project() })), /newer Studio/);
  const damaged = JSON.parse(files.projectFileOf(project()));
  damaged.project.type = "spaceship";
  assert.throws(read(JSON.stringify(damaged)), /damaged or incomplete/);
});

// --- Remembered UI in the database -----------------------------------------------------

function fakeBackend(initial = {}) {
  const kv = new Map(Object.entries(initial));
  const studio = new Map();
  const calls = [];
  const invoke = async (command, args = {}) => {
    calls.push([command, args]);
    switch (command) {
      case "store_load":
        return Object.fromEntries(kv);
      case "store_set":
        return void kv.set(args.key, args.value);
      case "store_remove":
        return void kv.delete(args.key);
      case "studio_load":
        return studio.get(args.accountId) ?? null;
      case "studio_save":
        return void studio.set(args.accountId, args.snapshot);
      default:
        throw new Error("unknown command " + command);
    }
  };
  return { kv, studio, calls, invoke };
}

function fakeWebview(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    keys: () => [...map.keys()],
    get: (key) => (map.has(key) ? map.get(key) : null),
    set: (key, value) => map.set(key, value),
    remove: (key) => map.delete(key),
  };
}

test("first launch copies the webview's remembered UI into the database, never the tokens", async () => {
  const backend = fakeBackend();
  const webview = fakeWebview({
    "upskale.rail": "collapsed",
    "upskale.theme": "dark",
    "upskale.session": "secret",
    "upskale.tenant.abc": "secret",
  });
  const storage = await store.sqliteStorage(backend.invoke, webview);
  assert.equal(storage.get("upskale.rail"), "collapsed");
  await settle();
  assert.equal(backend.kv.get("upskale.rail"), "collapsed");
  assert.equal(backend.kv.get("upskale.theme"), "dark");
  assert.equal(backend.kv.has("upskale.session"), false, "credentials are the keychain's");
  assert.equal(backend.kv.has("upskale.tenant.abc"), false);
  assert.ok(backend.kv.has(store.MIGRATED_MARKER));
});

test("the copy happens once: later launches read the database only", async () => {
  const backend = fakeBackend({ [store.MIGRATED_MARKER]: "then", "upskale.rail": "open" });
  const webview = fakeWebview({ "upskale.rail": "collapsed", "upskale.period": "7d" });
  const storage = await store.sqliteStorage(backend.invoke, webview);
  assert.equal(storage.get("upskale.rail"), "open", "the database wins");
  assert.equal(storage.get("upskale.period"), null, "nothing new copied after the first launch");
  assert.deepEqual(backend.calls.map(([command]) => command), ["store_load"]);
});

test("writes are readable at once, reach the database in order, and the theme is mirrored", async () => {
  const backend = fakeBackend({ [store.MIGRATED_MARKER]: "then" });
  const webview = fakeWebview();
  const storage = await store.sqliteStorage(backend.invoke, webview);
  storage.set("upskale.theme", "light");
  storage.set("upskale.rail", "open");
  storage.remove("upskale.rail");
  assert.equal(storage.get("upskale.theme"), "light");
  assert.equal(storage.get("upskale.rail"), null);
  assert.equal(webview.map.get("upskale.theme"), "light", "console.html's pre-paint script reads it there");
  assert.equal(webview.map.has("upskale.rail"), false, "only the theme is mirrored");
  await settle();
  assert.deepEqual(
    backend.calls.slice(1).map(([command, args]) => [command, args.key]),
    [
      ["store_set", "upskale.theme"],
      ["store_set", "upskale.rail"],
      ["store_remove", "upskale.rail"],
    ],
  );
});

// --- Studio in the database ---------------------------------------------------------------

const legacyRepository = (data) => ({ mode: "device", load: async () => data, save: async () => {} });

test("Studio's first desktop load brings this computer's IndexedDB projects across", async () => {
  const backend = fakeBackend();
  const old = snapshot([project({ name: "From the browser" })]);
  const repository = new store.DesktopStudioRepository(backend.invoke, "acc-a", legacyRepository(old));
  const loaded = await repository.load();
  assert.equal(loaded.projects[0].name, "From the browser");
  assert.equal(JSON.parse(backend.studio.get("acc-a")).projects[0].name, "From the browser");
  // Next time it comes from the database, not IndexedDB.
  const again = new store.DesktopStudioRepository(backend.invoke, "acc-a", legacyRepository(snapshot([])));
  assert.equal((await again.load()).projects.length, 1);
  assert.equal(again.mode, "device");
});

test("an account with nothing anywhere starts empty, and saves land in the database", async () => {
  const backend = fakeBackend();
  const repository = new store.DesktopStudioRepository(backend.invoke, "acc-a", legacyRepository(snapshot([])));
  assert.equal((await repository.load()).projects.length, 0);
  assert.equal(backend.studio.has("acc-a"), false, "nothing written for nothing");
  await repository.save(snapshot([project({ name: "New" })]));
  assert.equal(JSON.parse(backend.studio.get("acc-a")).projects[0].name, "New");
});

test("another account's data, or a broken database, never loads as this account's", async () => {
  const backend = fakeBackend();
  backend.studio.set("acc-a", JSON.stringify(snapshot([project({ accountId: "acc-b" })])));
  const repository = new store.DesktopStudioRepository(backend.invoke, "acc-a", legacyRepository(snapshot([])));
  assert.equal((await repository.load()).projects.length, 0);
  assert.equal(repository.mode, "memory", "Studio says the work is only kept for now");
  await repository.save(snapshot([project()]));
  assert.ok(backend.studio.get("acc-a").includes("acc-b"), "the stored data isn't overwritten while unreadable");
  await assert.rejects(repository.save(snapshot([project({ accountId: "acc-b" })])), /could not be saved/);
});
