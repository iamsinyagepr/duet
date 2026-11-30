import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { SHORTCUTS, shortcutCommand } = loadStudioModule("shortcuts");
const press = (key, mods = {}, target = {}) =>
  shortcutCommand(
    { key, code: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods },
    { typing: false, code: false, ...target },
  );

test("each shortcut does what the drawer says", () => {
  assert.equal(press("z", { ctrlKey: true }), "undo");
  assert.equal(press("y", { ctrlKey: true }), "redo");
  assert.equal(press("Z", { ctrlKey: true, shiftKey: true }), "redo");
  assert.equal(press("a", { ctrlKey: true }), "add");
  assert.equal(press("=", { ctrlKey: true }), undefined, "the browser's zoom again");
  assert.equal(press("d", { ctrlKey: true }), "fold");
  assert.equal(press("D", { ctrlKey: true, shiftKey: true }), "duplicate");
  assert.equal(press("i", { metaKey: true }), "inspect", "Cmd on a Mac");
  assert.equal(press("r", { ctrlKey: true }), "device");
  // Ctrl+K is the app bar's search (the Duet and guides); Ctrl+P, the file switcher.
  assert.equal(press("k", { ctrlKey: true }), "search");
  assert.equal(press("p", { ctrlKey: true }), "switcher");
  assert.equal(press("s", { ctrlKey: true }), "save");
  assert.deepEqual(["1", "2", "3", "0"].map((key) => press(key, { ctrlKey: true })), ["canvas", "tree", "code", "recenter"]);
  assert.equal(press("ArrowUp", { altKey: true }), "moveUp");
  assert.equal(press("=", { altKey: true }), "zoomIn");
  assert.equal(press("-", { altKey: true }), "zoomOut");
  assert.equal(press("?"), "help");
  assert.equal(press("Delete"), "delete");
  // Every command has a line in the drawer.
  const documented = new Set(SHORTCUTS.map((item) => item.command).filter(Boolean));
  for (const command of ["undo", "redo", "add", "fold", "duplicate", "inspect", "device", "switcher", "search", "save", "canvas", "tree", "code", "recenter", "moveUp", "moveDown", "zoomIn", "zoomOut", "help", "delete"])
    assert.ok(documented.has(command), command);
});

test("fields and the code editor keep their own keys", () => {
  for (const target of [{ typing: true }, { code: true }]) {
    assert.equal(press("z", { ctrlKey: true }, target), undefined, "their own undo");
    assert.equal(press("?", {}, target), undefined);
    assert.equal(press("Delete", {}, target), undefined);
    assert.equal(press("ArrowUp", { altKey: true }, target), undefined);
  }
  assert.equal(press("a", { ctrlKey: true }, { typing: true }), undefined, "select all in a field");
  assert.equal(press("a", { ctrlKey: true }, { code: true }), undefined, "select all in the code");
  assert.equal(press("d", { ctrlKey: true }, { code: true }), undefined, "the editor's add-next-occurrence");
  assert.equal(press("i", { ctrlKey: true }, { code: true }), undefined, "the editor's select-syntax");
  assert.equal(press("d", { ctrlKey: true }, { typing: true }), "fold", "fine from a text field");
  assert.equal(press("s", { ctrlKey: true }, { code: true }), "save");
});
