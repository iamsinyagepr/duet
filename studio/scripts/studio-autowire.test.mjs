import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { wiringFor, declareStates, withStates, passChoices } = loadStudioModule("autoWire");
const { insertWidget, setArguments, addDeclaration } = loadStudioModule("sourceEdits");
const { analyzeSource, analyzeComponents } = loadStudioModule("languageService");
const { componentReferences, placeComponent } = loadStudioModule("projectComponents");
const { parseSource } = loadStudioModule("parser");
const plain = (value) => JSON.parse(JSON.stringify(value));
const errors = (source, components = {}) =>
  plain(analyzeSource(source, componentReferences(components)).diagnostics.filter((issue) => issue.severity === "error").map((issue) => issue.message));

// A header with a search box and a menu: it hands both up to the page.
const header = `Component(dsl: 1, id: "custom/shared-header", name: "SharedHeader", kind: Kind.navigation, description: "Header",
  options: [StringOption(name: "query", label: "Query", maxLength: 80, default: ""), ActionOption(name: "setQuery", label: "Search"),
            BoolOption(name: "menuOpen", label: "Menu open", default: false), ActionOption(name: "onMenuOpenChange", label: "Menu")],
  variants: [Variant(id: "default", label: "Default", build: Column(children: [
    SearchField(value: options.query, ariaLabel: "Search", onChanged: RunAction(action: options.setQuery, value: input.value)),
    Button(label: "Menu", onTap: RunAction(action: options.onMenuOpenChange)),
    If(condition: options.menuOpen, then: Text(child: "Menu"))
  ]))])`;
const page = (states = "") => `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  ${states}
  variants: [Variant(id: "default", label: "Default", build: Column(children: [Text(child: "x")]))])`;

test("a component's value and action pairs get page state, reused when the page has it", () => {
  assert.deepEqual(plain(analyzeComponents({ SharedHeader: header }).SharedHeader.diagnostics.filter((d) => d.severity === "error")), []);
  const host = page('states: [StringState(name: "query", default: "hello")],');
  const wiring = plain(wiringFor(host, "SharedHeader()", header));
  assert.equal(
    wiring.snippet,
    'SharedHeader(query: state.query, setQuery: SetState(state: "query", value: event.value), menuOpen: state.menuOpen, onMenuOpenChange: Toggle(state: "menuOpen"))',
  );
  assert.deepEqual(wiring.declarations, ['BoolState(name: "menuOpen", default: false)'], "query is the page's own");
  const wired = declareStates(host, wiring.declarations).replace('Text(child: "x")', wiring.snippet);
  assert.deepEqual(errors(wired, { SharedHeader: header }), []);
  // Placed twice, the second placement finds everything already there.
  const again = plain(wiringFor(wired, "SharedHeader()", header));
  assert.deepEqual(again.declarations, []);
  // What's already passed is left alone.
  assert.equal(plain(wiringFor(host, "SharedHeader(query: \"x\")", header)).snippet.includes("setQuery"), false);
});

test("a name the page uses for something else gets a fresh one", () => {
  const host = page('states: [NumberState(name: "query", default: 0)],');
  const wiring = plain(wiringFor(host, "SharedHeader()", header));
  assert.match(wiring.snippet, /query: state\.query2, setQuery: SetState\(state: "query2"/);
  assert.ok(wiring.declarations.includes('StringState(name: "query2", default: "")'));
});

test("states the inserted widgets name are declared with a fitting type", () => {
  const host = page();
  const field = plain(wiringFor(host, 'SearchField(state: "term", label: "Search", placeholder: "x")'));
  assert.deepEqual(field.declarations, ['StringState(name: "term", default: "")']);
  const counter = plain(wiringFor(host, 'Button(label: "Tap", onTap: SetState(state: "count", value: state.count + 1))'));
  assert.deepEqual(counter.declarations, ['NumberState(name: "count", default: 0)']);
  const toggle = plain(wiringFor(host, 'Button(label: "Menu", onTap: Toggle(state: "open"))'));
  assert.deepEqual(toggle.declarations, ['BoolState(name: "open", default: false)']);
  assert.deepEqual(plain(wiringFor(page('states: [StringState(name: "term", default: "")],'), 'SearchField(state: "term", label: "S")')).declarations, []);
});

test("inserting through the picker keeps the new widget selected", () => {
  const host = page();
  const column = parseSource(host).root.args.variants.items[0].args.build;
  const wiring = wiringFor(host, 'SearchField(state: "term", label: "Search")');
  const edit = withStates(insertWidget(host, { from: column.from, to: column.to }, "inside", wiring.snippet, {}, "children"), plain(wiring.declarations));
  assert.equal(edit.source.slice(edit.selection.from, edit.selection.to), "SearchField");
  assert.match(edit.source, /StringState\(\s*name: "term"/);
  assert.deepEqual(errors(edit.source), []);
});

test("placing a component on a page wires it too", () => {
  const host = page();
  const wiring = wiringFor(host, "SharedHeader()", header);
  const placed = declareStates(placeComponent(host, "SharedHeader", "top", true, wiring.snippet), plain(wiring.declarations));
  assert.match(placed, /SharedHeader\(\s*query: state\.query,/);
  assert.deepEqual(errors(placed, { SharedHeader: header }), []);
});

test("a page state dropped on a shared widget passes it down, with its paired action", () => {
  const host = page('states: [StringState(name: "query", default: ""), BoolState(name: "open", default: false), NumberState(name: "count", default: 0)],')
    .replace('Text(child: "x")', "SharedHeader()");
  const use = () => parseSource(host).root.args.variants.items[0].args.build.args.children.items[0];
  const query = plain(passChoices(host, use(), header, "state.query"));
  assert.deepEqual(query[0], {
    option: "query",
    label: "query",
    entries: [["query", "state.query"], ["setQuery", 'SetState(state: "query", value: event.value)']],
  });
  // A true/false state: the header's menuOpen, toggled by its paired action.
  const open = plain(passChoices(host, use(), header, "state.open"));
  assert.deepEqual(open[0].entries, [["menuOpen", "state.open"], ["onMenuOpenChange", 'Toggle(state: "open")']]);
  assert.equal(open.at(-1).label, "New option open");
  // No number option: only a new one, declared in the component.
  const count = plain(passChoices(host, use(), header, "state.count"));
  assert.equal(count.length, 1);
  assert.match(count[0].add, /^NumberOption\(name: "count"/);
  const component = addDeclaration(header, "options", count[0].add).source;
  const call = use();
  const wired = setArguments(host, { from: call.from, to: call.to }, [...query[0].entries, ...count[0].entries]).source;
  assert.deepEqual(errors(wired, { SharedHeader: component }), []);
  // Once passed, it isn't offered again for that option.
  const again = parseSource(wired).root.args.variants.items[0].args.build.args.children.items[0];
  assert.equal(plain(passChoices(wired, again, component, "state.query")).some((choice) => choice.option === "query"), false);
});

test("a component's options lead to the widgets inside that read them", () => {
  const { optionUses } = loadStudioModule("propDrilling");
  const uses = plain(optionUses(header).map((use) => use.widget.name + ":" + use.option));
  assert.deepEqual(uses, ["SearchField:query", "SearchField:setQuery", "Button:onMenuOpenChange", "If:menuOpen"]);
});
