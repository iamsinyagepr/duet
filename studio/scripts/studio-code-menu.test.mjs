import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { codeMenuTarget } = loadStudioModule("codeMenu");
const { insertWired } = loadStudioModule("autoWire");
const { addDeclaration } = loadStudioModule("sourceEdits");
const { analyzeSource } = loadStudioModule("languageService");

const source = `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  states: [StringState(name: "query", default: ""), BoolState(name: "open", default: false)],
  options: [],
  variants: [Variant(id: "default", label: "Default", build: Column(children: [Text(child: "Hi"), Button(label: "Go", onTap: Toggle(state: "open"))]))])`;
const at = (text, delta = 0) => source.indexOf(text) + delta;
const target = (offset, selection = { from: offset, to: offset }) => codeMenuTarget(source, offset, selection);
const errors = (text) => analyzeSource(text).diagnostics.filter((issue) => issue.severity === "error").map((issue) => issue.message);

test("inside states: [ … ] and options: [] the list is found, even when empty", () => {
  assert.equal(target(at("StringState", 3)).list, "states");
  assert.equal(target(at("options: [", 10)).list, "options");
  assert.equal(target(at("variants")).list, undefined);
  const added = addDeclaration(source, "options", 'BoolOption(name: "dense", label: "Dense", default: false)').source;
  assert.deepEqual(JSON.parse(JSON.stringify(errors(added))), []);
});

test("the innermost widget around the cursor, and whether its name is clicked or selected", () => {
  const inText = target(at('"Hi"', 1));
  assert.equal(inText.widget.call.name, "Text");
  assert.equal(inText.widget.onName, false);
  assert.equal(inText.widget.listed, true);
  assert.equal(inText.widget.parent, "Column");
  const onName = target(at("Button", 2));
  assert.equal(onName.widget.call.name, "Button");
  assert.equal(onName.widget.onName, true);
  const selected = target(at("Text("), { from: at("Text("), to: at("Text(") + 4 });
  assert.equal(selected.widget.onName, true);
  const column = target(at("Column(", 1));
  assert.deepEqual(JSON.parse(JSON.stringify(column.widget.slots.filter((slot) => slot.list).map((slot) => slot.name))), ["children"]);
});

test("a widget added from the code menu brings the states it needs", () => {
  const text = target(at('"Hi"', 1)).widget.call;
  const edit = insertWired(source, { range: { from: text.from, to: text.to }, placement: "after" }, 'SearchField(state: "term", label: "Search")', undefined);
  assert.match(edit.source, /StringState\(\s*name: "term"/);
  assert.equal(edit.source.slice(edit.selection.from, edit.selection.to), "SearchField");
});
