import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const edits = loadStudioModule("sourceEdits");
const { parseSource } = loadStudioModule("parser");
const { analyzeSource } = loadStudioModule("languageService");

const page = (build, extra = "") => `Component(
  dsl: 1, id: "test/page", name: "Page", kind: Kind.section, description: "Edits",
  ${extra}
  variants: [Variant(id: "default", label: "Default", build: ${build})],
)
`;
/** The range of the n-th call named `name`. */
function range(source, name, nth = 0) {
  const found = [];
  (function walk(expr) {
    if (expr.type === "call" && expr.name === name) found.push(expr);
    const kids =
      expr.type === "call"
        ? [...Object.values(expr.args), ...expr.positional]
        : expr.type === "list"
          ? expr.items
          : [];
    kids.forEach(walk);
  })(parseSource(source).root);
  const node = found[nth];
  assert.ok(node, `no ${name} #${nth}`);
  return { from: node.from, to: node.to };
}
// The modules run in their own VM realm; compare plain copies of their values.
const plain = (value) => JSON.parse(JSON.stringify(value));
const selected = (result) => result.source.slice(result.selection.from, result.selection.to);
const errors = (source) =>
  plain(analyzeSource(source).diagnostics.filter((issue) => issue.severity === "error"));

test("set and remove properties, keeping comments and authored expressions", () => {
  const source = page(`Column(
    // the heading
    children: [Text(child: "Hi", size: isDesktop() ? FontSize.xl : FontSize.md)],
  )`);
  const added = edits.setArgument(source, range(source, "Text"), "weight", "FontWeight.bold");
  assert.ok(added.source.includes("// the heading"));
  assert.ok(added.source.includes("isDesktop() ? FontSize.xl : FontSize.md"), "untouched expression kept");
  assert.ok(added.source.includes("weight: FontWeight.bold"));
  assert.equal(selected(added), "Text");
  assert.deepEqual(errors(added.source), []);

  const replaced = edits.setArgument(added.source, range(added.source, "Text"), "child", edits.cdslString('Say "hi" for $5\nnow'));
  assert.ok(replaced.source.includes('child: "Say \\"hi\\" for \\$5\\nnow"'), replaced.source);
  assert.equal(parseSource(replaced.source).root.args.variants.items[0].args.build.args.children.items[0].args.child.value, 'Say "hi" for $5\nnow');

  for (const key of ["child", "size", "weight"]) {
    const removed = edits.removeArgument(replaced.source, range(replaced.source, "Text"), key);
    assert.ok(!new RegExp("\\b" + key + ":").test(removed.source.split("children:")[1]), key + " removed");
    assert.deepEqual(errors(removed.source), [], key);
  }
  assert.throws(() => edits.setArgument(source, range(source, "Text"), "size", "FontSize.xl,"), /single value|Expected/);
});

test("a child moves to another place in its list", () => {
  const source = page(`Column(children: [Text(child: "A"), Text(child: "B"), Text(child: "C")])`);
  const order = (text) => [...text.matchAll(/child: "(\w)"/g)].map((match) => match[1]).join("");
  const last = edits.moveListItem(source, range(source, "Text", 0), 2);
  assert.equal(order(last.source), "BCA");
  assert.equal(last.source.slice(last.selection.from, last.selection.to), "Text");
  const first = edits.moveListItem(source, range(source, "Text", 2), 0);
  assert.equal(order(first.source), "CAB");
  assert.equal(order(edits.moveListItem(source, range(source, "Text", 1), 1).source), "ABC");
  assert.throws(() => edits.moveListItem(source, range(source, "Column"), 0), /list of children/);
});

test("new properties go before a layout's content", () => {
  const source = page(`Box(child: Text(child: "x"))`);
  const result = edits.setArgument(source, range(source, "Box"), "padding", "Space.md");
  const box = result.source.slice(result.source.indexOf("Box("));
  assert.ok(box.indexOf("padding:") < box.indexOf("child:"), result.source);
});

test("insert widgets inside, before and after, in lists and single slots", () => {
  const source = page(`Column(children: [Text(child: "A"), Text(child: "B")])`);
  const inside = edits.insertWidget(source, range(source, "Column"), "inside", 'Text(child: "C")');
  assert.deepEqual(
    plain(parseSource(inside.source).root.args.variants.items[0].args.build.args.children.items.map((item) => item.args.child.value)),
    ["A", "B", "C"],
  );
  assert.equal(selected(inside), "Text");
  assert.equal(inside.source.slice(inside.selection.from).startsWith('Text(child: "C")'), true);

  const before = edits.insertWidget(source, range(source, "Text", 1), "before", "Divider()");
  const after = edits.insertWidget(source, range(source, "Text", 1), "after", "Divider()");
  const names = (s) => plain(parseSource(s).root.args.variants.items[0].args.build.args.children.items.map((item) => item.name));
  assert.deepEqual(names(before.source), ["Text", "Divider", "Text"]);
  assert.deepEqual(names(after.source), ["Text", "Text", "Divider"]);
  assert.equal(selected(after), "Divider");

  const empty = page(`Column(children: [])`);
  const first = edits.insertWidget(empty, range(empty, "Column"), "inside", 'Text(child: "x")');
  assert.deepEqual(errors(first.source), []);
  const box = page(`Box()`);
  const filled = edits.insertWidget(box, range(box, "Box"), "inside", "Divider()");
  assert.ok(filled.source.includes("child: Divider()"));
  assert.throws(() => edits.insertWidget(filled.source, range(filled.source, "Box"), "inside", "Divider()"), /already has a child/);
  assert.throws(() => edits.insertWidget(box, range(box, "Box"), "after", "Divider()"), /children list/);
  const text = page(`Column(children: [Text(child: "x")])`);
  assert.throws(() => edits.insertWidget(text, range(text, "Text"), "inside", "Divider()"), /no slot/);
});

test("a missing children list is created, and a named slot can be chosen", () => {
  const source = page(`Scaffold(body: Text(child: "x"))`);
  const bar = edits.insertWidget(source, range(source, "Scaffold"), "inside", 'Text(child: "Top")', {}, "appBar");
  assert.ok(bar.source.includes('appBar: Text(child: "Top")'), bar.source);
  assert.deepEqual(errors(bar.source), []);
  const row = page(`Box(child: Row(gap: Space.sm))`);
  // Row requires children; inserting creates the list.
  const created = edits.insertWidget(row, range(row, "Row"), "inside", "Divider()");
  assert.ok(/children: \[\s*Divider\(\),?\s*\]/.test(created.source), created.source);
});

test("delete from first, middle and last list positions, and from slots", () => {
  const source = page(`Column(children: [
    Text(child: "A"), // first
    Text(child: "B"),
    Text(child: "C")
  ])`);
  for (const [nth, left] of [[0, ["B", "C"]], [1, ["A", "C"]], [2, ["A", "B"]]]) {
    const result = edits.deleteNode(source, range(source, "Text", nth));
    const items = parseSource(result.source).root.args.variants.items[0].args.build.args.children.items;
    assert.deepEqual(plain(items.map((item) => item.args.child.value)), left, "deleting #" + nth);
    assert.deepEqual(errors(result.source), []);
  }
  assert.ok(edits.deleteNode(source, range(source, "Text", 1)).source.includes("// first"), "comments survive");

  const optional = page(`Box(padding: Space.md, child: Text(child: "x"))`);
  const emptied = edits.deleteNode(optional, range(optional, "Text"));
  assert.ok(!emptied.source.includes("child:"), emptied.source);
  assert.equal(selected(emptied), "Box");

  const required = page(`Scaffold(body: Text(child: "x"))`);
  const placeholder = edits.deleteNode(required, range(required, "Text"));
  assert.ok(placeholder.source.includes("body: SizedBox()"), "a required slot keeps a placeholder");
  // ...which counts as empty, so a widget can be added straight back.
  const refilled = edits.insertWidget(placeholder.source, range(placeholder.source, "Scaffold"), "inside", "Divider()", {}, "body");
  assert.ok(refilled.source.includes("body: Divider()"));
});

test("duplicate and wrap", () => {
  const source = page(`Column(children: [Text(child: "A"), Text(child: "😀 B")])`);
  const twice = edits.duplicateNode(source, range(source, "Text", 1));
  const items = parseSource(twice.source).root.args.variants.items[0].args.build.args.children.items;
  assert.deepEqual(plain(items.map((item) => item.args.child.value)), ["A", "😀 B", "😀 B"]);
  assert.equal(selected(twice), "Text");
  assert.equal(twice.selection.from, items[2].from, "the copy is selected");

  for (const wrapper of ["Box", "Column", "Row", "Stack", "ScrollView", "If"]) {
    const wrapped = edits.wrapNode(source, range(source, "Text", 1), wrapper);
    assert.equal(selected(wrapped), wrapper);
    assert.deepEqual(errors(wrapped.source), [], wrapper);
  }
  const single = page(`Box(child: Text(child: "x"))`);
  assert.throws(() => edits.duplicateNode(single, range(single, "Text")), /children list/);
});

test("declarations are added before variants, or appended to their list", () => {
  const source = page(`Text(child: options.title)`);
  const option = edits.addDeclaration(source, "options", 'StringOption(name: "title", label: "Title", maxLength: 60, default: "Hi")');
  assert.ok(option.source.indexOf("options:") < option.source.indexOf("variants:"));
  assert.equal(selected(option), "StringOption");
  assert.deepEqual(errors(option.source), []);
  const state = edits.addDeclaration(option.source, "states", 'NumberState(name: "count", default: 0)');
  const another = edits.addDeclaration(state.source, "states", 'BoolState(name: "open", default: false)');
  assert.equal(parseSource(another.source).root.args.states.items.length, 2);
  assert.equal(edits.references(another.source, "options", "title"), 1);
  assert.equal(edits.references(another.source, "state", "count"), 0);
});

test("replacing a declaration and refusing broken source", () => {
  const source = page(`Text(child: state.count)`, 'states: [NumberState(name: "count", default: 0)],');
  const replaced = edits.replaceNode(source, range(source, "NumberState"), 'NumberState(name: "count", default: 5)');
  assert.ok(replaced.source.includes("default: 5"));
  assert.equal(selected(replaced), "NumberState");
  assert.throws(() => edits.replaceNode(source, range(source, "NumberState"), "NumberState(name: "), /Expected|value/);
  assert.throws(() => edits.setArgument("Component(", { from: 0, to: 1 }, "x", "1"), /syntax/);
  assert.equal(edits.expressionError("product.name ?? \"x\""), undefined);
  assert.ok(edits.expressionError("a, b"));
});

test("widget slots describe what a block accepts", () => {
  const source = page(`Scaffold(body: SizedBox(), appBar: Text(child: "x"))`);
  const scaffold = parseSource(source).root.args.variants.items[0].args.build;
  const slots = Object.fromEntries(edits.widgetSlots(scaffold).map((slot) => [slot.name, slot]));
  assert.equal(slots.body.filled, false, "a placeholder is an empty slot");
  assert.equal(slots.body.required, true);
  assert.equal(slots.appBar.filled, true);
  assert.equal(slots.bottomNavigationBar.filled, false);
});

const model = loadStudioModule("visualModel");
const { constructorRegistry } = loadStudioModule("registry");

test("registry types map to form fields", () => {
  const kind = (type) => model.fieldFor(type).kind;
  assert.equal(kind("String"), "text");
  assert.equal(kind("Number"), "number");
  assert.equal(kind("Bool"), "bool");
  assert.equal(kind("Color"), "color");
  assert.equal(kind("Action"), "action");
  assert.equal(kind("Widget"), "slot");
  assert.equal(kind("List<Widget>"), "slot");
  assert.equal(kind("List<Option>"), "declarations");
  assert.equal(kind("Any"), "expression");
  assert.deepEqual(plain(model.fieldFor("Space or Insets")), { kind: "token", family: "Space", allowsNumber: true });
  assert.deepEqual(plain(model.fieldFor("Route or String")), { kind: "token", family: "Route" });
  assert.equal(model.fieldFor("ButtonStyle").family, "ButtonStyle");
  assert.equal(kind("String or Number or null"), "text");
});

test("values read into their field, and anything else stays an expression", () => {
  const source = page(`Box(padding: Space.md, background: "#ff0000", width: -10, clip: true, radius: isMobile() ? Radius.sm : Radius.lg, ariaLabel: "Hi \$1", child: Text(child: "x"))`);
  const box = parseSource(source).root.args.variants.items[0].args.build;
  const { rows, available } = model.propertyRows(source, box, constructorRegistry.get("Box"));
  const byName = Object.fromEntries(plain(rows).map((row) => [row.name, row.value]));
  assert.deepEqual(byName.padding, { mode: "token", family: "Space", value: "md" });
  assert.deepEqual(byName.background, { mode: "hex", value: "#ff0000" });
  assert.deepEqual(byName.width, { mode: "number", value: -10 });
  assert.deepEqual(byName.clip, { mode: "bool", value: true });
  assert.deepEqual(byName.radius, { mode: "expression", text: "isMobile() ? Radius.sm : Radius.lg" });
  assert.deepEqual(byName.ariaLabel, { mode: "text", value: "Hi $1" });
  assert.ok(!("child" in byName), "widget slots are edited in the structure, not the form");
  assert.ok(plain(available).some((item) => item.name === "onTap"));
  for (const value of Object.values(byName))
    assert.equal(model.expressionError ? undefined : edits.expressionError(model.writeValue(value)), undefined);
  assert.equal(model.writeValue({ mode: "text", value: 'a "b" $c' }), String.raw`"a \"b\" \$c"`);
});

test("actions read into the builder and write back", () => {
  const source = page(`Column(children: [
    Button(label: "a", onTap: Navigate(to: Route.cart)),
    Button(label: "b", onTap: SetState(state: "count", value: state.count + 1)),
    Button(label: "c", onTap: Toggle(state: "open")),
    Button(label: "d", onTap: ShowMessage(message: "Hi")),
    Button(label: "e", onTap: options.onPick),
    Button(label: "f", onTap: AddToCart(product: product, quantity: 1)),
  ])`);
  const taps = plain(
    parseSource(source).root.args.variants.items[0].args.build.args.children.items.map((item) =>
      model.readAction(source, item.args.onTap),
    ),
  );
  assert.deepEqual(taps, [
    { kind: "navigate", to: "cart" },
    { kind: "setState", state: "count", value: "state.count + 1" },
    { kind: "toggle", state: "open" },
    { kind: "message", message: "Hi" },
    { kind: "option", name: "onPick" },
    { kind: "other", text: "AddToCart(product: product, quantity: 1)" },
  ]);
  for (const tap of taps) assert.equal(edits.expressionError(model.writeAction(tap)), undefined);
  assert.equal(model.writeAction({ kind: "none" }), undefined);
});

test("the picker offers working snippets, the project's components first", () => {
  const components = new Map([["Card", { name: "Card", group: "Components", description: "A card", parameters: {}, required: [] }]]);
  const catalog = model.widgetCatalog(components);
  assert.equal(catalog[0].name, "Card");
  assert.equal(catalog[0].snippet, "Card()");
  assert.ok(catalog.some((item) => item.name === "Column"));
  assert.ok(!catalog.some((item) => item.group === "Actions"));
  for (const item of catalog.slice(1)) assert.equal(edits.expressionError(item.snippet), undefined, item.name);
  assert.deepEqual(plain(model.searchCatalog(catalog, "card")).map((item) => item.name)[0], "Card");
  assert.ok(model.actionCatalog().some((item) => item.name === "AddToCart"));
});

test("starter declarations are valid, with free names", () => {
  for (const type of [...model.OPTION_TYPES, ...model.STATE_TYPES, "Part"]) {
    const list = type === "Part" ? "parts" : type.endsWith("State") ? "states" : "options";
    const result = edits.addDeclaration(page(`Text(child: "x")`), list, model.declarationSnippet(type, "value"));
    assert.deepEqual(errors(result.source), [], type);
  }
  assert.equal(model.freeName("title", ["title", "title2"]), "title3");
  const source = page(`Text(child: "x")`, 'states: [NumberState(name: "count", default: 0)],');
  assert.deepEqual(plain(model.declaredNames(parseSource(source).root, "states")), ["count"]);
});

test("structure lists widgets by slot, with empty slots to fill", () => {
  const source = page(`Scaffold(appBar: Text(child: "Top"), body: Column(children: [
    Text(child: "A"),
    isMobile() ? Text(child: "M") : Text(child: "D"),
    Button(label: "Go", onTap: Navigate(to: Route.cart)),
  ]))`);
  const root = parseSource(source).root;
  const build = root.args.variants.items[0].args.build;
  const tree = model.structureOf(build);
  // Slots follow the registry order (Scaffold: body, appBar, bottomNavigationBar).
  assert.deepEqual(plain(tree.children.map((child) => [child.slot, child.slotLabel])), [["body", "body"], ["appBar", "appBar"]]);
  assert.deepEqual(plain(tree.emptySlots), ["bottomNavigationBar"]);
  const column = tree.children.find((child) => child.slot === "body");
  assert.deepEqual(plain(column.listSlots), ["children"]);
  assert.deepEqual(plain(column.children.map((child) => [child.expr.type, child.index, child.siblings, child.listed])), [
    ["call", 0, 3, true],
    ["conditional", 1, 3, true],
    ["call", 2, 3, true],
  ]);
  const navigate = source.indexOf("Navigate");
  assert.equal(model.selectableAt(root, navigate).name, "Button", "an action selects its widget");
  assert.equal(model.selectableAt(root, source.indexOf('"Top"')).name, "Text");
  assert.equal(model.selectableAt(root, source.indexOf("Variant")).name, "Variant");
  assert.equal(model.selectableAt(root, 0).name, "Component");
});

test("move a block up or down among its siblings", () => {
  const source = page(`Column(children: [
    Text(child: "A"),
    // between
    Text(child: "B"),
    Text(child: "C"),
  ])`);
  const values = (s) => plain(parseSource(s).root.args.variants.items[0].args.build.args.children.items.map((item) => item.args.child.value));
  const down = edits.moveSibling(source, range(source, "Text", 0), 1);
  assert.deepEqual(values(down.source), ["B", "A", "C"]);
  assert.ok(down.source.includes("// between"));
  assert.ok(down.source.slice(down.selection.from).startsWith('Text(child: "A")'), "the moved block stays selected");
  const up = edits.moveSibling(source, range(source, "Text", 2), -1);
  assert.deepEqual(values(up.source), ["A", "C", "B"]);
  assert.throws(() => edits.moveSibling(source, range(source, "Text", 0), -1), /already first/);
});

test("text with data is edited as written, and saved as one string", () => {
  const source = page('Text(child: "Welcome to ${store.name}!")', 'data: [Data(name: "store", from: Client.store(), fetch: "client", type: Store)],');
  const text = parseSource(source).root.args.variants.items[0].args.build;
  const [row] = plain(model.propertyRows(source, text, constructorRegistry.get("Text")).rows);
  assert.deepEqual(row.value, { mode: "template", raw: "Welcome to ${store.name}!" });
  const written = model.writeValue({ mode: "template", raw: 'Hi ${store.name}, \\"welcome\\"' });
  assert.equal(edits.expressionError(written), undefined);
  const result = edits.setArgument(source, range(source, "Text"), "child", written);
  assert.deepEqual(errors(result.source), []);
  assert.ok(result.source.includes('child: "Hi ${store.name}, \\"welcome\\""'), result.source);
});

test("a page can be wrapped in a Scaffold once", () => {
  const source = page(`Column(children: [Text(child: "x")])`);
  assert.equal(edits.hasScaffold(source), false);
  const wrapped = edits.wrapNode(source, range(source, "Column"), "Scaffold");
  assert.ok(wrapped.source.includes("Scaffold(body: Column("), wrapped.source);
  assert.equal(selected(wrapped), "Scaffold");
  assert.deepEqual(errors(wrapped.source), []);
  assert.equal(edits.hasScaffold(wrapped.source), true);
  assert.throws(() => edits.wrapNode(wrapped.source, range(wrapped.source, "Text"), "Scaffold"), /already has a Scaffold/);
});

test("a Scaffold is never nested across pages and components", () => {
  const withScaffold = page('Scaffold(body: Text(child: "Hi"))');
  const plain = page('Column(children: [Text(child: "Hi")])');
  const usingCard = page('Column(children: [Card()])');
  const components = ["Card", "Shell"];
  // Its own Scaffold.
  assert.match(edits.scaffoldBlocker(withScaffold, "home", {}, components), /already has a Scaffold/);
  // A page using a component that has one, at any depth.
  assert.match(
    edits.scaffoldBlocker(usingCard, "home", { Card: page("Column(children: [Shell()])"), Shell: withScaffold }, components),
    /uses Shell/,
  );
  // A component used inside a page that has one.
  assert.match(
    edits.scaffoldBlocker(plain, "Card", { home: page('Scaffold(body: Card())'), Card: plain }, components),
    /used inside home/,
  );
  // Nothing in the way.
  assert.equal(edits.scaffoldBlocker(plain, "Card", { home: usingCard, Card: plain }, components), null);
});

test("wrap with: every wrapper is valid where it's offered, and says why where it isn't", () => {
  const source = page('Row(children: [Text(child: "A"), Text(child: "B")])');
  const textRange = range(source, "Text", 0);
  for (const group of edits.WRAPPER_GROUPS)
    for (const wrapper of group.wrappers) {
      if (wrapper === "Scaffold" || wrapper === "Positioned") continue;
      const wrapped = edits.wrapNode(source, textRange, wrapper);
      assert.deepEqual(errors(wrapped.source), [], wrapper);
    }
  assert.equal(edits.wrapperProblem("Expanded", "Row"), undefined);
  assert.match(edits.wrapperProblem("Expanded", "Box"), /Row, Column or Flex/);
  assert.match(edits.wrapperProblem("Positioned", "Column"), /Stack/);
  assert.equal(edits.wrapperProblem("Positioned", "Stack"), undefined);
});

test("replace with keeps what the new widget has and fills in what it needs", () => {
  const source = page('Column(gap: Space.md, children: [Text(child: "Hi", size: FontSize.lg)])');
  assert.deepEqual(plain(edits.replacementsFor("Column")), ["Row", "Wrap", "Stack", "Grid"]);
  const row = edits.replaceWidget(source, range(source, "Column"), "Row");
  assert.match(row.source, /Row\(\s*gap: Space\.md,\s*children: \[/);
  assert.equal(selected(row), "Row");
  assert.deepEqual(errors(row.source), []);
  const button = edits.replaceWidget(source, range(source, "Text"), "Button");
  assert.match(button.source, /Button\(\s*label: "Hi",\s*onTap: ShowMessage\(message: "Tapped"\)\s*\)/, "Text's child is Button's label");
  assert.deepEqual(errors(button.source), []);
  assert.deepEqual(plain(edits.replacementsFor("Image")), []);
});

// --- Several widgets at once ---------------------------------------------------

const many = `Page(name: "Home", route: Route(path: "/"))

Build(
  Column(children: [
    Text(child: "a"),
    Text(child: "b"),
    Button(label: "go", onTap: Navigate(to: "/")),
    Row(children: [Text(child: "c")]),
  ])
)
`;
const childrenOf = (source, name, nth = 0) => {
  const r = range(source, name, nth);
  const node = parseSource(source).root;
  let found;
  (function walk(expr) {
    if (expr.type === "call" && expr.from === r.from && expr.to === r.to) found = expr;
    for (const value of expr.type === "call" ? Object.values(expr.args) : expr.type === "list" ? expr.items : []) walk(value);
  })(node);
  return [...found.args.children.items.map((item) => (item.type === "call" ? item.name + (item.args.child ? ":" + item.args.child.value : "") : "?"))];
};

test("several widgets wrap together in one Column, Row…, which takes the first one's place", () => {
  const out = edits.wrapNodes(many, [range(many, "Text", 1), range(many, "Text", 0)], "Row");
  assert.equal(parseSource(out.source).diagnostics.length, 0);
  assert.deepEqual(childrenOf(out.source, "Column"), ["Row", "Button", "Row"]);
  assert.deepEqual(childrenOf(out.source, "Row", 0), ["Text:a", "Text:b"]);
  // Not neighbours, nor in the same list.
  const apart = edits.wrapNodes(many, [range(many, "Text", 0), range(many, "Text", 2)], "Column");
  assert.deepEqual(childrenOf(apart.source, "Column", 1), ["Text:a", "Text:c"]);
  assert.throws(() => edits.wrapNodes(many, [range(many, "Text", 0)], "Row"), /two or more/);
  assert.throws(() => edits.wrapNodes(many, [range(many, "Row"), range(many, "Text", 2)], "Row"), /inside/);
});

test("several widgets move into another's children, in the order they're written", () => {
  const out = edits.moveNodesInto(many, [range(many, "Button"), range(many, "Text", 0)], range(many, "Row"));
  assert.deepEqual(childrenOf(out.source, "Column"), ["Text:b", "Row"]);
  assert.deepEqual(childrenOf(out.source, "Row"), ["Text:c", "Text:a", "Button"]);
  // Into a widget with no children yet: its list is made.
  const empty = many.replace("Row(children: [Text(child: \"c\")])", "Row()");
  const made = edits.moveNodesInto(empty, [range(empty, "Text", 1)], range(empty, "Row"));
  assert.deepEqual(childrenOf(made.source, "Row"), ["Text:b"]);
  assert.throws(() => edits.moveNodesInto(many, [range(many, "Row")], range(many, "Row")), /being moved/);
  assert.throws(() => edits.moveNodesInto(many, [range(many, "Text", 0)], range(many, "Button")), /doesn't take a list/);
});

test("several widgets delete together, the list's commas kept right", () => {
  const out = edits.deleteNodes(many, [range(many, "Text", 1), range(many, "Row"), range(many, "Text", 0)]);
  assert.equal(parseSource(out.source).diagnostics.length, 0);
  assert.deepEqual(childrenOf(out.source, "Column"), ["Button"]);
});

test("a page's data import goes in its usingServer block, made if it has none", () => {
  const out = edits.addDataImport(many, "products<Product[]>(src: Tenant.products(store: site.store))");
  assert.match(out.source, /usingServer\(\n  products<Product\[\]>\(src: Tenant\.products\(store: site\.store\)\),\n\)/);
  const again = edits.addDataImport(out.source, "cats<Category[]>(src: Tenant.categories(store: site.store))");
  assert.equal((again.source.match(/usingServer\(/g) ?? []).length, 1);
  assert.match(again.source, /products<Product\[\]>[^\n]*,\n\s*cats<Category\[\]>/);
  const client = edits.addDataImport(many, "orders<Order[]>(src: Tenant.history())", true);
  assert.match(client.source, /usingClient\(\n  orders<Order\[\]>/);
  assert.throws(() => edits.addDataImport('Component(id: "a/b", name: "B", kind: Kind.section, description: "")\n\nBuild(\n  Text(child: "x")\n)\n', "x<Json>(src: Http(url: \"https://a.b\"))"), /Only a page/);
});

test("deleting every item of a list leaves it empty, a trailing comma and all", () => {
  const trailing = `Page(name: "Home", route: Route(path: "/"))

Build(
  Column(children: [
    Row(children: [
      Text(child: "a"),
      Text(child: "b"),
    ]),
  ])
)
`;
  const out = edits.deleteNodes(trailing, [range(trailing, "Text", 0), range(trailing, "Text", 1)]);
  assert.equal(parseSource(out.source).diagnostics.length, 0);
  assert.match(out.source, /Row\(children: \[\s*\]\)/);
});
