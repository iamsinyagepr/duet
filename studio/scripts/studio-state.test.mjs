import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Transpile the real reducers/adapters; no browser or test-only production code.
function modules(globals = {}) {
  const cache = new Map();
  function load(file) {
    const path = resolve(
      "src/lib/studio",
      file + (file.endsWith(".ts") ? "" : ".ts"),
    );
    if (cache.has(path)) return cache.get(path).exports;
    const module = { exports: {} };
    cache.set(path, module);
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    runInNewContext(
      code,
      {
        exports: module.exports,
        module,
        TextEncoder,
        URL,
        structuredClone,
        crypto,
        window: { setTimeout, clearTimeout },
        require: (name) =>
          name === "@sinyagepr/storefront-sdk"
            ? (globals.storefrontSdk ?? {
                api: {},
                configureStorefrontSDK() {},
              })
            : load(resolve(dirname(path), name)),
        ...globals,
      },
      { filename: path },
    );
    return module.exports;
  }
  return load;
}
const load = modules();
const { moveSourceBlock } = load("sourceMoves");
const { childrenOf, literalValue } = load("parser");
const { sourceBytes, MAX_SOURCE_BYTES, defaultPreview } = load("types");
const { initialWorkspace, workspaceReducer } = load("workspaceReducer");
test("Initial storefront workspace opens Select location while preserving the authored entry route", () => {
  const draft = { ...project(), type: "app", entryPageId: "menu", pages: [
    {id: "menu", path: "/menu", source: "menu"},
    {id: "location", path: "/select-location", source: "location"},
  ] };
  const before = JSON.stringify(draft);
  assert.equal(initialWorkspace(draft).activePageId, "location");
  assert.equal(JSON.stringify(draft), before);
  assert.equal(initialWorkspace({...draft, pages: [draft.pages[0]]}).activePageId, "menu");
  assert.equal(initialWorkspace(project()).activePageId, undefined);
});
const { diffSource } = load("diff");
function project(accountId = "account-a") {
  return {
    id: "draft",
    accountId,
    name: "Card",
    description: "",
    exampleId: "product-card",
    source: "first",
    type: "component",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    preview: defaultPreview("vertical"),
    revisions: [],
  };
}
test("autosave completion preserves newer edits and keeps the draft dirty", () => {
  let state = workspaceReducer(initialWorkspace(project()), {
    type: "source",
    source: "second",
  });
  const saving = state.draft;
  state = workspaceReducer(state, { type: "source", source: "third" });
  const saved = { ...saving, revisions: [{ id: "saved" }] };
  state = workspaceReducer(state, {
    type: "saved",
    project: saved,
    savedDraft: saving,
  });
  assert.equal(state.draft.source, "third");
  assert.equal(state.dirty, true);
  assert.equal(state.draft.revisions[0].id, "saved");
  const current = state.draft;
  state = workspaceReducer(state, {
    type: "saved",
    project: current,
    savedDraft: current,
  });
  assert.equal(state.dirty, false);
});
test("replacing a draft for restore clears dirty state and keeps selected panels", () => {
  let state = workspaceReducer(initialWorkspace(project()), {
    type: "file",
    file: "metadata",
  });
  state = workspaceReducer(state, { type: "source", source: "changed" });
  state = workspaceReducer(state, {
    type: "replace",
    project: { ...project(), source: "restored" },
  });
  assert.equal(state.dirty, false);
  assert.equal(state.file, "metadata");
  assert.equal(state.draft.source, "restored");
});
test("source limit counts UTF-8 bytes rather than characters", () => {
  assert.equal(sourceBytes("a".repeat(MAX_SOURCE_BYTES)), MAX_SOURCE_BYTES);
  assert.equal(
    sourceBytes("\u{1F600}".repeat(MAX_SOURCE_BYTES / 4)),
    MAX_SOURCE_BYTES,
  );
  assert.ok(
    sourceBytes("\u{1F600}".repeat(MAX_SOURCE_BYTES / 4 + 1)) >
      MAX_SOURCE_BYTES,
  );
});
test("bounded revision diff reconstructs both sources including empty lines", () => {
  for (const [before, after] of [
    ["", "new"],
    ["same", "same"],
    ["a\nb\nc", "a\nnew\nc"],
    ["a\n", "\na"],
    ["x\n".repeat(8000), "y\n".repeat(8000)],
  ]) {
    const diff = diffSource(before, after);
    assert.equal(
      diff
        .filter((line) => line.kind !== "added")
        .map((line) => line.text)
        .join("\n"),
      before,
    );
    assert.equal(
      diff
        .filter((line) => line.kind !== "removed")
        .map((line) => line.text)
        .join("\n"),
      after,
    );
  }
});
test("unavailable IndexedDB retains isolated drafts in memory and rejects invalid data", async () => {
  const failed = modules({
    indexedDB: {
      open() {
        throw new Error("blocked");
      },
    },
  });
  const { LocalStudioRepository } = failed("localRepository");
  const a = new LocalStudioRepository("account-a"),
    b = new LocalStudioRepository("account-b");
  await a.load();
  await b.load();
  assert.equal(a.mode, "memory");
  await a.save({
    schemaVersion: 1,
    projects: [project()],
    library: ["product-card"],
  });
  const recovered = new LocalStudioRepository("account-a");
  assert.equal((await recovered.load()).projects[0].source, "first");
  assert.equal((await b.load()).projects.length, 0);
  await assert.rejects(() =>
    b.save({ schemaVersion: 1, projects: [project()], library: [] }),
  );
  await assert.rejects(() =>
    a.save({
      schemaVersion: 1,
      projects: [{ ...project(), source: "a".repeat(MAX_SOURCE_BYTES + 1) }],
      library: [],
    }),
  );
  await assert.rejects(() =>
    a.save({
      schemaVersion: 1,
      projects: [
        { ...project(), preview: { ...defaultPreview(), device: "broken" } },
      ],
      library: [],
    }),
  );
});

const { analyzeSource } = load("languageService");
const { evaluate } = load("evaluator");
const { STUDIO_EXAMPLES } = load("exampleSources");
const {
  componentReferences,
  newComponentSource,
  placeComponent,
  ensurePlacedHeader,
  validateComponentName,
} = load("projectComponents");
const { analyzeComponents } = load("languageService");
test("all source examples parse and pass local checks", () => {
  for (const example of STUDIO_EXAMPLES) {
    const result = analyzeSource(
      example.source,
      componentReferences(example.componentSources),
    );
    assert.equal(
      result.diagnostics.length,
      0,
      example.name + ": " + JSON.stringify(result.diagnostics),
    );
    assert.ok(result.variants.length > 0);
  }
});
// A component reading the chosen store (its own client import) and products a page passes it.
const sample = (build) =>
  'Component(dsl: 1, id: "studio/test", name: "Test", kind: Kind.section, description: "Test", options: [DataOption(name: "products", type: Product, list: true)], data: [Data(name: "store", from: Client.store(), fetch: "client", type: Store)], variants: [Variant(id: "main", label: "Main", build: ' +
  build +
  ")])";
test("local parser reports syntax, unknown constructors, parameters, scopes and tokens", () => {
  for (const [build, message] of [
    ['Text(child: "Unclosed)', "Unclosed"],
    ["UnknownWidget()", "Unsupported"],
    ["Text(children: [])", "Unknown parameter"],
    ["Text(child: customer.email)", "Unknown data scope"],
    ["Text(color: Color.unlisted)", "Unknown token"],
    ["Grid(children: [])", "one of cols, minItemWidth or maxItemWidth"],
    ['ForEach(child: Text(child: "Missing fields"))', "requires items"],
  ]) {
    const result = analyzeSource(sample(build));
    assert.ok(
      result.diagnostics.some((issue) => issue.message.includes(message)),
      message + ": " + JSON.stringify(result.diagnostics),
    );
  }
});
test("interpolation, operator precedence, indexing and null fallback evaluate as data", () => {
  for (const [expression, expected] of [
    ['"Hello ${store.name}"', "Hello Sunday Kitchen"],
    ["1 + 2 * 3", 7],
    ['true ? "yes" : "no"', "yes"],
    ['null ?? "fallback"', "fallback"],
    ["[10, 20][1]", 20],
    ["formatMoney(6900)", "R\u00a069,00"],
    ['"escaped \\$ and quote \\""', 'escaped $ and quote "'],
  ]) {
    const result = analyzeSource(sample("Text(child: " + expression + ")"));
    assert.equal(
      result.diagnostics.length,
      0,
      JSON.stringify(result.diagnostics),
    );
    const value = evaluate(
      result.variants[0].args.build.args.child,
      { store: { name: "Sunday Kitchen", currency: "ZAR" } },
      { width: 375, steps: 0 },
    );
    assert.equal(value, expected);
  }
});
test("edited source defaults and build literals are read from the current document", () => {
  const original = STUDIO_EXAMPLES.find(
    (example) => example.id === "product-card",
  );
  const source = original.source
    .replace('default: "Add"', 'default: "Order now"')
    .replace("size: FontSize.lg", "size: FontSize.xxl");
  const result = analyzeSource(source);
  assert.equal(result.diagnostics.length, 0);
  const cta = result.options.find(
    (option) => option.args.name.value === "ctaLabel",
  );
  assert.equal(
    evaluate(cta.args.default, {}, { width: 375, steps: 0 }),
    "Order now",
  );
});
test("cyclic parts and oversized nesting are rejected without executing source", () => {
  const cyclic = sample('Use(part: "a")').replace(
    "variants:",
    'parts: [Part(name: "a", build: Use(part: "b")), Part(name: "b", build: Use(part: "a"))], variants:',
  );
  assert.ok(
    analyzeSource(cyclic).diagnostics.some((issue) =>
      issue.message.includes("Cyclic"),
    ),
  );
  const nested = sample(
    "Box(child: ".repeat(80) + 'Text(child: "End")' + ")".repeat(80),
  );
  assert.ok(
    analyzeSource(nested).diagnostics.some((issue) =>
      issue.message.includes("depth"),
    ),
  );
  assert.ok(
    analyzeSource(sample("Text(child: globalThis.process)")).diagnostics.length,
  );
  assert.ok(
    analyzeSource(sample("Text(child: store.constructor)")).diagnostics.length,
  );
});

test("storefront starter declares every app route and locally valid page sources", () => {
  const { storefrontTemplate: template } = load("storefrontTemplate");
  const { analyzeSource } = load("languageService");
  const { validAppFiles } = load("appFiles");
  assert.equal(validAppFiles(template), true);
  assert.equal(template.pages.length, 11);
  assert.equal(new Set(template.pages.map((page) => page.path)).size, 11);
  for (const source of [
    ...Object.values(template.componentSources),
    ...template.pages.map((page) => page.source),
  ]) {
    const result = analyzeSource(
      source,
      componentReferences(template.componentSources),
    );
    assert.equal(
      result.diagnostics.length,
      0,
      JSON.stringify(result.diagnostics) + source,
    );
  }
});
test("page switching preserves independent unsaved edits, the shared shell and autosave races", () => {
  const { storefrontTemplate: template } = load("storefrontTemplate");
  const { documentSource, appFiles, SHELL_ID } = load("appFiles");
  let state = initialWorkspace({
    ...project(),
    ...appFiles(template),
    entryPageId: "menu",
    source: template.pages.find((page) => page.id === "menu").source,
  });
  state = workspaceReducer(state, { type: "page", pageId: "menu" });
  state = workspaceReducer(state, { type: "source", source: "new menu" });
  state = workspaceReducer(state, { type: "page", pageId: "cart" });
  state = workspaceReducer(state, { type: "source", source: "new cart" });
  const saving = state.draft;
  state = workspaceReducer(state, { type: "page", pageId: SHELL_ID });
  state = workspaceReducer(state, { type: "source", source: "new header" });
  state = workspaceReducer(state, {
    type: "saved",
    savedDraft: saving,
    project: saving,
  });
  assert.equal(state.dirty, true);
  assert.equal(documentSource(state.draft, "menu"), "new menu");
  assert.equal(documentSource(state.draft, "cart"), "new cart");
  assert.equal(documentSource(state.draft, SHELL_ID), "new header");
  assert.equal(state.draft.source, "new menu");
  const copied = appFiles(state.draft);
  copied.pages[0].source = "mutated copy";
  assert.equal(documentSource(state.draft, "menu"), "new menu");
  const before = state;
  assert.equal(
    workspaceReducer(state, { type: "page", pageId: "missing" }),
    before,
  );
});
test("app bundles reject duplicate IDs, oversized page sources and invalid entries", () => {
  const { storefrontTemplate: template } = load("storefrontTemplate");
  const { validAppFiles, appFiles } = load("appFiles");
  assert.equal(validAppFiles({}), true);
  assert.equal(
    validAppFiles({ ...appFiles(template), entryPageId: "missing" }),
    false,
  );
  const duplicate = appFiles(template);
  duplicate.pages[1].id = duplicate.pages[0].id;
  assert.equal(validAppFiles(duplicate), false);
  const large = appFiles(template);
  large.pages[1].source = "X".repeat(MAX_SOURCE_BYTES + 1);
  assert.equal(validAppFiles(large), false);
  assert.equal(
    validAppFiles({ ...appFiles(template), shellSource: undefined }),
    false,
  );
});

test("completion scan detects constructor keys, nested calls and incomplete strings", () => {
  const { completionCall } = load("completionContext");
  const call = completionCall('Component(dsl: 1, name: "Test", ');
  assert.equal(call.name, "Component");
  assert.equal(call.parameter, true);
  assert.ok(call.keys.includes("name"));
  assert.ok(call.keys.includes("dsl"));
  assert.equal(
    completionCall("Component(variants: [Variant(build: Text(").name,
    "Text",
  );
  assert.equal(completionCall('Text(child: "Hello ').inText, true);
  assert.equal(completionCall("Text(child: ").parameter, false);
});
test("legacy storefront projects gain the missing flow pages without losing edited pages", () => {
  const { ensureStorefrontFlow, storefrontTemplate } =
    load("storefrontTemplate");
  const old = {
    exampleId: "storefront-app",
    entryPageId: "menu",
    pages: storefrontTemplate.pages
      .filter((page) => !["location", "stores"].includes(page.id))
      .map((page) => ({ ...page, source: "Edited " + page.id })),
  };
  const upgraded = ensureStorefrontFlow(old);
  assert.equal(upgraded.pages.length, 11);
  assert.equal(upgraded.entryPageId, "menu");
  assert.equal(
    upgraded.pages.find((page) => page.id === "menu").source,
    "Edited menu",
  );
  assert.equal(ensureStorefrontFlow(upgraded), upgraded);
});
test("live data maps public catalogue fields and nested product choices without customer data", () => {
  const { publicMenu, endpoint } = load("liveData");
  const mapped = publicMenu({
    store: { id: "shop", name: "Live shop", currency: "USD", secret: "hidden" },
    categories: [
      {
        products: [
          {
            id: "p",
            name: "Live product",
            display_price_cents: 500,
            is_available: true,
            is_available_online: true,
            price_cents: 10,
            addon_groups: [
              {
                id: "g",
                name: "Size",
                is_active: true,
                is_required: true,
                min_select: 1,
                max_select: 1,
                options: [
                  {
                    id: "a",
                    name: "Large",
                    price_delta_cents: 100,
                    is_available: true,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(mapped.store.currency, "USD");
  assert.equal(mapped.products[0].needs_selection, true);
  assert.equal(mapped.products[0].addon_groups[0].choices[0].price, 100);
  assert.equal("secret" in mapped.store, false);
  assert.equal("price_cents" in mapped.products[0], false);
  assert.equal(
    endpoint("https://tenant.example/api/v1/"),
    "https://tenant.example",
  );
  assert.throws(() => endpoint("javascript:alert(1)"));
  assert.throws(() => endpoint("https://user:pass@tenant.example"));
});

const { formatSource, formattedPosition } = load("formatter");
const { lex, parseSource } = load("parser");
const tokenText = (source) =>
  JSON.stringify(lex(source).map((token) => [token.kind, token.text]));
test("formatting preserves every starter's syntax and is stable on repeated use", () => {
  const { componentSource, editableWidgets } = load("componentSources");
  const sources = STUDIO_EXAMPLES.flatMap((example) => [
    example.source,
    example.shellSource,
    ...(example.pages ?? []).map((page) => page.source),
  ]).filter(Boolean);
  sources.push(...editableWidgets.map(componentSource));
  for (const source of sources) {
    const formatted = formatSource(source);
    assert.equal(parseSource(formatted).diagnostics.length, 0);
    assert.equal(tokenText(formatted), tokenText(source));
    assert.equal(formatSource(formatted), formatted);
  }
});
test("formatting retains comments, escaped strings, interpolation and expression meaning", () => {
  const source = sample(
    `Column(children:[// heading\n Text(child:"Hello \${product.name}, /* literal */",description:"say \\\"hi\\\""),/* keep this\n  detail */ Text(child:(-2+3)*4 > 0 ? product.name : \"none\")])`,
  );
  const formatted = formatSource(source);
  assert.equal(tokenText(formatted), tokenText(source));
  assert.ok(formatted.includes("// heading"));
  assert.ok(formatted.includes("/* keep this\n  detail */"));
  assert.equal(formatSource(formatted), formatted);
  const position = source.indexOf("product.name");
  assert.equal(
    formatted.slice(
      formattedPosition(source, formatted, position),
      formattedPosition(source, formatted, position) + 12,
    ),
    "product.name",
  );
  const originalRoot = parseSource(source).root;
  const formattedRoot = parseSource(formatted).root;
  const originalBuild = originalRoot.args.variants.items[0].args.build;
  const formattedBuild = formattedRoot.args.variants.items[0].args.build;
  assert.equal(
    JSON.stringify(evaluate(originalBuild, {}, { width: 375, steps: 0 })),
    JSON.stringify(evaluate(formattedBuild, {}, { width: 375, steps: 0 })),
  );
});
test("formatting refuses incomplete source and oversized output", () => {
  assert.throws(() => formatSource("Component(name:"), /Cannot format source/);
  const dense =
    "/*" +
    "x".repeat(64000) +
    "*/Component(children:[" +
    "Text(child:1),".repeat(100) +
    "] )";
  assert.ok(sourceBytes(dense) < MAX_SOURCE_BYTES);
  assert.throws(() => formatSource(dense), /64 KB/);
});

test("project components expose options as parameters and validate nested calls and cycles", () => {
  const sources = {
    PromoBanner: newComponentSource("PromoBanner", "Promotional message"),
    Wrapper: sample('PromoBanner(title: "Nested")'),
  };
  const registry = componentReferences(sources);
  assert.equal(registry.get("PromoBanner").parameters.title, "String");
  assert.equal(
    analyzeSource(sample("Wrapper()"), registry).diagnostics.length,
    0,
  );
  assert.equal(
    analyzeSource(sample('PromoBanner(title: "Hello")'), registry).diagnostics
      .length,
    0,
  );
  assert.ok(
    analyzeSource(sample("PromoBanner(title: 5)"), registry).diagnostics.some(
      (issue) => issue.message.includes("must be text"),
    ),
  );
  assert.ok(
    analyzeSource(sample("PromoBanner(unknown: 5)"), registry).diagnostics.some(
      (issue) => issue.message.includes("Unknown parameter"),
    ),
  );
  assert.equal(analyzeComponents(sources).Wrapper.diagnostics.length, 0);
  const cyclic = analyzeComponents({ A: sample("B()"), B: sample("A()") });
  assert.ok(
    cyclic.A.diagnostics.some((issue) => issue.code === "component-cycle"),
  );
  assert.ok(validateComponentName("bad name"));
  assert.ok(validateComponentName("Text"));
  assert.ok(validateComponentName("PromoBanner", sources));
});
test("components can move within a page without duplicating instances or losing arguments", () => {
  const source = sample(
    'Column(children: [SharedHeader(brand: "Kept"), Text(child: "Body")])',
  );
  const placed = placeComponent(source, "SharedHeader", "bottom");
  const root = parseSource(placed).root;
  const build = root.args.variants.items[0].args.build;
  assert.equal(build.args.children.items.at(-1).name, "SharedHeader");
  assert.equal(build.args.children.items.at(-1).args.brand.value, "Kept");
  assert.equal(
    lex(placed).filter((token) => token.text === "SharedHeader").length,
    1,
  );
  assert.ok(placed.includes('Text(child: "Body")'));
  assert.throws(
    () => placeComponent("Component(", "SharedHeader", "top"),
    /syntax/,
  );
});
test("legacy shell migration preserves header edits and makes page placement explicit", () => {
  const legacy = {
    ...project(),
    pages: [
      {
        id: "menu",
        name: "Menu",
        path: "/",
        source: sample('Text(child: "Edited body")'),
      },
    ],
    entryPageId: "menu",
    shellSource: sample(
      'StoreHeader(brand: "Edited brand", ordersLabel: "Receipts")',
    ),
  };
  const next = ensurePlacedHeader(legacy);
  assert.ok(next.componentSources.SharedHeader.includes('"Edited brand"'));
  assert.ok(next.componentSources.SharedHeader.includes('"Receipts"'));
  assert.ok(next.pages[0].source.includes("SharedHeader()"));
  assert.ok(next.pages[0].source.includes('"Edited body"'));
  assert.equal(ensurePlacedHeader(next), next);
  const registry = componentReferences(next.componentSources);
  assert.equal(analyzeSource(next.source, registry).diagnostics.length, 0);
  const state = workspaceReducer(initialWorkspace(next), {
    type: "source",
    pageId: "component:SharedHeader",
    source: "edited header",
  });
  assert.equal(state.draft.shellSource, "edited header");
  assert.equal(state.draft.componentSources.SharedHeader, "edited header");
});

test("moving a component preserves adjacent comments and removes nested duplicates", () => {
  for (const build of [
    "Column(children: [SharedHeader(), SharedHeader(),])",
    'Column(children: [Text(child: "Keep"), SharedHeader(), SharedHeader(),])',
    'Column(children: [SharedHeader(), // keep comment\n Column(children: [SharedHeader(), Text(child: "Nested")])])',
  ]) {
    const moved = placeComponent(sample(build), "SharedHeader", "bottom");
    assert.equal(parseSource(moved).diagnostics.length, 0, moved);
    assert.equal(
      lex(moved).filter((token) => token.text === "SharedHeader").length,
      1,
      moved,
    );
    if (build.includes("// keep comment"))
      assert.ok(moved.includes("// keep comment"));
  }
});

test("the editable shared header keeps a live cart-count label", () => {
  const { sharedHeaderSource } = load("projectComponents");
  const header = analyzeSource(sharedHeaderSource());
  assert.equal(header.diagnostics.length, 0);
  const label =
    header.variants[0].args.build.args.children.items[1].args.children.items[2]
      .args.label;
  assert.equal(
    evaluate(
      label,
      { options: { cartLabel: "Basket" }, cart: { count: 3 } },
      { width: 375, steps: 0 },
    ),
    "Basket (3)",
  );
});

const { referenceAt } = load("editorReference");
test("hover resolves built-in and custom documentation without matching strings or comments", () => {
  const source = sample(
    'Column(children: [Text(child: "Text()"), /* Text() */ Text(child: "Actual")])',
  );
  const actual = source.lastIndexOf("Text(child:");
  const found = referenceAt(source, actual + 2, 1);
  assert.equal(found.entry.name, "Text");
  assert.ok(found.entry.parameters.child);
  assert.ok(found.entry.usage.includes("Text("));
  assert.equal(referenceAt(source, source.indexOf("Text()") + 2, 1), null);
  assert.equal(referenceAt(source, source.indexOf("/* Text()") + 5, 1), null);
  const registry = componentReferences({
    PromoBanner: newComponentSource("PromoBanner", "Promotional banner"),
  });
  const custom = referenceAt("Column(children: [PromoBanner(", 22, 1, registry);
  assert.equal(custom.entry.name, "PromoBanner");
  assert.equal(custom.entry.parameters.title, "String");
  assert.ok(custom.entry.usage.includes('title: "PromoBanner"'));
  assert.equal(referenceAt('Text(child: "PromoBanner(', 16, 1, registry), null);
});
test("Flutter-style layout references and parent/constraint checks stay consistent", () => {
  const valid = [
    'SizedBox(height: 240, child: Stack(children: [Positioned(top: -8, left: 0, right: 0, child: Text(child: "Overlay"))]))',
    'Flex(direction: Axis.horizontal, mainAxisAlignment: MainAxisAlignment.spaceEvenly, crossAxisAlignment: CrossAxisAlignment.center, children: [Expanded(flex: 2, child: Text(child: "A")), Flexible(fit: FlexFit.loose, child: Text(child: "B"))])',
    'Row(mainAxisSize: MainAxisSize.min, children: [Text(child: "A")])',
    'Wrap(spacing: Space.sm, runSpacing: Space.md, alignment: WrapAlignment.center, children: [Text(child: "A"), Text(child: "B")])',
  ];
  for (const build of valid)
    assert.equal(analyzeSource(sample(build)).diagnostics.length, 0, build);
  for (const [build, message] of [
    ['Positioned(top: 0, child: Text(child: "A"))', "direct Stack"],
    [
      'Stack(children: [Positioned(left: 0, right: 0, width: 20, child: Text(child: "A"))])',
      "at most two",
    ],
    ['Flexible(child: Text(child: "A"))', "direct Row"],
    ['Row(children: [Expanded(flex: -1, child: Text(child: "A"))])', "integer"],
    ["SizedBox(height: -10)", "non-negative"],
  ])
    assert.ok(
      analyzeSource(sample(build)).diagnostics.some((issue) =>
        issue.message.includes(message),
      ),
      build,
    );
  const { constructors } = load("registry");
  for (const name of [
    "Stack",
    "Positioned",
    "Flex",
    "Flexible",
    "Wrap",
    "SizedBox",
  ]) {
    const item = constructors.find((item) => item.name === name);
    assert.equal(
      analyzeSource(sample(item.usage)).diagnostics.length,
      0,
      item.usage,
    );
  }
});

test("screen-height scaffold and scroll views accept headers, footers and viewport bindings", () => {
  const builds = [
    'Scaffold(appBar: Text(child: "Header"), body: ScrollView(label: "Menu", child: Text(child: "Body")), bottomNavigationBar: Text(child: "Footer"))',
    'SizedBox(height: viewport.height, child: Column(children: [Expanded(child: ScrollView(child: Text(child: "Long content"))), Text(child: "Footer")]))',
    'SizedBox(width: 240, height: 80, child: ScrollView(direction: Axis.horizontal, child: Row(mainAxisSize: MainAxisSize.min, children: [Text(child: "Wide content")])))',
  ];
  for (const build of builds)
    assert.equal(analyzeSource(sample(build)).diagnostics.length, 0, build);
  assert.ok(
    analyzeSource(
      sample('Scaffold(bottomNavigationBar: Text(child: "Footer"))'),
    ).diagnostics.some((issue) => issue.message.includes("requires body")),
  );
  const example = readFileSync(
    "docs/studio-editor/BOTTOM_NAVIGATION_EXAMPLE.duet",
    "utf8",
  );
  assert.equal(analyzeSource(example).diagnostics.length, 0);
  assert.equal(formatSource(formatSource(example)), formatSource(example));
  const overlayExample = readFileSync(
    "docs/studio-editor/SCREEN_OVERLAY_EXAMPLE.duet",
    "utf8",
  );
  assert.equal(analyzeSource(overlayExample).diagnostics.length, 0);
  assert.equal(
    formatSource(formatSource(overlayExample)),
    formatSource(overlayExample),
  );
});

test("route helpers inspect the preview path and match tokens, aliases and dynamic selections", () => {
  const { previewRoute, routeForTarget, matchesRoute } = load("previewRoute");
  const run = (expression, route) => {
    const analysis = analyzeSource(sample("Text(child: " + expression + ")"));
    assert.deepEqual(Array.from(analysis.diagnostics), []);
    return evaluate(
      analysis.variants[0].args.build.args.child,
      { route },
      { width: 375, steps: 0, route },
    );
  };
  const cart = previewRoute({ id: "cart", path: "/cart" });
  assert.equal(run("currentRoute()", cart), "/cart");
  assert.equal(run("isCurrentRoute(Route.cart)", cart), true);
  assert.equal(run('isCurrentRoute("/cart")', cart), true);
  assert.equal(run("isCurrentRoute(Route.menu)", cart), false);
  assert.equal(run("route.pageId", cart), "cart");
  assert.equal(run("route.pattern", cart), "/cart");
  assert.equal(
    run('isCurrentRoute(Route.cart) ? "selected" : "normal"', cart),
    "selected",
  );
  const menu = previewRoute({ id: "menu", path: "/" });
  assert.ok(matchesRoute(menu, "Route.home"));
  assert.ok(matchesRoute(menu, "Route.menu"));
  assert.ok(matchesRoute(previewRoute(), "Route.menu"));
  const product = previewRoute(
    { id: "product", path: "/product/$productId" },
    { productId: "a/b c" },
  );
  assert.equal(run("currentRoute()", product), "/product/a%2Fb%20c");
  assert.equal(
    run('isCurrentRoute(Route.product(id: "a/b c"))', product),
    true,
  );
  assert.equal(
    run('isCurrentRoute(Route.product(id: "other"))', product),
    false,
  );
  assert.ok(matchesRoute(product, "Route.product"));
  assert.ok(matchesRoute(product, "/product/$productId"));
  const order = routeForTarget("Route.order:EX-1001");
  assert.equal(order.path, "/orders/EX-1001");
  assert.ok(matchesRoute(order, "Route.tracking"));
  assert.equal(matchesRoute(order, "Route.orders"), false);
  assert.equal(routeForTarget("Route.location").path, "/select-location");
  assert.equal(
    run("currentRoute()", previewRoute({ id: "custom", path: "/special" })),
    "/special",
  );
  assert.equal(matchesRoute(cart, null), false);
  assert.equal(matchesRoute(cart, "Route.constructor"), false);
  assert.equal(run("currentRoute()", undefined), "/");
  for (const expression of [
    'currentRoute("extra")',
    "isCurrentRoute()",
    "isCurrentRoute(Route.cart, Route.menu)",
  ]) {
    assert.ok(
      analyzeSource(sample("Text(child: " + expression + ")")).diagnostics.some(
        (d) => d.message.includes("positional arguments"),
      ),
    );
  }
  assert.ok(
    analyzeSource(sample('Text(child: currentRoute(target: "/cart"))'))
      .diagnostics.length,
  );
  const actionSource = sample(
    'Button(label: "Next", onTap: isCurrentRoute(Route.menu) ? Navigate(to: Route.cart) : Navigate(to: Route.menu))',
  );
  assert.deepEqual(Array.from(analyzeSource(actionSource).diagnostics), []);
});

test("page additions and route edits preserve source, entry pages, dirty state and revision fields", () => {
  const { newPageSource, upsertProjectPage } = load("pages");
  const { appFiles, validAppFiles } = load("appFiles");
  const initial = {
    ...project(),
    pages: [{ id: "main", name: "Main", path: "/", source: "main source" }],
    entryPageId: "main",
    shellSource: "",
  };
  const page = {
    id: "offers",
    name: "Offers",
    path: "/offers",
    source: newPageSource("offers", "Offers", false),
  };
  assert.deepEqual(Array.from(analyzeSource(page.source).diagnostics), []);
  assert.deepEqual(
    Array.from(
      analyzeSource(
        newPageSource("other", 'Deals "today"', true),
        load("projectComponents").componentReferences({
          SharedHeader: load("projectComponents").sharedHeaderSource(),
        }),
      ).diagnostics,
    ),
    [],
  );
  let state = workspaceReducer(initialWorkspace(initial), {
    type: "upsert-page",
    page,
    editing: false,
    start: false,
  });
  assert.equal(state.draft.pages.length, 2);
  assert.equal(state.activePageId, "offers");
  assert.equal(state.draft.source, "main source");
  assert.equal(state.dirty, true);
  // A page's route is its source's (pageSource.ts): changed there, the
  // page's path follows.
  state = workspaceReducer(state, {
    type: "source",
    source: page.source.replace("Offers", "Fresh offers").replace('"/offers"', '"/deals"'),
  });
  assert.equal(state.draft.pages[1].path, "/deals");
  // Kept as edited, in the block form Studio keeps every source in.
  const edited = load("blockSource").toBlockSource(state.draft.pages[1].source);
  state = workspaceReducer(state, {
    type: "upsert-page",
    page: { ...page, name: "Deals", path: "/deals", source: "ignored" },
    editing: true,
    start: true,
  });
  assert.equal(state.draft.entryPageId, "offers");
  assert.equal(state.draft.source, edited);
  assert.equal(state.draft.pages[1].source, edited);
  assert.equal(state.draft.pages[1].name, "Deals");
  assert.equal(state.draft.pages[1].path, "/deals");
  assert.equal(appFiles(state.draft).pages[1].path, "/deals");
  assert.ok(validAppFiles(state.draft));
  assert.equal(initial.pages.length, 1);
  const converted = upsertProjectPage(project(), page, false, false);
  assert.equal(converted.pages[0].source, "first");
  assert.equal(converted.entryPageId, "main");
  for (const invalid of [
    { ...page, path: "/" },
    { ...page, id: "main" },
    { ...page, id: "shared-shell" },
    { ...page, path: "/bad?query=1" },
    { ...page, path: "/bad//route" },
    { ...page, path: "/bad/$id/$id" },
    { ...page, path: "/bad/.." },
  ])
    assert.throws(() => upsertProjectPage(initial, invalid, false, false));
  const dynamic = upsertProjectPage(
    initial,
    { ...page, path: "/offers/$id" },
    false,
    false,
  );
  assert.throws(
    () =>
      upsertProjectPage(
        dynamic,
        { ...page, id: "other", path: "/offers/$slug" },
        false,
        false,
      ),
    /equivalent/,
  );
  const full = {
    ...initial,
    pages: Array.from({ length: 20 }, (_, index) => ({
      id: "page-" + index,
      name: "Page",
      path: "/page-" + index,
      source: "",
    })),
    entryPageId: "page-0",
  };
  assert.throws(() => upsertProjectPage(full, page, false, false), /20 pages/);
  assert.throws(
    () =>
      upsertProjectPage(
        {
          ...initial,
          shellSource: "a".repeat(65536),
          componentSources: Object.fromEntries(
            Array.from({ length: 7 }, (_, i) => [
              "Comp" + i,
              "a".repeat(65536),
            ]),
          ),
        },
        page,
        false,
        false,
      ),
    /source limits/,
  );
});

test("preview navigation resolves custom paths and dynamic parameters with static precedence", () => {
  const { resolvePreviewTarget, previewRoute, matchesRoute } =
    load("previewRoute");
  const pages = [
    { id: "offers", path: "/offers/$offerId" },
    { id: "special", path: "/offers/special" },
    { id: "menu", path: "/custom-menu" },
    { id: "tracking", path: "/track/$orderId" },
  ];
  const dynamic = resolvePreviewTarget("/offers/summer%20sale", pages);
  assert.equal(dynamic.pageId, "offers");
  assert.equal(dynamic.params.offerId, "summer sale");
  assert.equal(
    previewRoute(pages[0], dynamic.params).path,
    "/offers/summer%20sale",
  );
  assert.equal(
    resolvePreviewTarget("/offers/special", pages).pageId,
    "special",
  );
  assert.equal(resolvePreviewTarget("Route.home", pages).pageId, "menu");
  const order = resolvePreviewTarget("Route.order:A/B", pages);
  assert.equal(order.params.orderId, "A/B");
  assert.ok(
    matchesRoute(previewRoute(pages[3], order.params), "Route.order:A/B"),
  );
  for (const path of [
    "/missing",
    "https://example.com/offers/a",
    "/offers/",
    "/offers/%ZZ",
    "/offers/a?key=1",
    "Route.constructor",
  ])
    assert.equal(resolvePreviewTarget(path, pages), null);
});

test("every client import's fields validate, and nested collections infer their own types", () => {
  const { bindingFields, bindingCompletions, referenceType } = load("dataBindings");
  const { CLIENT_RESOURCES } = load("pageData");
  const imports = "menu<Menu>(src: Tenant.menu(store: site.store)),\n  orders<Order[]>(src: Tenant.history()),";
  const typed = (build, own = imports) => `Page(name: "Types")\n\nusingClient(\n  ${own}\n)\n\nBuild(\n  ${build}\n)\n`;
  for (const [resource, { type }] of Object.entries(CLIENT_RESOURCES))
    for (const field of Object.keys(bindingFields(type)))
      assert.deepEqual(
        Array.from(analyzeSource(typed(`Text(child: it.${field})`, `it<${type}>(src: Client.${resource}()),`)).diagnostics),
        [],
        `Client.${resource}().${field}`,
      );
  const nested = typed(
    'ForEach(items: menu.categories, as: "c", child: ForEach(items: c.products, as: "p", child: ForEach(items: p.addon_groups, as: "g", child: ForEach(items: g.options, as: "a", child: Text(child: a.child_group.min_select ?? 0)))))',
  );
  assert.deepEqual(Array.from(analyzeSource(nested).diagnostics), []);
  const orders = typed(
    'ForEach(items: orders, as: "o", child: ForEach(items: o.items, as: "i", child: ForEach(items: i.addons, as: "a", child: Text(child: a.addon_name))))',
  );
  assert.deepEqual(Array.from(analyzeSource(orders).diagnostics), []);
  assert.ok(
    analyzeSource(typed('ForEach(items: menu.categories, as: "c", child: Text(child: c.display_price_cents))')).diagnostics.some((issue) =>
      issue.message.includes("Unknown field"),
    ),
  );
  assert.ok(analyzeSource(typed("Text(child: menu.store.unknown_field)")).diagnostics.some((issue) => issue.message.includes("Unknown field")));
  assert.equal(referenceType("menu.store.delivery_per_km_cents", { menu: "Menu" }), "Cents");
  // Completions read the page's imports, even while it's being typed.
  const header = `Page(name: "Types")\n\nusingClient(\n  ${imports}\n)\n\nBuild(\n  `;
  for (const [prefix, expected] of [
    [
      'ForEach(items: menu.categories, as: "c", child: Text(child: c.',
      "c.sort_order",
    ],
    [
      'ForEach(items: menu.categories, as: "c", child: ForEach(items: c.products, as: "p", child: ForEach(items: p.addon_groups, as: "g", child: Text(child: g.',
      "g.min_select",
    ],
    [
      'ForEach(items: take(orders, 3), as: "o", child: Text(child: o.',
      "o.total_cents",
    ],
    ["Text(child: menu.store.", "menu.store.delivery_mode"],
  ]) {
    const word = prefix.match(/[A-Za-z_][A-Za-z0-9_.]*$/)[0];
    assert.ok(
      bindingCompletions(header + prefix, header.length + prefix.length, word).some(
        (option) => option.label === expected,
      ),
      expected,
    );
  }
  const scalar =
    'ForEach(items: store.cuisines, as: "name", child: Text(child: name))';
  assert.deepEqual(Array.from(analyzeSource(sample(scalar)).diagnostics), []);
});

test("response previews preserve full catalogue shapes and project local flow into SDK envelopes", () => {
  const { createResponseBindings } = load("previewBindings");
  const { responseFixture, pickResponse, responseBindings } =
    load("dataBindings");
  const store = {
    ...responseFixture("Store"),
    id: "shop",
    name: "SDK kitchen",
    currency: "USD",
    delivery_mode: "preset",
    theme_primary_color: "#123456",
    latitude: 12.3,
    email: "shop@example.test",
  };
  const product = {
    ...responseFixture("MenuProduct"),
    id: "item",
    name: "SDK item",
    image_url: "https://images.example.test/item.png",
    display_price_cents: 1200,
    price_cents: 900,
    category_id: "cat",
  };
  const menu = {
    store,
    categories: [
      {
        ...responseFixture("MenuCategory"),
        id: "cat",
        description: "SDK category description",
        products: [product],
      },
    ],
    uncategorised: [],
  };
  const mapped = load("liveData").publicMenu(menu);
  assert.equal(mapped.store.theme_primary_color, "#123456");
  assert.equal(mapped.store.email, "shop@example.test");
  assert.equal(mapped.products[0].response.price_cents, 900);
  assert.equal("price_cents" in mapped.products[0], false);
  const data = createResponseBindings({
    live: true,
    ...mapped,
    deliveryOptions: {
      mode: "preset",
      presets: [
        {
          id: "near",
          store_id: "shop",
          place_name: "Near store",
          fee_cents: 350,
        },
      ],
    },
    cuisines: { data: [{ name: "Food", store_count: 8 }], next_cursor: "next" },
  });
  assert.equal(data.store.latitude, 12.3);
  assert.equal(data.categories[0].description, "SDK category description");
  assert.equal(
    data.product.addon_groups[0].min_select,
    product.addon_groups[0].min_select,
  );
  assert.equal(data.products[0].price_cents, 900);
  assert.equal(data.cuisinesPage.next_cursor, "next");
  assert.equal(data.deliveryPreset.place_name, "Near store");
  assert.equal(data.session.token, null);
  const fixture = createResponseBindings({
    live: false,
    store,
    products: mapped.products,
  });
  for (const binding of Object.keys(responseBindings))
    assert.ok(Object.hasOwn(fixture, binding), binding);
  const local = createResponseBindings({
    live: false,
    store,
    products: mapped.products,
    orders: [
      {
        id: "EX-1",
        status: "preparing",
        fulfilment: "pickup",
        fee: 300,
        total: 3300,
        lines: [
          {
            id: "line",
            product: mapped.products[0],
            quantity: 2,
            unit: 1500,
            choices: ["Extra"],
          },
        ],
      },
    ],
    orderId: "EX-1",
    addresses: [
      { id: "home", label: "Home", line: "1 Main Road", default: true },
    ],
    customer: "Pat",
  });
  assert.equal(local.order.total_cents, 3300);
  assert.equal(local.order.items[0].line_total_cents, 3000);
  assert.equal(local.order.items[0].unit_price_cents, 1200);
  assert.equal(local.address.line1, "1 Main Road");
  assert.equal(local.me.display_name, "Pat");
  assert.equal(local.statusEvent.status, "preparing");
  assert.equal(local.ordersPage.data[0].id, "EX-1");
  const empty = createResponseBindings({
    live: true,
    products: [],
    orders: [],
    addresses: [],
  });
  assert.equal(empty.product, null);
  assert.equal(empty.order, null);
  assert.equal(empty.deliveryOptions, null);
  assert.equal(empty.categories.length, 0);
  assert.equal(
    pickResponse("SessionIssued", {
      token: "secret",
      expires_at: "later",
      user: { id: "user" },
    }).token,
    undefined,
  );
  assert.equal(
    pickResponse("Store", {
      id: "shop",
      logo_url: "javascript:alert(1)",
      secret: "hidden",
    }).logo_url,
    null,
  );
  assert.equal(pickResponse("Store", { secret: "hidden" }).secret, undefined);
  assert.equal(
    pickResponse(
      "MenuProduct[]",
      Array.from({ length: 300 }, () => product),
    ).length,
    200,
  );
  const expression = analyzeSource(sample('Text(child: error.fields["email"])'))
    .variants[0].args.build.args.child;
  assert.equal(
    evaluate(
      expression,
      { error: { fields: { email: "Required" } } },
      { width: 375, steps: 0 },
    ),
    "Required",
  );
  const blocked = analyzeSource(
    sample('Text(child: error.fields["__proto__"])'),
  ).variants[0].args.build.args.child;
  assert.equal(
    evaluate(blocked, { error: { fields: {} } }, { width: 375, steps: 0 }),
    null,
  );
});

test("live response errors bind their SDK fields and successful live previews have no error", () => {
  const { sdkErrorResponse } = load("liveData");
  const { createResponseBindings } = load("previewBindings");
  const error = sdkErrorResponse({
    status: 422,
    error: "validation_failed",
    message: "Invalid store",
    fields: { store_id: "Unknown", secret: 5 },
  });
  assert.equal(error.status, 422);
  assert.equal(error.fields.store_id, "Unknown");
  assert.equal(error.fields.secret, undefined);
  const failed = createResponseBindings({
    live: true,
    products: [],
    apiError: error,
  });
  assert.equal(failed.error.error, "validation_failed");
  assert.equal(failed.apiError.status, 422);
  const success = createResponseBindings({ live: true, products: [] });
  assert.equal(success.error, null);
  assert.equal(success.apiError, null);
});

test("inputs, forms and typed local state validate meaningful constraints", () => {
  const example = readFileSync(
    "docs/studio-editor/INPUTS_AND_FORMS_EXAMPLE.duet",
    "utf8",
  );
  const result = analyzeSource(example);
  assert.deepEqual(Array.from(result.diagnostics), []);
  assert.equal(result.states.size, 4);
  assert.equal(
    evaluate(result.states.get("quantity"), {}, { width: 375, steps: 0 }),
    1,
  );
  assert.equal(formatSource(formatSource(example)), formatSource(example));
  const { bindingCompletions } = load("dataBindings");
  const incomplete = example.replace(
    'SearchField(state: "query", label: "Search menu", placeholder: "Find products")',
    "Text(child: state.",
  );
  const position = incomplete.indexOf("state.") + 6;
  assert.ok(
    bindingCompletions(incomplete, position, "state.").some(
      (option) => option.label === "state.query",
    ),
  );
  for (const [build, message] of [
    [
      'Form(id: "f", onSubmit: ShowMessage(message: "Done"), child: TextField(label: "Email"))',
      "valid name",
    ],
    ['SearchField(state: "missing", label: "Search")', "Unknown state"],
    [
      'Form(id: "contact", onSubmit: ShowMessage(message: "Done"), child: Column(children: [TextField(name: "same", label: "A"), TextField(name: "same", label: "B")]))',
      "Duplicate form field",
    ],
    [
      'Form(id: "outer", onSubmit: ShowMessage(message: "Done"), child: Form(id: "inner", onSubmit: ShowMessage(message: "Done"), child: Empty()))',
      "Forms cannot be nested",
    ],
    ['SubmitButton(label: "Go")', "must be inside Form"],
    ['SelectOption(label: "One", value: "one")', "inside SelectField"],
    [
      'Form(id: "f", onSubmit: ShowMessage(message: "Done"), child: TextField(name: "__proto__", label: "Bad"))',
      "valid name",
    ],
    [
      'Form(id: "f", onSubmit: ShowMessage(message: "Done"), child: TextField(name: "q", label: "Q", min: 10, max: 1))',
      "must not exceed",
    ],
  ])
    assert.ok(
      analyzeSource(sample(build)).diagnostics.some((issue) =>
        issue.message.includes(message),
      ),
      message,
    );
  assert.ok(
    analyzeSource(
      sample('SearchField(state: "query", label: "Search")').replace(
        "variants: [",
        'states: [NumberState(name: "query", default: 1)], variants: [',
      ),
    ).diagnostics.some((issue) => issue.message.includes("does not match")),
  );
  const nestedOptions = sample(
    'Form(id: "f", onSubmit: ShowMessage(message: "Done"), child: SelectField(name: "choice", label: "Choice", options: [ForEach(items: store.cuisines, as: "c", child: SelectOption(value: c, label: c))]))',
  );
  assert.deepEqual(Array.from(analyzeSource(nestedOptions).diagnostics), []);
  for (const build of [
    'SearchField(label: "Search", onChanged: ShowMessage(message: input.value))',
    'TextField(label: "Email")',
    'TextField(name: "email", label: "Email")',
    'Checkbox(label: "Enable")',
    'SelectField(label: "Choice", options: [SelectOption(value: "a", label: "A")])',
  ])
    assert.deepEqual(
      Array.from(analyzeSource(sample(build)).diagnostics),
      [],
      build,
    );
});

test("form validation and local search handle empty values, types, limits and protected paths", () => {
  const { validateField, searchRecords, filterRecords } = load("formRuntime");
  assert.ok(validateField("", { label: "Name", required: true }));
  assert.ok(validateField(false, { label: "Terms", required: true }));
  assert.equal(validateField(false, { label: "Optional" }), undefined);
  assert.equal(
    validateField("", { label: "Disabled", required: true, disabled: true }),
    undefined,
  );
  assert.ok(validateField("invalid", { label: "Email", type: "email" }));
  assert.equal(
    validateField("pat@example.test", { label: "Email", type: "email" }),
    undefined,
  );
  assert.ok(
    validateField("javascript:alert(1)", { label: "Website", type: "url" }),
  );
  assert.ok(validateField(0, { label: "Quantity", type: "number", min: 1 }));
  assert.ok(validateField(10, { label: "Quantity", type: "number", max: 5 }));
  assert.ok(validateField("x", { label: "Name", minLength: 2 }));
  assert.ok(validateField("long", { label: "Name", maxLength: 3 }));
  const items = [
    {
      id: "one",
      name: "Caf\u00e9 burger",
      description: "Fresh",
      tags: ["vegan"],
      is_available: true,
    },
    { id: "two", name: "Tea", tags: [], is_available: false },
  ];
  assert.equal(
    searchRecords(items, "CAFE fresh", ["name", "description"])[0].id,
    "one",
  );
  assert.equal(searchRecords(items, "vegan", ["tags"]).length, 1);
  assert.equal(searchRecords(items, "", ["name"]).length, 2);
  assert.equal(searchRecords(items, "missing", ["name"]).length, 0);
  assert.equal(
    searchRecords(items, "Object", ["__proto__.constructor"]).length,
    0,
  );
  assert.equal(filterRecords(items, "is_available", true)[0].id, "one");
  assert.equal(
    searchRecords(
      Array.from({ length: 250 }, () => items[0]),
      "",
      ["name"],
    ).length,
    200,
  );
  const source = sample(
    'ForEach(items: search(options.products, "burger", ["name"]), as: "p", child: Text(child: p.store_id))',
  );
  assert.deepEqual(Array.from(analyzeSource(source).diagnostics), []);
});

test("making a component unique detaches one call and preserves other pages and definitions", () => {
  const { makeUniqueComponent, uniqueComponentAt } = load("uniqueComponent");
  const { getExample } = load("exampleSources");
  const { appFiles, COMPONENT_PREFIX } = load("appFiles");
  const { componentReferences, sharedHeaderSource } = load("projectComponents");
  const { analyzeSource, analyzeComponents } = load("languageService");
  const example = getExample("storefront-app");
  const original = {
    ...project(),
    ...appFiles(example),
    source: example.source,
  };
  const menu = original.pages.find((page) => page.id === "menu");
  const result = makeUniqueComponent(
    original,
    "menu",
    menu.source.indexOf("SharedHeader("),
  );
  assert.equal(result.name, "SharedHeaderUnique");
  assert.ok(
    result.project.pages
      .find((page) => page.id === "menu")
      .source.includes("SharedHeaderUnique("),
  );
  assert.equal(
    result.project.source,
    result.project.pages.find((page) => page.id === original.entryPageId)
      .source,
  );
  assert.equal(original.componentSources.SharedHeaderUnique, undefined);
  for (const page of original.pages.filter((page) => page.id !== "menu"))
    assert.equal(
      result.project.pages.find((next) => next.id === page.id).source,
      page.source,
    );
  assert.equal(
    analyzeSource(
      result.project.pages.find((page) => page.id === "menu").source,
      componentReferences(result.project.componentSources),
    ).diagnostics.length,
    0,
  );
  assert.equal(
    analyzeComponents(result.project.componentSources).SharedHeaderUnique
      .diagnostics.length,
    0,
  );
  const declaration =
    'Component /* keep ( comment */ (variants: [Variant(id: "default", build: Text(child: "Original"))])';
  const source =
    'Component(variants: [Variant(id: "default", build: Column(children: [PromoBanner(/* keep arguments */ title: "First"), PromoBanner(title: "Second")]))])';
  const standalone = {
    ...project(),
    source,
    componentSources: {
      PromoBanner: declaration,
      PromoBannerUnique: declaration,
    },
  };
  const unique = makeUniqueComponent(
    standalone,
    undefined,
    source.indexOf("PromoBanner("),
  );
  assert.equal(unique.name, "PromoBannerUnique2");
  assert.equal(unique.project.componentSources.PromoBanner, declaration);
  assert.equal(
    unique.project.source,
    source.replace(
      "PromoBanner(/* keep arguments */",
      "PromoBannerUnique2(/* keep arguments */",
    ),
  );
  assert.ok(
    unique.project.componentSources.PromoBannerUnique2.includes(
      'name: "PromoBannerUnique2"',
    ),
  );
  assert.equal(
    load("parser").parseSource(
      unique.project.componentSources.PromoBannerUnique2,
    ).diagnostics.length,
    0,
  );
  assert.equal(standalone.source, source);
  assert.equal(
    uniqueComponentAt(
      source,
      source.indexOf("Column("),
      standalone.componentSources,
    ),
    undefined,
  );
  assert.equal(uniqueComponentAt("Component(", 0), undefined);
  assert.throws(
    () => makeUniqueComponent(standalone, undefined, 0),
    /Select an editable/,
  );
  const native = {
    ...project(),
    componentSources: { SharedHeader: sharedHeaderSource() },
  };
  const clone = makeUniqueComponent(
    native,
    COMPONENT_PREFIX + "SharedHeader",
    native.componentSources.SharedHeader.indexOf("Component("),
  );
  assert.equal(
    clone.project.componentSources.SharedHeader,
    native.componentSources.SharedHeader,
  );
  assert.equal(
    analyzeComponents(clone.project.componentSources).SharedHeaderUnique.diagnostics
      .length,
    0,
  );
  const state = workspaceReducer(initialWorkspace(original), {
    type: "unique-component",
    draft: result.project,
    name: result.name,
  });
  assert.equal(state.dirty, true);
  assert.equal(state.activePageId, COMPONENT_PREFIX + result.name);
  assert.equal(state.explorer, "components");
  const full = {
    ...standalone,
    componentSources: Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => ["C" + i, declaration]),
    ),
  };
  assert.throws(
    () => makeUniqueComponent(full, undefined, 0),
    /Select an editable/,
  );
  assert.throws(
    () =>
      makeUniqueComponent(
        {
          ...standalone,
          componentSources: {
            ...full.componentSources,
            PromoBanner: declaration,
          },
        },
        undefined,
        source.indexOf("PromoBanner("),
      ),
    /20 components/,
  );
  assert.throws(
    () =>
      makeUniqueComponent(
        { ...standalone, componentSources: { PromoBanner: "Component(" } },
        undefined,
        source.indexOf("PromoBanner("),
      ),
    /Fix the component/,
  );
});

test("project config validates overrides and survives immutable file/revision operations", async () => {
  const { defaultStudioConfig, validStudioConfig, configVariables } =
    load("projectConfig");
  const { appFiles, validAppFiles } = load("appFiles");
  const config = {
    ...defaultStudioConfig(),
    colors: { primary: "#112233", success: "#abcdef", surfaceAlt: "#aabbcc" },
    spacing: { md: 30 },
    radii: { lg: 25 },
    fontSizes: { md: 24 },
    iconSizes: { md: 32 },
    iconLibrary: "feather",
  };
  assert.equal(validStudioConfig(undefined), true);
  assert.equal(validStudioConfig(config), true);
  // Projects can add their own camelCase tokens beside the built-ins.
  assert.equal(
    validStudioConfig({
      ...config,
      colors: { ...config.colors, brand: "#ff4400" },
      spacing: { md: 30, cardGap: 18 },
    }),
    true,
  );
  for (const invalid of [
    null,
    [],
    {},
    { ...config, iconLibrary: "unknown" },
    { ...config, iconLibrary: ["material"] },
    { ...config, colors: { primary: "url(https://bad.test)" } },
    { ...config, colors: { "Invented-Name": "#ffffff" } },
    { ...config, colors: { brand: "blue" } },
    { ...config, colors: { constructor: "#ffffff" } },
    {
      ...config,
      spacing: Object.fromEntries(
        Array.from({ length: 25 }, (_, index) => ["gap" + index, 4]),
      ),
    },
    { ...config, spacing: { md: -1 } },
    { ...config, fontSizes: { md: Infinity } },
    { ...config, iconSizes: { md: 200 } },
    { ...config, radii: { "2x": 2 } },
    { ...config, radii: { corner: -4 } },
    { ...config, unexpected: true },
    { ...config, spacing: [] },
  ])
    assert.equal(validStudioConfig(invalid), false);
  const draft = { ...project("config-tests"), config };
  const files = appFiles(draft);
  assert.deepEqual(JSON.parse(JSON.stringify(files.config)), config);
  files.config.colors.primary = "#ffffff";
  assert.equal(draft.config.colors.primary, "#112233");
  assert.equal(appFiles(project()).config, undefined);
  assert.equal(validAppFiles(draft), true);
  assert.equal(
    validAppFiles({ ...draft, config: { ...config, iconLibrary: "bad" } }),
    false,
  );
  const state = workspaceReducer(initialWorkspace(project()), {
    type: "config",
    config,
  });
  assert.equal(state.dirty, true);
  assert.equal(state.draft.config.fontSizes.md, 24);
  assert.equal(
    workspaceReducer(state, {
      type: "config",
      config: { ...config, fontSizes: { md: -5 } },
    }),
    state,
  );
  const styles = configVariables(config);
  assert.equal(styles["--color-accent"], "#112233");
  assert.equal(styles["--studio-color-success"], "#abcdef");
  assert.equal(styles["--fixture-bg"], undefined);
  assert.equal(styles["--studio-color-surfaceAlt"], "#aabbcc");
  assert.equal(styles["--studio-space-md"], "30px");
  const { LocalStudioRepository } = modules({ indexedDB: undefined })(
    "localRepository",
  );
  const repository = new LocalStudioRepository("config-tests");
  await repository.load();
  await repository.save({ schemaVersion: 1, projects: [draft], library: [] });
  assert.equal(
    (await repository.load()).projects[0].config.iconLibrary,
    "feather",
  );
  await assert.rejects(
    repository.save({
      schemaVersion: 1,
      projects: [
        { ...draft, config: { ...config, colors: { primary: "red" } } },
      ],
      library: [],
    }),
  );
});

test("icon libraries share valid token names and explicit libraries override the default", () => {
  const { iconNames, iconLibraries, iconReference } = load("projectConfig");
  const { tokenFamilies } = load("registry");
  const { analyzeSource } = load("languageService");
  const source = (token) =>
    `Component(dsl: 1, id: "test/icons", name: "Icons", kind: Kind.section, description: "Icons", variants: [Variant(id: "default", label: "Default", build: Icon(name: ${token}, size: Size.md))])`;
  for (const details of Object.values(iconLibraries))
    for (const name of iconNames) {
      assert.ok(tokenFamilies[details.namespace].includes(name));
      assert.equal(
        analyzeSource(source(details.namespace + "." + name)).diagnostics
          .length,
        0,
      );
    }
  assert.equal(iconReference("Icons.cart", "feather").library, "feather");
  assert.equal(
    iconReference("MaterialIcons.cart", "feather").library,
    "material",
  );
  assert.equal(
    iconReference("BootstrapIcons.cart", "material").library,
    "bootstrap",
  );
  assert.equal(
    // Any name shaped like one of the library's is an icon (iconNames.ts); one that can't be is an error.
    analyzeSource(source("FeatherIcons.not_an_icon")).diagnostics.length,
    1,
  );
});

test("source folding matches nested calls/lists and ignores string/comment delimiters in incomplete files", () => {
  const { sourceFoldRanges } = load("folding");
  const source =
    'Component(\n  children: [\n    Text(child: "Ignore [ ) //"),\n    Box(\n      child: Text(child: "Nested"),\n    ),\n  ],\n)';
  const ranges = sourceFoldRanges(source);
  assert.equal(ranges.size, 3);
  assert.equal(
    source.slice(ranges.get(0).from, ranges.get(0).to),
    source.slice(source.indexOf("(") + 1, source.lastIndexOf(")")),
  );
  const box = source.indexOf("    Box(");
  assert.equal(
    source.slice(ranges.get(box).from, ranges.get(box).to).trim(),
    'child: Text(child: "Nested"),',
  );
  assert.equal(sourceFoldRanges('Text(child: "( [ ")').size, 0);
  const comments =
    '/* comment (\n ] comment */\nComponent(\n  // ignore ) [\n  child: Box(\n    child: Text(child: "\\\" ]"),\n  ),\n)';
  assert.equal(sourceFoldRanges(comments).size, 3);
  const partial =
    'Component(\n  child: Box(\n    child: Text(child: "Done"),\n  ),\n  title: "unfinished';
  assert.equal(sourceFoldRanges(partial).size, 1);
  const interpolation =
    'Component(\n  child: Text(child: "Value: ${formatMoney(product.price ?? \"[ )\")} end"),\n)';
  assert.equal(sourceFoldRanges(interpolation).size, 1);
  assert.equal(
    sourceFoldRanges("Component(\n  child: [\n    Box(),\n  )\n]").size,
    0,
  );
});

test("component template starters import valid layouts, options and states", () => {
  const { componentStarters, instantiateComponentTemplate } = load("componentTemplates");
  const { analyzeComponents } = load("languageService");
  for (const template of componentStarters) {
    const sources = instantiateComponentTemplate(
      template,
      "TemplateCopy",
      "My template",
    );
    const checks = analyzeComponents(sources);
    assert.equal(
      checks.TemplateCopy.diagnostics.length,
      0,
      template.id +
        ": " +
        checks.TemplateCopy.diagnostics.map((item) => item.message).join(", "),
    );
    assert.ok(sources.TemplateCopy.includes('name: "TemplateCopy"'));
    assert.ok(sources.TemplateCopy.includes('id: "custom/templatecopy"'));
  }
  const source = instantiateComponentTemplate(
    componentStarters.find((item) => item.id === "search-menu"),
    "MenuSearch",
    "Search",
  ).MenuSearch;
  assert.ok(source.includes('StringState(name: "query"'));
  assert.ok(source.includes('SearchField(state: "query"'));
  assert.ok(source.includes("search(options.products, state.query"));
  const product = instantiateComponentTemplate(
    componentStarters.find((item) => item.id === "example:product-card"),
    "CardCopy",
    "Card",
  ).CardCopy;
  assert.ok(product.includes('EnumOption(name: "radius"'));
  assert.ok(product.includes("Part("));
});

test("template library imports dependency closures without overwriting existing components", () => {
  const {
    componentStarters,
    instantiateComponentTemplate,
    libraryComponentTemplates,
    suggestedTemplateName,
  } = load("componentTemplates");
  const { newComponentSource } = load("projectComponents");
  const { analyzeComponents } = load("languageService");
  const badge = newComponentSource("PromoBadge", "Original badge");
  const banner = newComponentSource("PromoBanner", "Banner").replace(
    "children: [",
    'children: [PromoBadge(title: "Hello"),',
  );
  const template = {
    ...componentStarters[0],
    blank: false,
    primaryName: "PromoBanner",
    source: banner,
    components: {
      PromoBanner: banner,
      PromoBadge: badge,
      Unrelated: newComponentSource("Unrelated", ""),
    },
  };
  const existing = {
    PromoBadge: newComponentSource("PromoBadge", "Existing badge"),
  };
  const imported = instantiateComponentTemplate(
    template,
    "ImportedBanner",
    "Imported",
    existing,
  );
  assert.deepEqual(Object.keys(imported).sort(), [
    "ImportedBanner",
    "PromoBadge2",
  ]);
  assert.ok(imported.ImportedBanner.includes('PromoBadge2(title: "Hello")'));
  assert.ok(imported.PromoBadge2.includes('name: "PromoBadge2"'));
  assert.ok(existing.PromoBadge.includes("Existing badge"));
  assert.equal(
    analyzeComponents({ ...existing, ...imported }).ImportedBanner.diagnostics
      .length,
    0,
  );
  const reused = instantiateComponentTemplate(
    template,
    "ReusedBanner",
    "Reuse",
    { PromoBadge: badge },
  );
  assert.deepEqual(Object.keys(reused), ["ReusedBanner"]);
  assert.ok(reused.ReusedBanner.includes('PromoBadge(title: "Hello")'));
  const cyclic = {
    ...template,
    source: banner,
    components: {
      PromoBadge: badge.replace("children: [", "children: [PromoBanner(),"),
      PromoBanner: banner,
    },
  };
  assert.throws(
    () => instantiateComponentTemplate(cyclic, "CycleCopy", ""),
    /cyclic/,
  );
  const full = Object.fromEntries(
    Array.from({ length: 19 }, (_, i) => ["Existing" + i, badge]),
  );
  assert.throws(
    () => instantiateComponentTemplate(template, "FullCopy", "", full),
    /20 components/,
  );
  assert.throws(
    () => instantiateComponentTemplate(template, "Text", ""),
    /built-in/,
  );
  const draft = { ...project(), componentSources: { CurrentBadge: badge } };
  const other = {
    ...project(),
    id: "other",
    name: "Other project",
    source: banner,
    componentSources: template.components,
  };
  const library = libraryComponentTemplates(
    [draft, other],
    ["product-card", "storefront-app", "bad-id"],
    draft,
  );
  assert.ok(library.some((item) => item.id === "saved:product-card"));
  assert.equal(
    library.some((item) => item.id === "saved:storefront-app"),
    false,
  );
  assert.ok(
    library.some(
      (item) =>
        item.primaryName === "CurrentBadge" && item.author === "This project",
    ),
  );
  assert.ok(
    library.some(
      (item) =>
        item.primaryName === "PromoBanner" &&
        item.components.PromoBadge === badge,
    ),
  );
  assert.equal(
    suggestedTemplateName("Contact form", { ContactForm: badge }),
    "ContactForm2",
  );
  const state = workspaceReducer(initialWorkspace(draft), {
    type: "import-components",
    name: "ImportedBanner",
    sources: imported,
  });
  assert.equal(state.dirty, true);
  assert.equal(state.activePageId, "component:ImportedBanner");
  assert.equal(state.draft.componentSources.CurrentBadge, badge);
  assert.equal(draft.componentSources.ImportedBanner, undefined);
});

test("input appearance parameters keep validation", () => {
  const { constructors } = load("registry");
  for (const name of ["TextField", "SearchField", "Checkbox", "SelectField"]) {
    const definition = constructors.find((item) => item.name === name);
    for (const property of [
      "background",
      "border",
      "radius",
      "padding",
      "color",
      "fontSize",
      "focusColor",
      "placeholderColor",
    ])
      assert.ok(definition.parameters[property], name + "." + property);
  }
});

test("Make unique does not copy the current component when an unrelated child is selected", () => {
  const { makeUniqueComponent, componentDeclarationSelected } =
    load("uniqueComponent");
  const source =
    'Component(name: "Panel", variants: [Variant(build: Column(children: [Text(child: "Details")]))])';
  const draft = { ...project(), componentSources: { Panel: source } };
  assert.equal(
    componentDeclarationSelected(source, source.indexOf("Text(")),
    false,
  );
  assert.throws(
    () =>
      makeUniqueComponent(draft, "component:Panel", source.indexOf("Text(")),
    /Select an editable component/,
  );
  const result = makeUniqueComponent(
    draft,
    "component:Panel",
    source.indexOf("Component("),
  );
  assert.equal(result.name, "PanelUnique");
  assert.equal(draft.componentSources.Panel, source);
});


test("product configuration validates nested and unknown choices and computes option totals", () => {
  const { productSelection, fixtureProductGroups } = load("productOptions");
  assert.equal(productSelection(fixtureProductGroups, {}).valid, false);
  assert.equal(
    productSelection(fixtureProductGroups, { portion: ["large"] }).valid,
    false,
  );
  const selected = productSelection(fixtureProductGroups, {
    portion: ["large"],
    side: ["fries"],
    extras: ["cheese"],
  });
  assert.equal(selected.valid, true);
  assert.equal(selected.price, 2800);
  assert.deepEqual(Array.from(selected.labels), ["Large", "Fries", "Cheese"]);
  assert.equal(
    productSelection(fixtureProductGroups, { portion: ["unknown"] }).valid,
    false,
  );
  assert.equal(
    productSelection(fixtureProductGroups, {
      portion: ["regular"],
      side: ["fries"],
    }).price,
    0,
  );
});

test("source tree preserves nested layout and precise option/state/component ranges", () => {
  const { sourceTree, sourceTreeAt, treePath } = load("sourceTree");
  const source =
    'Component(name: "Tree", options: [StringOption(name: "title", default: "Hello")], states: [StringState(name: "query", default: "")], variants: [Variant(id: "default", build: Column(children: [Text(child: options.title), SearchField(state: "query"), Card(), Card()]))])';
  const nodes = sourceTree(source, "menu", ["Card"]);
  assert.deepEqual(
    Array.from(nodes, (node) => node.label),
    ["Outline", "Options", "States", "Components"],
  );
  const option = sourceTreeAt(nodes, source.indexOf("StringOption") + 5);
  assert.equal(option.label, "title");
  assert.equal(option.kind, "option");
  const state = sourceTreeAt(nodes, source.indexOf("StringState") + 4);
  assert.equal(state.label, "query");
  assert.equal(state.kind, "state");
  const field = sourceTreeAt(nodes, source.indexOf("SearchField") + 3);
  assert.equal(field.documentId, "menu");
  assert.equal(field.label, "SearchField");
  assert.equal(source.slice(field.from, field.focusTo), "SearchField");
  assert.equal(treePath(nodes, field.id).length, 4);
  const first = sourceTreeAt(nodes, source.indexOf("Card()"));
  const second = sourceTreeAt(nodes, source.lastIndexOf("Card()"));
  assert.notEqual(first.id, second.id);
  assert.equal(first.componentName, "Card");
  assert.ok(first.id.includes("outline"));
  assert.equal(sourceTreeAt(nodes, source.length), undefined);
  assert.deepEqual(Array.from(sourceTree("Component(", "menu")), []);
});

test("responsive device checks are exclusive and match Responsive at every breakpoint", () => {
  const { deviceForWidth, responsiveBreakpoints } = load("devices");
  const expressions = Object.fromEntries(
    [
      "isMobile()",
      "isTablet()",
      "isDesktop()",
      'Responsive(base: "mobile", md: "tablet", lg: "desktop")',
    ].map((expression) => [
      expression,
      analyzeSource(sample("Text(child: " + expression + ")")).variants[0].args
        .build.args.child,
    ]),
  );
  for (const width of [
    0, 320, 375, 767, 767.5, 768, 900, 1023, 1023.5, 1024, 1200, 1920,
  ]) {
    const expected =
      width < 768 ? "mobile" : width < 1024 ? "tablet" : "desktop";
    const run = (expression) =>
      evaluate(expressions[expression], {}, { width, steps: 0 });
    assert.equal(deviceForWidth(width), expected);
    assert.equal(run("isMobile()"), expected === "mobile");
    assert.equal(run("isTablet()"), expected === "tablet");
    assert.equal(run("isDesktop()"), expected === "desktop");
    assert.equal(
      run('Responsive(base: "mobile", md: "tablet", lg: "desktop")'),
      expected,
    );
    assert.equal(
      [run("isMobile()"), run("isTablet()"), run("isDesktop()")].filter(Boolean)
        .length,
      1,
    );
  }
  assert.equal(responsiveBreakpoints.tablet, 768);
  assert.equal(responsiveBreakpoints.desktop, 1024);
});

test("responsive checks validate zero arguments, expose references and support the complete layout example", () => {
  const { functionRegistry } = load("registry");
  const { referenceAt } = load("editorReference");
  for (const name of ["isMobile", "isTablet", "isDesktop"]) {
    const source = sample(
      "If(condition: !" + name + '(), then: Text(child: "Expanded"))',
    );
    assert.equal(analyzeSource(source).diagnostics.length, 0);
    assert.equal(functionRegistry.get(name).required.length, 0);
    assert.equal(
      referenceAt(source, source.indexOf(name) + 1, 1).entry.name,
      name,
    );
    assert.ok(
      analyzeSource(sample("Text(child: " + name + "(768))")).diagnostics.some(
        (issue) => issue.message.includes("expects 0 positional arguments"),
      ),
    );
    assert.ok(
      analyzeSource(sample("Text(child: " + name + "(width: 768))")).diagnostics
        .length,
    );
  }
  const example = readFileSync(
    "docs/studio-editor/RESPONSIVE_LAYOUT_EXAMPLE.duet",
    "utf8",
  );
  assert.equal(analyzeSource(example).diagnostics.length, 0);
  assert.equal(formatSource(formatSource(example)), formatSource(example));
});

function moveRange(source, name, label) {
  let found;
  function visit(node) {
    if (
      node.type === "call" &&
      node.name === name &&
      (label === undefined ||
        literalValue(node.args.child ?? node.args.label ?? node.args.id) ===
          label)
    )
      found ??= node;
    childrenOf(node).forEach(visit);
  }
  visit(parseSource(source).root);
  assert.ok(found, name + " " + label);
  return { documentId: "", from: found.from, to: found.to };
}
function buildOf(source) {
  return analyzeSource(source).variants[0].args.build;
}

test("callback props expose typed actions, validate references and preserve three complete example files", () => {
  const examples = [
    ...readFileSync(
      "docs/studio-editor/CALLBACK_PROPS_EXAMPLE.md",
      "utf8",
    ).matchAll(/```cdsl\n([\s\S]*?)```/g),
  ].map((match) => match[1]);
  assert.equal(examples.length, 3);
  const sources = Object.fromEntries(
    examples.slice(0, 2).map((source) => [analyzeSource(source).name, source]),
  );
  const registry = componentReferences(sources);
  assert.equal(registry.get("MenuHeader").parameters.onToggle, "Action");
  for (const source of examples) {
    assert.equal(
      analyzeSource(source, registry).diagnostics.length,
      0,
      JSON.stringify(analyzeSource(source, registry).diagnostics),
    );
    assert.equal(formatSource(formatSource(source)), formatSource(source));
  }
  for (const invalid of ["123", 'Text(child: "wrong")', "state.menuOpen"]) {
    const broken = examples[2].replace(
      'onToggle: Toggle(state: "menuOpen")',
      "onToggle: " + invalid,
    );
    assert.ok(
      analyzeSource(broken, registry).diagnostics.some((item) =>
        item.message.includes("must be an action"),
      ),
    );
  }
  assert.equal(
    analyzeSource(sample("MenuHeader()"), registry).diagnostics.length,
    0,
  );
});

test("callback capture forwards the same owner scope and never executes actions during binding", () => {
  const { captureAction, isActionCallback } = load("actionCallbacks");
  const expression = parseSource(
    sample('Button(label: "Toggle", onTap: Toggle(state: "open"))'),
  ).root.args.variants.items[0].args.build.args.onTap;
  const parent = { state: { open: false } };
  const callback = captureAction(expression, parent, () =>
    assert.fail("Actions must stay lazy"),
  );
  assert.ok(isActionCallback(callback));
  assert.equal(callback.scope, parent);
  const ref = { type: "ref", name: "options.onToggle", from: 0, to: 16 };
  const forwarded = captureAction(
    ref,
    { state: { open: true } },
    () => callback,
  );
  assert.equal(forwarded, callback);
  assert.equal(
    captureAction(undefined, parent, () => null),
    null,
  );
  assert.equal(
    captureAction(ref, parent, () => "not an action"),
    null,
  );
});

test("explorer moves reorder every list position without duplicating blocks or losing source selection", () => {
  for (const trailing of ["", ","])
    for (const [from, to, placement] of [
      ["A", "C", "after"],
      ["C", "A", "before"],
      ["A", "B", "after"],
      ["C", "B", "before"],
    ]) {
      const source = sample(
        'Column(children: [Text(child: "A"), Text(child: "B"), Text(child: "C")' +
          trailing +
          "])",
      );
      const moved = moveSourceBlock(
        source,
        moveRange(source, "Text", from),
        moveRange(source, "Text", to),
        placement,
      );
      const expected = ["A", "B", "C"].filter((name) => name !== from);
      expected.splice(
        expected.indexOf(to) + (placement === "after" ? 1 : 0),
        0,
        from,
      );
      assert.deepEqual(
        Array.from(buildOf(moved.source).args.children.items, (item) =>
          literalValue(item.args.child),
        ),
        expected,
      );
      assert.equal(
        moved.source.slice(moved.selection.from, moved.selection.to),
        "Text",
        JSON.stringify({ from, to, placement, moved }),
      );
    }
});

test("explorer moves reparent into list wrappers and empty child slots, retaining comments and arguments", () => {
  for (const wrapper of [
    "Row(children: [])",
    "Grid(cols: 2, children: [])",
    "Stack(children: [])",
    "Box()",
    "SizedBox(child: SizedBox())",
  ]) {
    const name = wrapper.slice(0, wrapper.indexOf("("));
    const source = sample(
      'Column(children: [Text(/* inside */ child: "Move me", color: Color.primary), /* keep */ ' +
        wrapper +
        "])",
    );
    const moved = moveSourceBlock(
      source,
      moveRange(source, "Text", "Move me"),
      moveRange(source, name),
      "inside",
    );
    assert.ok(moved.source.includes("/* inside */"));
    assert.ok(moved.source.includes("/* keep */"));
    assert.ok(moved.source.includes("Color.primary"));
    assert.equal(analyzeSource(moved.source).diagnostics.length, 0);
    assert.equal((moved.source.match(/Move me/g) ?? []).length, 1);
    assert.equal(buildOf(moved.source).args.children.items.length, 1);
  }
  const source = sample(
    'Column(children: [Box(child: Text(child: "Move")), Row(children: [])])',
  );
  const moved = moveSourceBlock(
    source,
    moveRange(source, "Text", "Move"),
    moveRange(source, "Row"),
    "inside",
  );
  assert.equal(
    buildOf(moved.source).args.children.items[0].args.child.name,
    "SizedBox",
  );
});

test("explorer moves reject cycles, occupied slots, stale ranges and cross-file moves", () => {
  const source = sample(
    'Column(children: [Box(child: Text(child: "A")), Text(child: "B")])',
  );
  const box = moveRange(source, "Box"),
    a = moveRange(source, "Text", "A"),
    b = moveRange(source, "Text", "B");
  assert.throws(() => moveSourceBlock(source, box, a, "inside"), /itself/);
  assert.throws(
    () => moveSourceBlock(source, b, box, "inside"),
    /already has a child/,
  );
  assert.throws(
    () => moveSourceBlock(source, b, { ...box, documentId: "other" }, "inside"),
    /same page/,
  );
  assert.throws(
    () => moveSourceBlock(source, { ...b, from: b.from + 1 }, box, "inside"),
    /source changed/,
  );
  assert.throws(() => moveSourceBlock(source, b, a, "before"), /children list/);
});

test("explorer moves preserve layout placement rules and reject lost loop scope", () => {
  const source = sample(
    'Column(children: [Stack(children: [Text(child: "Screen"), Positioned(top: 0, child: Text(child: "Overlay"))]), Row(children: [])])',
  );
  assert.throws(
    () =>
      moveSourceBlock(
        source,
        moveRange(source, "Positioned"),
        moveRange(source, "Row"),
        "inside",
      ),
    /direct Stack child/,
  );
  const loop = sample(
    'Column(children: [ForEach(items: options.products, as: "item", child: Box(child: Text(child: item.name))), Row(children: [])])',
  );
  assert.throws(
    () =>
      moveSourceBlock(
        loop,
        moveRange(loop, "Text"),
        moveRange(loop, "Row"),
        "inside",
      ),
    /Unknown data scope|isn't imported/,
  );
  const moved = moveSourceBlock(
    loop,
    moveRange(loop, "ForEach"),
    moveRange(loop, "Row"),
    "inside",
  );
  assert.equal(analyzeSource(moved.source).diagnostics.length, 0);
});

test("explorer moves keep line comments and punctuation valid when removing first, middle or last children", () => {
  for (const label of ["A", "B", "C"]) {
    const source = sample(
      'Column(children: [Text(child: "A"), // first\n Text(child: "B"), /* between */ Text(child: "C") // last\n, Row(children: [Text(child: "D")])])',
    );
    const moved = moveSourceBlock(
      source,
      moveRange(source, "Text", label),
      moveRange(source, "Row"),
      "inside",
    );
    assert.equal(analyzeSource(moved.source).diagnostics.length, 0);
    for (const comment of ["// first", "/* between */", "// last"])
      assert.ok(moved.source.includes(comment));
  }
});

function variantExampleSources() {
  return [
    ...readFileSync("docs/studio-editor/VARIANTS_EXAMPLE.md", "utf8").matchAll(
      /```cdsl\n([\s\S]*?)```/g,
    ),
  ].map((match) => match[1]);
}

test("variant choices expose instance parameters and validate authored defaults and every rule branch", () => {
  const [card, page] = variantExampleSources();
  const registry = componentReferences({ VariantCard: card });
  assert.equal(registry.get("VariantCard").parameters.variant, "String");
  assert.equal(registry.get("VariantCard").parameters.note, "String");
  assert.deepEqual(
    Array.from(registry.get("VariantCard").variants, (item) => item.id),
    ["compact", "detailed"],
  );
  for (const source of [card, page])
    assert.deepEqual(
      Array.from(analyzeSource(source, registry).diagnostics),
      [],
    );
  for (const source of [
    page.replace('variant: "detailed"', 'variant: "missing"'),
    page.replace('defaultVariant: "standard"', 'defaultVariant: "missing"'),
    page.replace(
      'isMobile() ? "compact" : "detailed"',
      'isMobile() ? "compact" : "missing"',
    ),
    page.replace(
      'variant: "detailed"',
      'variant: Responsive(base: "compact", lg: "missing")',
    ),
  ])
    assert.ok(
      analyzeSource(source, registry).diagnostics.some((item) =>
        item.message.includes("Unknown variant"),
      ),
    );
});

test("variant resolution follows saved responsive rules and respects explicit preview overrides", () => {
  const { resolveVariant } = load("variants");
  const [card] = variantExampleSources();
  const analysis = analyzeSource(card);
  const { sourcePreviewAdapter } = load("previewAdapter");
  assert.equal(
    literalValue(resolveVariant(analysis.variants, undefined).args.id),
    "compact",
  );
  assert.throws(
    () => resolveVariant(analysis.variants, "missing"),
    /Unknown variant/,
  );
  for (const [device, expected] of [
    ["mobile", "compact"],
    ["tablet", "compact"],
    ["desktop", "detailed"],
  ]) {
    assert.equal(
      sourcePreviewAdapter.variant(analysis, { ...defaultPreview(""), device }),
      expected,
    );
    assert.equal(
      sourcePreviewAdapter.variant(analysis, {
        ...defaultPreview("compact"),
        device,
      }),
      "compact",
    );
  }
});

test("variant preview follows source positions in builds and local options without changing display rules", () => {
  const { editingVariantAt } = load("variants");
  const [card, page] = variantExampleSources();
  for (const document of [card, page]) {
    const analysis = analyzeSource(document);
    for (const variant of analysis.variants) {
      const id = literalValue(variant.args.id);
      for (const position of [
        variant.from,
        variant.args.id.from + 1,
        variant.args.build.from + 1,
        variant.to - 1,
      ])
        assert.equal(editingVariantAt(document, position).id, id);
      assert.equal(
        editingVariantAt(document, variant.args.build.from).variantCount,
        2,
      );
    }
    assert.equal(editingVariantAt(document, 0), undefined);
    assert.equal(editingVariantAt(document, document.length), undefined);
  }
  assert.equal(
    editingVariantAt("Component(variants: [Variant(", 25),
    undefined,
  );
  assert.ok(
    card.includes(
      'defaultVariant: Responsive(base: "compact", lg: "detailed")',
    ),
  );
});
