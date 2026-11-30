import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const dynamic = loadStudioModule("dynamicProps");
const actions = loadStudioModule("actionModel");
const { parseSource } = loadStudioModule("parser");
const { analyzeSource } = loadStudioModule("languageService");
const { compileDartProject } = loadStudioModule("dartCompiler");

const { migrateImports } = loadStudioModule("migrateImports");
const plain = (value) => JSON.parse(JSON.stringify(value, (key, item) => (key === "expr" ? undefined : item)));
const component = (build) => `Component(
  dsl: 1, id: "test/dynamic", name: "Dynamic", kind: Kind.section, description: "Dynamic",
  options: [StringOption(name: "size", maxLength: 12, default: "big"), BoolOption(name: "loud", default: false), ActionOption(name: "onPick")],
  states: [BoolState(name: "open", default: false), NumberState(name: "count", default: 0), StringState(name: "mode", default: "a")],
  data: [
    Data(name: "cart", from: Client.cart(), fetch: "client", type: Cart),
    Data(name: "store", from: Client.store(), fetch: "client", type: Store),
    Data(name: "session", from: Client.session(), fetch: "client", type: Session),
    Data(name: "checkout", from: Client.checkout(), fetch: "client", type: ClientCheckout),
  ],
  variants: [Variant(id: "default", label: "Default", build: ${build})],
)
`;
const errors = (source) => plain(analyzeSource(source).diagnostics.filter((issue) => issue.severity === "error"));
/** The value of `name` on the first call named `widget`. */
function argOf(source, widget, name) {
  let found;
  (function walk(expr) {
    if (!expr || found) return;
    if (expr.type === "call" && expr.name === widget) found = expr.args[name];
    if (expr.type === "call") [...Object.values(expr.args), ...expr.positional].forEach(walk);
    if (expr.type === "list") expr.items.forEach(walk);
  })(parseSource(source).root);
  return found;
}

test("read bool and case chains, including a negated bool", () => {
  const source = component(`Text(
    child: "Hi",
    color: state.open ? Color.danger : Color.text,
    size: !options.loud ? FontSize.md : FontSize.xl,
    weight: state.mode == "a" ? FontWeight.bold : state.mode == "b" ? FontWeight.medium : FontWeight.regular
  )`);
  assert.deepEqual(plain(dynamic.readDynamic(source, argOf(source, "Text", "color"))), {
    kind: "bool",
    ref: "state.open",
    whenTrue: { text: "Color.danger" },
    whenFalse: { text: "Color.text" },
  });
  assert.deepEqual(plain(dynamic.readDynamic(source, argOf(source, "Text", "size"))), {
    kind: "bool",
    ref: "options.loud",
    whenTrue: { text: "FontSize.xl" },
    whenFalse: { text: "FontSize.md" },
  });
  assert.deepEqual(plain(dynamic.readDynamic(source, argOf(source, "Text", "weight"))), {
    kind: "cases",
    ref: "state.mode",
    cases: [
      { match: '"a"', value: { text: "FontWeight.bold" } },
      { match: '"b"', value: { text: "FontWeight.medium" } },
    ],
    otherwise: { text: "FontWeight.regular" },
  });
  assert.equal(dynamic.readDynamic(source, argOf(source, "Text", "child")), undefined);
});

test("a chain switching to another state stops at the switch", () => {
  const source = component(`Text(child: "x", color: state.mode == "a" ? Color.danger : options.size == "big" ? Color.primary : Color.text)`);
  const value = plain(dynamic.readDynamic(source, argOf(source, "Text", "color")));
  assert.equal(value.cases.length, 1);
  assert.equal(value.otherwise.text, 'options.size == "big" ? Color.primary : Color.text');
});

test("link, edit, write: the result is valid Duet that compiles to Dart", () => {
  const cases = [
    dynamic.linkDynamic("Color.text", "state.open", true, ""),
    dynamic.linkDynamic("Color.text", "state.mode", false, '"a"'),
    dynamic.linkDynamic("Color.text", "options.size", false, '"big"'),
    dynamic.linkDynamic("Color.text", "state.count", false, "0"),
  ];
  cases[0].whenTrue = { text: "Color.danger" };
  cases[1].cases.push({ match: '"b"', value: { text: "Color.primary" } });
  for (const value of cases) {
    const text = dynamic.writeDynamic(value);
    const source = component(`Text(child: "x", color: ${text})`);
    assert.deepEqual(errors(source), [], text);
    const read = plain(dynamic.readDynamic(source, argOf(source, "Text", "color")));
    assert.deepEqual(read, plain(value), "round trip " + text);
    const dart = compileDartProject({ source });
    assert.equal(dart.success, true, text + " " + JSON.stringify(dart.diagnostics.slice(0, 2)));
  }
  assert.equal(dynamic.unlinkDynamic(cases[0]), "Color.text");
  assert.equal(dynamic.unlinkDynamic(cases[1]), "Color.text");
});

test("a branch that is itself a conditional is bracketed", () => {
  const text = dynamic.writeDynamic({
    kind: "bool",
    ref: "state.open",
    whenTrue: { text: 'state.mode == "a" ? Color.danger : Color.text' },
    whenFalse: { text: "Color.text" },
  });
  assert.equal(text, 'state.open ? (state.mode == "a" ? Color.danger : Color.text) : Color.text');
  assert.deepEqual(errors(component(`Text(child: "x", color: ${text})`)), []);
});

const context = {
  states: { open: "BoolState", count: "NumberState", mode: "StringState" },
  actionOptions: ["onPick"],
  routes: ["menu", "cart", "checkout"],
  pagePaths: ["/deals"],
  bindings: ["product", "product.name", "store.name"],
};

test("actions read into builder nodes and write back unchanged", () => {
  const source = component(`Column(children: [
    Button(label: "a", onTap: Navigate(to: Route.cart)),
    Button(label: "b", onTap: SetState(state: "count", value: state.count + 1)),
    Button(label: "c", onTap: Actions(actions: [Toggle(state: "open"), ShowMessage(message: "Done")])),
    Button(label: "d", onTap: options.onPick),
    Button(label: "e", onTap: AddToCart(product: product, quantity: 1)),
    Button(label: "f", onTap: state.open ? Navigate(to: Route.cart) : Navigate(to: Route.menu))
  ])`);
  const taps = parseSource(source).root.args.variants.items[0].args.build.args.children.items.map((item) => item.args.onTap);
  const nodes = taps.map((tap) => actions.readActionNode(source, tap));
  assert.deepEqual(
    plain(nodes).map((node) => node.kind),
    ["call", "call", "sequence", "option", "call", "unknown"],
  );
  assert.deepEqual(plain(nodes[1]).args, { state: '"count"', value: "state.count + 1" });
  assert.equal(nodes[2].steps.length, 2);
  taps.forEach((tap, index) => assert.equal(actions.writeActionNode(nodes[index]), source.slice(tap.from, tap.to)));
  assert.equal(actions.writeActionNode({ kind: "none" }), undefined);
  assert.equal(actions.writeActionNode({ kind: "sequence", steps: [] }), undefined);
});

test("every offered action starts valid, and its choices stay valid", () => {
  for (const choice of actions.ACTION_CHOICES) {
    const node = actions.starterAction(choice.name, context);
    const text = actions.writeActionNode(node);
    assert.ok(text, choice.name);
    const tap = choice.name === "RunAction" ? "RunAction(action: options.onPick)" : text;
    // As Studio places it: what it reads imported (migrateImports.ts).
    const source = migrateImports(component(`Column(children: [Button(label: "Go", onTap: ${tap})])`));
    assert.deepEqual(errors(source), [], choice.name + ": " + text);
    if (node.kind !== "call") continue;
    for (const parameter of actions.actionParameters(choice.name)) {
      for (const option of actions.parameterChoices(choice.name, parameter.name, node, context)) {
        const variant = actions.writeActionNode(actions.setActionArgument(node, parameter.name, option.value, context));
        assert.deepEqual(
          errors(migrateImports(component(`Column(children: [Button(label: "Go", onTap: ${variant})])`))),
          [],
          `${choice.name}.${parameter.name} = ${option.value}`,
        );
      }
    }
  }
});

test("SetState offers values that suit the state's type", () => {
  const set = (state) => ({ kind: "call", name: "SetState", args: { state: JSON.stringify(state) } });
  const values = (state) => plain(actions.parameterChoices("SetState", "value", set(state), context)).map((item) => item.value);
  assert.deepEqual(values("open"), ["true", "false", "!state.open"]);
  assert.deepEqual(values("count"), ["state.count + 1", "state.count - 1", "0"]);
  assert.equal(values("mode")[0], '""');
  const toggles = plain(actions.parameterChoices("Toggle", "state", { kind: "call", name: "Toggle", args: {} }, context));
  assert.deepEqual(toggles.map((item) => item.label), ["open"], "Toggle offers bool states only");
});

const { renameDeclaration } = loadStudioModule("sourceEdits");
/** The range of the declaration named `name` in `list`. */
function declaration(source, list, name) {
  const item = parseSource(source).root.args[list].items.find((entry) => entry.args.name?.value === name);
  return { from: item.from, to: item.to };
}

test("renaming a state renames every use of it", () => {
  const source = component(`Column(children: [
    Text(child: "Open: \${state.open}", color: state.open ? Color.danger : Color.text),
    Button(label: "a", onTap: Toggle(state: "open")),
    Button(label: "b", onTap: SetState(state: "open", value: !state.open)),
    Text(child: "Count \${state.count}")
  ])`);
  const renamed = renameDeclaration(source, declaration(source, "states", "open"), "state", "expanded").source;
  assert.doesNotMatch(renamed, /state\.open\b|state: "open"|name: "open"/);
  // The template, the colour's condition and SetState's value.
  assert.equal(renamed.match(/state\.expanded\b/g).length, 3, "references, in templates too");
  assert.equal(renamed.match(/state: "expanded"/g).length, 2, "Toggle and SetState");
  assert.match(renamed, /BoolState\(\s*name: "expanded"/);
  assert.match(renamed, /state\.count/, "other states are untouched");
  assert.deepEqual(errors(renamed), []);
});

test("renaming an option renames its uses; bad and taken names are refused", () => {
  const source = component(`Column(children: [
    Text(child: options.size, size: options.loud ? FontSize.xl : FontSize.md),
    Button(label: "Pick", onTap: RunAction(action: options.onPick))
  ])`);
  const renamed = renameDeclaration(source, declaration(source, "options", "onPick"), "options", "onChoose").source;
  assert.match(renamed, /RunAction\(\s*action: options\.onChoose/);
  assert.match(renamed, /ActionOption\(\s*name: "onChoose"/);
  assert.deepEqual(errors(renamed), []);
  assert.throws(() => renameDeclaration(source, declaration(source, "options", "loud"), "options", "size"), /already an option named size/);
  assert.throws(() => renameDeclaration(source, declaration(source, "options", "loud"), "options", "2loud"), /letters, numbers/);
});

test("a rename can keep the selection on another widget", () => {
  const source = component(`Column(children: [Button(label: "a", onTap: Toggle(state: "open"))])`);
  const button = source.indexOf("Button(");
  const result = renameDeclaration(source, declaration(source, "states", "open"), "state", "isOpenNow", { from: button, length: 6 });
  assert.equal(result.source.slice(result.selection.from, result.selection.to), "Button");
});

const { duplicateVariant, deleteNode, setArgument } = loadStudioModule("sourceEdits");
const variantsOf = (source) => parseSource(source).root.args.variants.items;

test("variants: duplicate with a fresh id, rename, delete", () => {
  const source = component(`Text(child: "Hi", size: FontSize.lg)`);
  const first = variantsOf(source)[0];
  const copied = duplicateVariant(source, { from: first.from, to: first.to }, "Compact").source;
  const [a, b] = variantsOf(copied);
  assert.equal(b.args.id.value, "compact");
  assert.equal(b.args.label.value, "Compact");
  assert.equal(copied.slice(b.args.build.from, b.args.build.to), copied.slice(a.args.build.from, a.args.build.to), "same layout");
  assert.deepEqual(errors(copied), []);
  // Another copy named the same gets its own id.
  const again = duplicateVariant(copied, { from: b.from, to: b.to }, "Compact").source;
  assert.deepEqual(plain(variantsOf(again).map((item) => item.args.id.value)), ["default", "compact", "compact-2"]);
  // Rename is its label; delete removes it.
  const third = variantsOf(again)[2];
  const renamed = setArgument(again, { from: third.from, to: third.to }, "label", '"Wide"').source;
  assert.equal(variantsOf(renamed)[2].args.label.value, "Wide");
  const target = variantsOf(renamed)[1];
  const removed = deleteNode(renamed, { from: target.from, to: target.to }, { components: new Map() }).source;
  assert.deepEqual(plain(variantsOf(removed).map((item) => item.args.id.value)), ["default", "compact-2"]);
  assert.deepEqual(errors(removed), []);
});

test("condition cards: screen sizes and several tests drive styles", () => {
  const conditions = loadStudioModule("conditions");
  const model = conditions.readCondition('isDesktop() && !state.open && state.mode == "b"');
  assert.deepEqual(plain(model), {
    join: "&&",
    clauses: [
      { kind: "screen", size: "isDesktop", not: false },
      { kind: "flag", ref: "state.open", not: true },
      { kind: "compare", ref: "state.mode", op: "==", value: '"b"' },
    ],
  });
  assert.equal(conditions.writeCondition(model), 'isDesktop() && !state.open && state.mode == "b"');
  assert.equal(conditions.describeCondition("isMobile() || state.open"), "mobile or open");
  assert.equal(conditions.readCondition("isMobile() && state.open || isTablet()"), undefined, "mixed joins stay code");
  assert.equal(conditions.readCondition("cartCount > 0").clauses[0].kind, "compare", "data compares too");

  // A property linked to a condition, both spellings, and back.
  const source = component('Box(padding: isDesktop() && state.open ? Space.xl : Space.md, margin: isMobile() && Insets(x: Space.sm), child: Text(child: "x"))');
  assert.deepEqual(errors(source), []);
  const padding = dynamic.readDynamic(source, argOf(source, "Box", "padding"));
  assert.deepEqual(plain(padding), { kind: "when", condition: "isDesktop() && state.open", whenTrue: { text: "Space.xl" }, whenFalse: { text: "Space.md" } });
  const margin = dynamic.readDynamic(source, argOf(source, "Box", "margin"));
  assert.equal(margin.kind, "when");
  assert.equal(margin.whenFalse, null, "the && shorthand is unset otherwise");
  assert.equal(dynamic.writeDynamic(margin), "isMobile() && Insets(x: Space.sm)");
  assert.equal(dynamic.writeDynamic({ ...margin, condition: "isMobile() || isTablet()" }), "(isMobile() || isTablet()) && Insets(x: Space.sm)");
  assert.equal(dynamic.writeDynamic(dynamic.linkCondition("Space.md", "isDesktop()")), "isDesktop() ? Space.md : Space.md");
  assert.equal(dynamic.unlinkDynamic(padding), "Space.md");
  // Logic on a true/false property isn't a style condition.
  const logic = component('Button(label: "Go", disabled: state.open && options.loud, onTap: ShowMessage(message: "x"))');
  assert.equal(dynamic.readDynamic(logic, argOf(logic, "Button", "disabled")), undefined);
});

test("one edit sets several properties of a widget", () => {
  const edits = loadStudioModule("sourceEdits");
  const source = component('Box(padding: Space.md, child: Text(child: "x"))');
  const box = parseSource(source).root.args.variants.items[0].args.build;
  const edit = edits.setArguments(source, { from: box.from, to: box.to }, [["padding", "isDesktop() ? Space.xl : Space.md"], ["margin", "Space.sm"]]);
  assert.match(edit.source, /Box\(padding: isDesktop\(\) \? Space\.xl : Space\.md, child: Text\(child: "x"\), margin: Space\.sm\)|margin: Space\.sm/);
  assert.deepEqual(errors(edit.source), []);
});

test("prop drilling: a parent's state becomes the component's option, passed from every use", () => {
  const drilling = loadStudioModule("propDrilling");
  const page = `Component(
  dsl: 1, id: "test/home", name: "Home", kind: Kind.section, description: "Home",
  states: [BoolState(name: "open", default: true), StringState(name: "mode", default: "a")],
  variants: [Variant(id: "default", label: "Default", build: Column(children: [Card(), Card(open: state.open)]))],
)
`;
  const card = `Component(
  dsl: 1, id: "test/card", name: "Card", kind: Kind.section, description: "Card",
  variants: [Variant(id: "default", label: "Default", build: Box(padding: Space.md, child: Text(child: "x")))],
)
`;
  const drivers = plain(drilling.inheritedDrivers("Card", { home: page, Card: card, other: card }));
  assert.deepEqual(drivers.map((item) => [item.ref, item.type, item.from]), [
    ["state.open", "BoolState", "home"],
    ["state.mode", "StringState", "home"],
  ]);
  const open = drivers[0];
  const option = drilling.optionFor(card, open);
  assert.equal(option.name, "open");
  assert.match(option.add, /^BoolOption\(name: "open", label: "Open", default: true\)$/);
  // Every use gets the value, unless it already passes one.
  const passed = drilling.passToUses(page, "Card", "open", "state.open");
  assert.equal((passed.match(/Card\(open: state\.open\)/g) ?? []).length, 2);
  // In the component: the option, and the property follows it.
  const box = parseSource(card).root.args.variants.items[0].args.build;
  const edit = drilling.drillProperty(card, { from: box.from, to: box.to }, "padding", "Space.md", option.name, open, option.add);
  assert.match(edit.source, /BoolOption\(\s*name: "open",\s*label: "Open",\s*default: true\s*\)/);
  assert.match(edit.source, /padding: options\.open \? Space\.md : Space\.md/);
  assert.equal(edit.source.slice(edit.selection.from, edit.selection.to), "Box", "the widget stays selected");
  assert.deepEqual(errors(edit.source), []);
  // An option already there with the same name and type is reused; another type gets a new name.
  assert.equal(drilling.optionFor(edit.source, open).add, undefined);
  assert.equal(drilling.optionFor(edit.source, { ...open, type: "StringState" }).name, "open2");
});

test("text suggests data while typing: an imported cart offers its count, total and lines' fields", () => {
  const data = loadStudioModule("dataBindings");
  const source = component('Text(child: "x")');
  const at = source.indexOf("Text(");
  const inserts = (word) => plain(data.dataSuggestions(source, at, word, 20)).map((item) => item.insert);
  const cart = inserts("cart");
  for (const want of ["cart.lines.length", "cart.count", "formatMoney(cart.total_cents)"])
    assert.ok(cart.includes(want), want + " in " + cart.join(", "));
  assert.ok(inserts("cart.lin").includes("cart.lines.length"));
  assert.ok(inserts("store.na").includes("store.name"));
  assert.ok(inserts("state.op").includes("state.open"), "states too");
  assert.deepEqual(inserts("c"), [], "one letter is too few");
  // Every suggestion is valid where text with data goes.
  for (const insert of cart) assert.deepEqual(errors(component(`Text(child: "\${${insert}}")`)), [], insert);
  // A list's items' fields come through its ForEach alias.
  const loop = component('ForEach(items: cart.lines, as: "line", child: Text(child: "x"))');
  const line = plain(data.dataSuggestions(loop, loop.lastIndexOf("Text("), "line", 20)).map((item) => item.insert);
  for (const want of ["line.name", "line.quantity", "formatMoney(line.line_total_cents)"])
    assert.ok(line.includes(want), want + " in " + line.join(", "));
  for (const insert of line) assert.deepEqual(errors(component(`ForEach(items: cart.lines, as: "line", child: Text(child: "\${${insert}}"))`)), [], insert);
});

test("picking a suggestion turns the word into ${…}, or finishes an open one", () => {
  const { dataWordAt } = loadStudioModule("dataBindings");
  const plainWord = dataWordAt("You have cart", 13);
  assert.equal(plainWord.word, "cart");
  assert.deepEqual(plain(plainWord.apply("cart.length")), { text: "You have ${cart.length}", caret: 23 });
  const inside = dataWordAt("Total ${cartT", 13);
  assert.equal(inside.word, "cartT");
  assert.equal(inside.apply("formatMoney(cartTotal)").text, "Total ${formatMoney(cartTotal)}");
  assert.equal(dataWordAt("Hi there ", 9), undefined);
});

test("conditions also test the current page and any data in scope", () => {
  const conditions = loadStudioModule("conditions");
  const text = 'isCurrentRoute(Route.cart) && cart.count > 0 && store.is_open && !session.signed_in && checkout.payment_method == "card"';
  const model = plain(conditions.readCondition(text));
  assert.deepEqual(model.clauses, [
    { kind: "route", route: "Route.cart", not: false },
    { kind: "compare", ref: "cart.count", op: ">", value: "0" },
    { kind: "flag", ref: "store.is_open", not: false },
    { kind: "flag", ref: "session.signed_in", not: true },
    { kind: "compare", ref: "checkout.payment_method", op: "==", value: '"card"' },
  ]);
  assert.equal(conditions.writeCondition(model), text);
  assert.equal(conditions.describeCondition("!isCurrentRoute(Route.menu) || cartCount >= 3"), "not on menu or cartCount is at least 3");
  assert.deepEqual(errors(component(`Text(child: "x", color: ${text} ? Color.danger : Color.text)`)), []);
  // Tokens aren't data: Color.primary isn't a test.
  assert.equal(conditions.readCondition("Color.primary"), undefined);
});
