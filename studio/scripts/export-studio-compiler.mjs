// Exports what Duet's Go compiler (../duet, github.com/iamsinyagepr/duet) shares with this repo:
// the registry and binding schemas as data, the Dart runtime, and golden
// cases (input project → the TypeScript compiler's exact output). The Go
// tests require byte-identical files and identical diagnostics.
//
// usage: node scripts/export-studio-compiler.mjs [..]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  loadStudioModule,
  dartFixtureProject,
  dartCorpusProjects,
} from "./studio-dart-modules.mjs";

const out = resolve(process.argv[2] ?? "..");
const { constructors, functions, tokenFamilies } = loadStudioModule("registry");
const { sdkSchemas } = loadStudioModule("sdkBindingSchema");
const { bindingFields, rootBindingTypes, FORMER_BINDINGS, notImportedMessage } = loadStudioModule("dataBindings");
const { sizeDefaults, colorVariables, iconNames } = loadStudioModule("projectConfig");
const { ICON_CATALOG } = loadStudioModule("iconCatalog");
const { dartRuntimeSource } = loadStudioModule("dartRuntime");
const { compileDartProject, DART_COMPILER_VERSION } = loadStudioModule("dartCompiler");
const { flutterProjectFiles, storefrontSdk } = loadStudioModule("flutterProject");

const json = (value) => JSON.stringify(value, null, 1) + "\n";
const entries = (list) =>
  list.map((item) => ({
    name: item.name,
    group: item.group,
    // Ordered: parameter order decides diagnostic order.
    parameters: Object.entries(item.parameters),
    required: item.required,
  }));

// --- registry -----------------------------------------------------------------
mkdirSync(join(out, "registry"), { recursive: true });
writeFileSync(
  join(out, "registry", "registry.json"),
  json({
    constructors: entries(constructors),
    functions: entries(functions),
    tokenFamilies: Object.entries(tokenFamilies),
    sizeDefaults: Object.fromEntries(
      Object.entries(sizeDefaults).map(([group, values]) => [group, Object.entries(values)]),
    ),
    colorVariables: Object.keys(colorVariables),
    iconNames,
    iconGlyphs: Object.fromEntries(
      [["MaterialIcons", "material"], ["FeatherIcons", "lucide"], ["BootstrapIcons", "bootstrap"]].map(([library, key]) => [
        library,
        Object.fromEntries(ICON_CATALOG.map((entry) => [entry.name, entry.dart[key]])),
      ]),
    ),
  }),
);

// --- binding schemas ------------------------------------------------------------
const types = [
  ...Object.keys(sdkSchemas),
  "ProductConfiguration",
  "FormPreview",
  "ImportStatus",
  "InputEvent",
  "PreviewProduct",
  "NavigationItem",
  "Checkout",
  "CheckoutQuote",
  "QuotedCharge",
  "OrderReview",
  "CartLine",
  "OptionGroupView",
  "OptionChoiceView",
  "PlaceSuggestion",
  "StoreCity",
  "CustomerLocation",
  // What a page imports from the client (pageData.ts's CLIENT_RESOURCES).
  "Cart",
  "StoreSearch",
  "ClientLocation",
  "ClientCheckout",
  "Session",
  "ProductChoices",
];
writeFileSync(
  join(out, "registry", "bindings.json"),
  json({
    schemas: Object.fromEntries(
      types
        .filter((type) => type !== "Page")
        .map((type) => [
          type,
          Object.entries(bindingFields(type)).map(([name, field]) => [name, field.type]),
        ]),
    ),
    page: Object.entries(sdkSchemas.Page.fields).map(([name, field]) => [name, field.type]),
    rootBindingTypes: Object.entries(rootBindingTypes),
    // What the checker says of a name read but not imported: in a page, and in a component.
    notImported: Object.keys(FORMER_BINDINGS)
      .sort()
      .map((name) => [name, notImportedMessage(name, false), notImportedMessage(name, true)]),
  }),
);

// --- runtime --------------------------------------------------------------------
mkdirSync(join(out, "dart", "runtime"), { recursive: true });
writeFileSync(join(out, "dart", "runtime", "studio_runtime.dart"), dartRuntimeSource);
// The product card Embed compiles into an app: the catalog's product-card example, as dart/product_card.duet embeds it.
writeFileSync(join(out, "dart", "product_card.duet"), loadStudioModule("exampleSources").getExample("product-card").source);
// The Library's Dart files (dartLibrary.ts), embedded by dart/library.go.
mkdirSync(join(out, "dart", "library"), { recursive: true });
for (const item of loadStudioModule("dartLibrary").DART_LIBRARY)
  writeFileSync(join(out, "dart", "library", item.path.replace("lib/studio_library/", "")), item.source);
writeFileSync(
  join(out, "flutter", "sdk.json"),
  json({ ...storefrontSdk, compilerVersion: DART_COMPILER_VERSION }),
  { flag: "w" },
);

// --- golden cases ---------------------------------------------------------------
const golden = join(out, "testdata", "golden");
rmSync(golden, { recursive: true, force: true });
let count = 0;
function record(id, project) {
  const compilation = compileDartProject(project);
  const files = flutterProjectFiles(compilation, project);
  const dir = join(golden, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "input.json"), json(project));
  writeFileSync(
    join(dir, "expected.json"),
    json({
      version: compilation.version,
      success: compilation.success,
      entryClass: compilation.entryClass ?? null,
      documents: compilation.documents,
      diagnostics: compilation.diagnostics,
      // The runtime is the exported runtime/studio_runtime.dart, byte for byte;
      // recorded once there rather than in every case.
      files: files.map((file) => ({
        name: file.path,
        content:
          file.path === "lib/studio_runtime.dart" && file.source === dartRuntimeSource
            ? "@runtime"
            : file.source,
      })),
    }),
  );
  count++;
}

const component = (id, build, extra = "") =>
  `Component(dsl: 1, id: "test/${id}", name: "${id}", kind: Kind.section, description: "Golden case",
  ${extra}
  variants: [Variant(id: "default", label: "Default", build: ${build})])`;
const single = (id, build, extra) => ({ name: id, source: component(id, build, extra) });

// Every example project and editable widget, as Studio downloads them.
for (const { id, project } of dartCorpusProjects()) record("corpus-" + id, { name: id, ...project });
record("fixture", { ...dartFixtureProject(), name: "Check app" });
record("fixture-connected", {
  ...dartFixtureProject(),
  name: "Check app",
  apiUrl: "https://shop.example.com",
});
// Page transitions: the config's default, and a page's own.
for (const { id, project } of dartCorpusProjects().filter(({ id }) => id === "market-sunrise-bakehouse"))
  record("transitions-" + id, {
    name: id,
    ...project,
    apiUrl: "https://shop.example.com",
    config: { ...project.config, pageTransition: "fade" },
    pages: project.pages.map((page) => (page.id === "cart" ? { ...page, transition: "slideUp" } : page)),
  });

// Config's own breakpoints, in a template that lays out by width.
for (const { id, project } of dartCorpusProjects().filter(({ id }) => id === "market-bento-box"))
  record("breakpoints-" + id, { name: id, ...project, config: { ...project.config, breakpoints: { tablet: 700, desktop: 1200 } } });

/** A page's data with these in place of its own of the same name (the rest, its client imports, kept). */
const withData = (page, data) => [...(page.data ?? []).filter((item) => !data.some((given) => given.name === item.name)), ...data];

// Pages' Data settings: the tenant's reads (by the route and the app's
// store), an external API given another import's field, and one sent with a
// secret, through the website's server.
for (const { id, project } of dartCorpusProjects().filter(({ id }) => id === "market-green-basket"))
  record("pagedata-" + id, {
    name: id,
    ...project,
    apiUrl: "https://shop.example.com",
    storeId: "green-basket",
    siteUrl: "https://green.example.com",
    pages: project.pages.map((page) =>
      page.id === "menu"
        ? { ...page, data: withData(page, [{ name: "menu", source: "tenant", resource: "menu", params: [{ name: "store", from: "store" }] }, { name: "queue", source: "external", url: "https://food.example.com/v1/queue", fetch: "client", poll: 30 }]) }
        : page.id === "product"
          ? {
              ...page,
              data: withData(page, [
                { name: "product", source: "tenant", resource: "product", params: [{ name: "id", from: "route", value: "productId" }] },
                {
                  name: "nutrition",
                  source: "external",
                  url: "https://food.example.com/v1/items/{id}",
                  select: "data",
                  params: [{ name: "id", from: "import", value: "product.id" }, { name: "lang", from: "value", value: "en" }],
                },
                { name: "stock", source: "external", url: "https://stock.example.com/{sku}", secret: "STOCK_KEY", params: [{ name: "sku", from: "query", value: "sku" }] },
              ]),
              seo: { title: '"${product.name} | Green Basket"', schema: "Product", subject: "product" },
            }
          : page,
    ),
  });

// A page reading its imports by their own names: a tenant read's fields (a
// wrong one reported), an external API's open shape and a list in it.
record("pagedata-names", {
  name: "Data names",
  source: "",
  shellSource: "",
  entryPageId: "dish",
  apiUrl: "https://shop.example.com",
  pages: [
    {
      id: "dish",
      name: "Dish",
      path: "/dish/$dishId",
      source: component(
        "dish",
        `Column(children: [Text(child: dish.name), Text(child: formatMoney(dish.display_price_cents)), Text(child: info.facts.calories), ForEach(items: info.items, as: "row", child: Text(child: row.label)), Text(child: dish.nonsense)])`,
      ),
      data: [
        { name: "dish", source: "tenant", resource: "product", params: [{ name: "id", from: "route", value: "dishId" }] },
        { name: "info", source: "external", url: "https://info.example.com/{id}", params: [{ name: "id", from: "import", value: "dish.id" }] },
      ],
    },
  ],
});

// The storefront template under each icon library and with custom tokens.
const storefront = dartCorpusProjects().find(({ id }) => id === "storefront-app")?.project;
if (storefront) {
  for (const iconLibrary of ["material", "feather", "bootstrap"])
    record("storefront-icons-" + iconLibrary, {
      name: "Sunday Kitchen",
      ...storefront,
      config: { ...(storefront.config ?? {}), colors: {}, spacing: {}, radii: {}, fontSizes: {}, iconSizes: {}, iconLibrary },
    });
  record("storefront-custom-config", {
    name: "Sunday Kitchen",
    description: "A café with $pecial \"quotes\"",
    ...storefront,
    entryPageId: "menu",
    apiUrl: "https://sunday.upskalelabs.dev",
    config: {
      colors: { primary: "#d1003f", brand: "#123abc", surface: "#ffffff" },
      spacing: { md: 18, gutter: 20 },
      radii: { md: 10, pill: 999 },
      fontSizes: { md: 17, hero: 40.5 },
      iconSizes: { sm: 14 },
      iconLibrary: "feather",
      // The action message toast: a custom token, top, 2.5 seconds.
      notice: { background: "brand", color: "surface", position: "top", seconds: 2.5 },
    },
  });
  // Light and dark palettes: a dark theme, colours read from the active
  // theme, a custom token falling back to its light value.
  for (const themeMode of ["system", "dark"])
    record("storefront-theme-" + themeMode, {
      name: "Sunday Kitchen",
      ...storefront,
      config: {
        colors: { primary: "#d1003f", brand: "#123abc", accentLine: "#445566" },
        darkColors: { background: "#000000", accentLine: "#99aabb", primary: "#ff4d7a" },
        themeMode,
        spacing: {},
        radii: {},
        fontSizes: {},
        iconSizes: {},
        iconLibrary: "material",
      },
    });
}

// The layout parity page from check-studio-dart.mjs.
record(
  "parity",
  single(
    "parity",
    `Column(children: [
    Row(children: [Text(child: "Find"), Flex(direction: Axis.horizontal, mainAxisSize: MainAxisSize.min, children: [
      SearchField(state: "query", placeholder: "Search Products", radius: Radius.full, background: Color.surface, ariaLabel: "Search")])]),
    Text(child: "Query: " + state.query),
    Text(child: isDesktop() ? "Desktop" : isTablet() ? "Tablet" : "Phone"),
    Box(padding: isDesktop() && Insets(x: Space.xxl), child: Text(child: "Padded")),
    Row(children: [Expanded(child: Text(child: "Grows")), Spacer(), Text(child: "End")]),
    Column(children: [Expanded(child: Text(child: "Unbounded expanded"))]),
    Row(children: [Box(ariaLabel: "Tab A", onTap: SetState(state: "query", value: "tab a"), child: Text(child: "TabA")), Box(ariaLabel: "Tab B", onTap: SetState(state: "query", value: "tab b"), child: Text(child: "TabB"))]),
    Box(ariaLabel: "Outer", onTap: SetState(state: "query", value: "outer"), child: Box(ariaLabel: "Inner", onTap: SetState(state: "query", value: "inner"), child: Text(child: "Nested tap"))),
    Row(children: [Box(ariaLabel: "Menu", maxWidth: 55, onTap: SetState(state: "query", value: "menu"), child: Text(child: "HeadMenu")), Flex(direction: Axis.horizontal, children: [Text(child: "HeadMiddle")]), Box(ariaLabel: "Find", maxWidth: 55, onTap: SetState(state: "query", value: "find"), child: Text(child: "HeadFind"))]),
    ScrollView(direction: Axis.horizontal, child: Row(children: [Box(width: 150, ariaLabel: "Chip", onTap: SetState(state: "query", value: "chip"), child: Text(child: "Chip")), Box(width: 150, child: Text(child: "Chip2"))])),
    Row(children: [Icon(name: Icons.cart), Icon(name: FeatherIcons.cart), Icon(name: BootstrapIcons.heart)])
  ])`,
    'states: [StringState(name: "query", default: "")],',
  ),
);

// Edge cases: each is one page, chosen to reach a branch of the analyzer,
// the emitter or the formatter whose output the Go port must reproduce.
const edges = {
  // Positions are UTF-16 code units: everything after an emoji shifts by 2.
  "utf16-offsets": ['Column(children: [Text(child: "héllo 😀 wörld"), Text(child: "x", mystery: 1)])'],
  "numbers-js-format": [
    'Column(children: [Text(child: "a", size: 1.5), SizedBox(width: 100, height: 0.5, child: Text(child: "b")), Box(padding: 1000000000000000000000, child: Text(child: "c")), Box(padding: 0.0000001, child: Text(child: "d")), Text(child: 12.50)])',
  ],
  "string-escapes": [
    'Column(children: [Text(child: "dollar $ sign"), Text(child: "quote \\" and \\\\ slash"), Text(child: "tab\\tnew\\nline"), Text(child: "sep   here"), Text(child: "Hi ${state.who}!")])',
    'states: [StringState(name: "who", default: "you")],',
  ],
  "long-lines": [
    'Column(gap: Space.md, padding: Insets(x: Space.lg, top: Space.sm, bottom: Space.xl), children: [Text(child: "A very long piece of text that will certainly not fit within eighty columns of Dart", size: FontSize.xl, weight: FontWeight.bold, color: Color.textMuted, maxLines: 2, align: Align.center)])',
  ],
  "syntax-unclosed-string": ['Text(child: "never closed)'],
  // Every Animate effect and curve, defaults, and a delay from an expression.
  animate: [
    'Column(children: [Animate(child: Text(child: "Default")), Animate(effect: Effect.slideUp, duration: 300, delay: 120, curve: Curve.easeOut, distance: 32, child: Text(child: "Up")), Animate(effect: Effect.slideDown, curve: Curve.linear, child: Text(child: "Down")), Animate(effect: Effect.slideLeft, curve: Curve.ease, child: Text(child: "Left")), Animate(effect: Effect.slideRight, curve: Curve.easeIn, child: Text(child: "Right")), Animate(effect: Effect.scale, curve: Curve.easeInOut, child: Text(child: "Scale")), Animate(effect: Effect.pop, curve: Curve.easeOutBack, child: Text(child: "Pop")), ForEach(items: [1, 2, 3], as: "n", indexAs: "i", child: Animate(effect: Effect.fade, delay: i * 60, child: Text(child: "Item ${n}")))])',
  ],
  "syntax-bad-char": ["Text(child: #)"],
  "syntax-unclosed-comment": ['Text(child: "a") /* open'],
  "syntax-duplicate-param": ['Text(child: "a", child: "b")'],
  "syntax-positional": ['Text("a")'],
  "syntax-bad-escape": ['Text(child: "bad \\q")'],
  "syntax-missing-close": ['Column(children: [Text(child: "a")'],
  "syntax-too-deep": [
    "Text(child: " + "(".repeat(70) + '"x"' + ")".repeat(70) + ")",
  ],
  "unknown-things": [
    'Column(children: [Mystery(a: 1), Text(child: nope.value), Text(child: store.notAField), Text(child: "x", color: Color.nope), Text(child: "y", size: FontSize.lg.deep)])',
  ],
  "parameter-types": [
    'Column(children: [Text(child: "a", maxLines: "two"), Button(label: 3, onTap: "go"), Box(child: "text", ariaLabel: "x"), Grid(cols: 2, minItemWidth: 100, children: []), Divider(thickness: true)])',
  ],
  "placement-rules": [
    'Column(children: [Expanded(child: Text(child: "a")), Box(child: Positioned(top: 1, bottom: 2, height: 3, child: Text(child: "b"))), Layer(child: Text(child: "c")), TriggerButton(label: "t"), Box(onTap: Navigate(to: Route.cart), child: Text(child: "d")), Button(icon: Icons.cart), Image(src: "x", alt: "")])',
  ],
  "flex-values": ['Row(children: [Expanded(flex: 0, child: Text(child: "a")), Spacer(flex: 1.5), Flexible(flex: 101, child: Text(child: "b"))])'],
  "foreach-scope": [
    'Column(children: [ForEach(items: products, as: "product", child: Text(child: product.name)), ForEach(items: products, as: "store", indexAs: "store", child: Text(child: "x")), ForEach(items: categories, as: "c", indexAs: "i", limit: 3, child: Text(child: c.name), empty: Text(child: "none"))])',
  ],
  "states-and-actions": [
    'Column(children: [Button(label: "a", onTap: SetState(state: "count", value: "text")), Button(label: "b", onTap: Toggle(state: "count")), Button(label: "c", onTap: SetState(state: "missing", value: 1)), Button(label: "d", onTap: Actions(actions: [SetState(state: "count", value: state.count + 1), ShowMessage(message: "Hi"), Navigate(to: Route.menu)])), Button(label: "e", onTap: AddToCart(product: product, quantity: 1))])',
    'states: [NumberState(name: "count", default: 0), BoolState(name: "open", default: "yes"), StringState(name: "bad name", default: "")],',
  ],
  "forms": [
    'Column(children: [Form(id: "f", child: Column(children: [TextField(name: "email", label: "Email", minLength: 5, maxLength: 2), TextField(name: "email", ariaLabel: "Again"), Checkbox(state: "agree", label: "Agree"), Form(id: "f", child: Text(child: "nested"))])), SubmitButton(label: "Go"), SelectOption(value: "a", label: "A")])',
    'states: [StringState(name: "agree", default: "no")],',
  ],
  "options": [
    'Column(children: [Text(child: options.title), Text(child: options.unknown)])',
    'options: [StringOption(name: "title", label: "T", maxLength: 3, default: "too long"), NumberOption(name: "n", label: "N", min: 5, max: 1, default: 3), EnumOption(name: "e", label: "E", values: [Align.start, Align.end], default: Align.center), StringOption(name: "title", label: "dup", default: "x"), BoolOption(name: "variant", label: "V", default: true), ColorOption(name: "c", label: "C", default: state.x)],',
  ],
  "parts": [
    'Column(children: [Use(part: "a"), Use(part: "missing")])',
    'parts: [Part(name: "a", build: Use(part: "b")), Part(name: "b", build: Use(part: "a")), Part(name: "a", build: Text(child: "dup"))],',
  ],
  "functions": [
    'Column(children: [Text(child: upper("a", "b")), Text(child: formatMoney(product.display_price_cents)), If(condition: isMobile(), then: Text(child: "m"), else: Text(child: "d")), Text(child: Responsive(base: "s", md: "m", lg: "l"))])',
  ],
  // The library: optional arguments left out and given, none at all, and too few or many.
  "library-functions": [
    'Column(children: [Text(child: replace(trim(state.name), "-", " ")), Text(child: join(split("a,b", ","), " / ")), Text(child: padStart("7", 3, "0") + padStart("7", 3)), Text(child: formatNumber(1234.5) + formatNumber(1234.5, 2) + percent(0.42) + percent(0.4237, 1)), Text(child: abs(-2)), If(condition: startsWith(state.name, "a") && endsWith(state.name, "z"), then: Text(child: "az")), Text(child: sum([1, 2, 3.5])), Text(child: last(["x", "y"])), ForEach(items: sort(unique(reverse(["b", "a", "b"])), "", true), as: "letter", child: Text(child: letter)), Text(child: formatDate(now(), "EEE d MMM, HH:mm") + formatDate(today())), Text(child: daysBetween(today(), addDays(today(), 7))), Text(child: timeAgo("2026-01-01"))])',
    'states: [StringState(name: "name", default: " a-b-z ")],',
  ],
  // Members after a call or an index, checked against the value's type.
  "members": [
    'Column(children: [Text(child: last(options.items).name), Text(child: options.items[0].name), Text(child: first(sort(options.items, "name")).name), Text(child: ["a", "b"][1])])',
    'options: [DataOption(name: "items", type: Product, list: true)],',
  ],
  "members-unknown": [
    'Column(children: [Text(child: last(options.items).nmae), Text(child: options.items[0].constructor)])',
    'options: [DataOption(name: "items", type: Product, list: true)],',
  ],
  // Records and x => … functions for lists.
  "lambdas": [
    'Column(children: [Text(child: join(map(options.items, p => upper(p.name)), ", ")), Text(child: sum(options.items, p => p.display_price_cents * 2)), If(condition: any(options.items, p => p.is_available) && all(options.items, p => p.name != ""), then: Text(child: "ok")), Text(child: find(options.items, p => p.display_price_cents > 100).name), ForEach(items: filter(options.items, p => p.is_available), as: "item", child: Text(child: item.name)), ForEach(items: sort(options.items, p => length(p.name), true), as: "byLength", child: Text(child: byLength.name)), ForEach(items: groupBy(options.items, "category_id"), as: "group", child: Text(child: "${count(group.items)} in ${group.key}")), ForEach(items: map(options.items, "name"), as: "name", child: Text(child: name)), ForEach(items: [{ label: "A", qty: 2 }, { label: "B", qty: 3 }], as: "row", child: Text(child: "${row.label} x${row.qty}")), Text(child: { a: { b: "deep" } }.a.b), Text(child: map(map(options.items, p => { title: p.name, cents: p.display_price_cents }), r => r.title)[0])])',
    'options: [DataOption(name: "items", type: Product, list: true)],',
  ],
  "lambdas-misused": [
    'Column(children: [Text(child: x => x), Text(child: map(options.items, options => options.name)), Text(child: map(options.items, P => P.name)), Text(child: map(options.items, p => p.nmae)), Text(child: take(options.items, p => 1))])',
    'options: [DataOption(name: "items", type: Product, list: true)],',
  ],
  // List and record state, and the actions that change them.
  "list-state": [
    'Column(children: [ForEach(items: state.rows, as: "row", indexAs: "i", child: Row(children: [Text(child: "${row.name} x${row.qty}"), Button(label: "+", onTap: Update(state: "rows", index: i, value: { name: row.name, qty: row.qty + 1 })), Button(label: "Remove", onTap: RemoveAt(state: "rows", index: i))])), Button(label: "Add", onTap: Append(state: "rows", value: { name: "Tea", qty: 1 })), Text(child: state.draft.title), Button(label: "Done", onTap: Update(state: "draft", field: "done", value: true)), Text(child: sum(state.rows, r => r.qty)), Button(label: "Clear", onTap: SetState(state: "rows", value: []))])',
    'states: [ListState(name: "rows", default: [{ name: "Coffee", qty: 1 }]), RecordState(name: "draft", default: { title: "Untitled", done: false }), NumberState(name: "n", default: 0)],',
  ],
  "list-state-misused": [
    'Column(children: [Button(label: "a", onTap: Append(state: "draft", value: 1)), Button(label: "b", onTap: Update(state: "rows", field: "x", value: 1)), Button(label: "c", onTap: Update(state: "draft", index: 0, value: 1)), Button(label: "d", onTap: RemoveAt(state: "nope", index: 0)), Button(label: "e", onTap: SetState(state: "rows", value: "text"))])',
    'states: [ListState(name: "rows", default: [state.n]), RecordState(name: "draft", default: [1]), NumberState(name: "n", default: 0)],',
  ],
  // Events, timed and outward actions, Every and Shortcut.
  "events-and-actions": [
    'ScrollView(onScrollEnd: ShowMessage(message: "end"), child: Column(children: [Box(onHover: SetState(state: "hovered", value: event.value), onLongPress: CopyText(text: "held"), onAppear: Delay(seconds: 1, action: ShowMessage(message: "seen")), child: Text(child: "box")), Box(onTap: OpenUrl(url: "mailto:hi@example.com"), onLongPress: Share(title: "Duet", url: "https://example.com"), ariaLabel: "Write", child: Text(child: "write")), TextField(name: "q", label: "Q", onFocus: SetState(state: "focused", value: true), onBlur: SetState(state: "focused", value: false)), Every(seconds: 5, onTick: SetState(state: "ticks", value: state.ticks + 1)), Shortcut(key: "ctrl+k", onPress: Toggle(state: "focused"), child: Text(child: "\${state.ticks}"))]))',
    'states: [BoolState(name: "hovered", default: false), BoolState(name: "focused", default: false), NumberState(name: "ticks", default: 0, saved: true)],',
  ],
  // The whole Material set by Flutter's names, beside the curated ones.
  "material-icons": ['Row(children: [Icon(name: MaterialIcons.local_pizza), Icon(name: MaterialIcons.cart), Icon(name: MaterialIcons.ac_unit, size: Size.lg)])'],
  "material-icons-unknown": ['Row(children: [Icon(name: MaterialIcons.not_an_icon), Icon(name: FeatherIcons.local_pizza)])'],
  // State styles and transitions.
  "state-styles": ['Row(children: [Box(width: 120, padding: Space.md, background: Color.surface, radius: Radius.md, opacity: 0.9, transition: 150, hover: Style(background: Color.surfaceAlt, scale: 1.02), pressed: Style(scale: 0.98, opacity: 1), focused: Style(border: Border(width: 2, color: Color.primary)), onTap: ShowMessage(message: "hi"), ariaLabel: "Card", child: Text(child: "Card")), Box(transition: 300, opacity: state.dim ? 0.5 : 1, child: Text(child: "Fades"))])', 'states: [BoolState(name: "dim", default: false)],'],
  "library-function-arguments": ['Column(children: [Text(child: trim()), Text(child: today(1)), Text(child: sort(["a"], "", true, 4)), Text(child: padStart("a"))])'],
  "integration-widgets": [
    'Column(children: [CartLines(emptyText: "Empty"), ProductOptionGroups(focusColor: Color.primary), LocationPicker(buttonLabel: "Find"), OrderCards(emptyText: "None"), Button(label: "Add", onTap: AddConfiguredProduct(quantity: 2))])',
  ],
  "unsupported-dart": ['Column(children: [Tabs(tabs: []), Text(child: "x", role: "heading")])'],
  "variants-multiple": [
    'Text(child: "unused")',
  ],
  "tokens-and-enums": [
    'Column(mainAxisAlignment: MainAxisAlignment.spaceBetween, crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.max, children: [Stack(alignment: Anchor.top, fit: StackFit.expand, clip: true, width: 10, children: [Positioned(left: 0, child: Text(child: "a"))]), Wrap(direction: Axis.vertical, alignment: WrapAlignment.center, spacing: Space.xs, runSpacing: 2, children: [Text(child: "b", weight: FontWeight.medium, align: Align.end, strike: true)]), Flex(direction: Axis.horizontal, justify: Justify.around, align: Align.center, gap: 4, children: [Icon(name: MaterialIcons.check, size: Size.lg, color: Color.success)]), Box(radius: Radius.full, border: Border(width: 2), background: "#ff0000", minHeight: 40, maxWidth: 300, aspectRatio: 1.5, clip: true, child: Text(child: "c")), ScrollView(direction: Axis.horizontal, padding: Space.sm, label: "Scroll", child: Text(child: "d")), Button(label: "Go", style: ButtonStyle.ghost, fullWidth: true, disabled: state.busy, ariaLabel: "Go now", icon: Icons.chevronRight, onTap: Navigate(to: Route.order(id: "EX-1")))])',
    'states: [BoolState(name: "busy", default: false)],',
  ],
  "inputs": [
    'Column(children: [TextField(state: "q", label: "Query", placeholder: "Type", helperText: "Help", type: InputType.text, rows: 3, maxLength: 40, disabled: false, clearable: true, background: Color.surface, color: Color.text, border: Border(width: 1, color: Color.border), radius: Radius.md, padding: Insets(x: Space.md, y: Space.sm), fontSize: FontSize.sm, labelColor: Color.textMuted, helperColor: Color.textMuted, placeholderColor: Color.textMuted, focusColor: Color.primary, onChanged: SetState(state: "other", value: input.value), onSubmitted: ShowMessage(message: event.value)), SearchField(name: "s", ariaLabel: "Search", value: "x"), TextField(name: "n", label: "Number", type: InputType.number, min: 1, max: 9)])',
    'states: [StringState(name: "q", default: ""), StringState(name: "other", default: "")],',
  ],
};
for (const [id, [build, extra]] of Object.entries(edges)) record("edge-" + id, single(id, build, extra));

// Several variants with options and a default rule; an empty variant list.
record("edge-variants-rules", {
  name: "Variants",
  source: `Component(dsl: 1, id: "test/variants", name: "Variants", kind: Kind.section, description: "Rules",
    defaultVariant: isMobile() ? "compact" : "wide",
    options: [StringOption(name: "title", label: "Title", maxLength: 40, default: "Hello")],
    variants: [
      Variant(id: "compact", label: "Compact", options: [NumberOption(name: "size", label: "Size", min: 1, max: 50, default: 12)], build: Text(child: options.title, size: options.size)),
      Variant(id: "wide", label: "Wide", build: Text(child: options.title)),
      Variant(id: "compact", label: "Duplicate", build: Text(child: "dup")),
    ])`,
});
record("edge-no-variants", { name: "None", source: 'Component(dsl: 2, id: "Bad Id", name: "", kind: Kind.section, description: "' + "d".repeat(201) + '", variants: [])' });
record("edge-not-component", { name: "Nope", source: 'Text(child: "not a component")' });

// The block form (DUET.md): variants with rules, and what it says of each
// mistake, where.
record("blocks-variants-rules", {
  name: "Variants",
  source: `Component(id: "test/variants", name: "Variants", kind: Kind.section, description: "Rules", defaultVariant: isMobile() ? "compact" : "wide")

Options(
  title: String(label: "Title", maxLength: 40, default: "Hello"),
  pick<Product>(required: true),
  tags<Category[]>(),
  onTap: Action(label: "Tapped"),
)

State(
  open: Bool(default: false),
  count: Number(default: 2),
)

Parts(
  heading: Text(child: options.title),
)

Variants(
  compact: Variant(label: "Compact", options: Options(size: Number(label: "Size", min: 1, max: 50, default: 12)), Build(
    Text(child: options.title, size: options.size)
  )),
  wide: Variant(label: "Wide", Build(Column(children: [Use(part: "heading"), Text(child: options.pick.name)]))),
)
`,
});
const blockEdge = (id, source) => record("blocks-edge-" + id, { name: "Edge", source });
const header = 'Component(id: "test/edge", name: "Edge", kind: Kind.section, description: "Edge")';
blockEdge("unknown-block", header + "\nSlots(a: 1)\nBuild(Text(child: \"x\"))");
blockEdge("duplicate-block", header + "\nState(a: Bool(default: true))\nState(b: Bool(default: false))\nBuild(Text(child: \"x\"))");
blockEdge("build-and-variants", header + '\nBuild(Text(child: "x"))\nVariants(a: Variant(label: "A", Build(Text(child: "a"))))');
blockEdge("state-type", header + "\nState(a: Text(child: 1))\nBuild(Text(child: \"x\"))");
blockEdge("state-named", header + '\nState(a: String(name: "a", default: ""))\nBuild(Text(child: "x"))');
blockEdge("field-in-header", 'Component(id: "test/edge", name: "Edge", kind: Kind.section, description: "Edge", states: [])\nBuild(Text(child: "x"))');
blockEdge("bad-type", header + '\nOptions(pick<product>())\nBuild(Text(child: "x"))');
blockEdge("unclosed-type", header + '\nOptions(pick<Product[](required: true))\nBuild(Text(child: "x"))');
blockEdge("variant-entry", header + '\nVariants(a: Text(child: "a"))');
// Let: values by name, each reading the ones before it.
record("blocks-let", {
  name: "Let",
  source:
    header +
    `
Options(items<Product[]>())
State(
  rows: List(default: [{ name: "Tea", qty: 2 }]),
)
Let(
  cheapest: first(sort(options.items, "display_price_cents")),
  total: sum(state.rows, row => row.qty),
  label: "\${total} items, from \${cheapest.name}",
)
Build(Column(children: [Text(child: label), Text(child: cheapest.name), If(condition: total > 1, then: Text(child: "many")), ForEach(items: state.rows, as: "row", child: Text(child: "\${row.name} of \${total}"))]))
`,
});
// Functions of a page's own: a Let's x => …, called by name.
record("blocks-own-functions", {
  name: "Own",
  source:
    header +
    `
Options(items<Product[]>())
Let(
  withVat: cents => cents * 1.15,
  label: item => upper(item.name),
  total: sum(map(options.items, p => withVat(p.display_price_cents))),
)
Build(Column(children: [Text(child: formatMoney(withVat(1000))), Text(child: formatMoney(total)), ForEach(items: options.items, as: "p", child: Text(child: label(p)))]))
`,
});
blockEdge("own-functions-misused", header + "\nLet(\n  double: x => x * 2,\n  sum: x => x,\n)\nBuild(Column(children: [Text(child: double()), Text(child: double(1, 2)), Text(child: triple(3))]))");
blockEdge("let-misused", header + "\nLet(\n  a: b,\n  b: 1,\n  b: 2,\n  options: 3,\n  c: { x: 1 },\n)\nBuild(Column(children: [Text(child: c.x), Text(child: cheapest), Text(child: d)]))");
blockEdge("page-options", 'Page(name: "P")\nOptions(a: Bool(default: true))\nBuild(Text(child: "x"))');

// Project-level checks: components, cycles, dependencies, config, entry.
const page = (id, build, extra = "") => ({ id, name: id, path: id === "home" ? "/" : "/" + id, source: component(id, build, extra) });
record("project-components", {
  name: "Components",
  pages: [page("home", 'Column(children: [Card(title: "Hi", onPick: ShowMessage(message: "x")), Broken(), Card(variant: "big")])')],
  entryPageId: "home",
  shellSource: "",
  componentSources: {
    Card: `Component(dsl: 1, id: "custom/card", name: "Card", kind: Kind.section, description: "Card",
      options: [StringOption(name: "title", label: "Title", maxLength: 40, default: "Card"), ActionOption(name: "onPick", label: "Pick")],
      variants: [Variant(id: "default", label: "Default", build: Box(ariaLabel: "Card", onTap: RunAction(action: options.onPick, value: options.title), child: Text(child: options.title))),
        Variant(id: "big", label: "Big", build: Text(child: options.title, size: FontSize.xxl))])`,
    Broken: `Component(dsl: 1, id: "custom/broken", name: "Broken", kind: Kind.section, description: "Broken", variants: [Variant(id: "default", label: "Default", build: Text(child: nope.x))])`,
    LoopA: `Component(dsl: 1, id: "custom/loop-a", name: "LoopA", kind: Kind.section, description: "A", variants: [Variant(id: "default", label: "Default", build: LoopB())])`,
    LoopB: `Component(dsl: 1, id: "custom/loop-b", name: "LoopB", kind: Kind.section, description: "B", variants: [Variant(id: "default", label: "Default", build: LoopA())])`,
  },
});
// Translations: messages per language, t("key", values), SetLanguage.
record("project-messages", {
  name: "Messages",
  defaultLanguage: "en",
  messages: {
    en: { "cart.title": "Your cart", "cart.items": { zero: "Nothing yet", one: "{count} item", other: "{count} items" }, hello: "Hello, {name}" },
    fr: { "cart.title": "Votre panier", "cart.items": { one: "{count} article", other: "{count} articles" }, hello: "Bonjour, {name}" },
  },
  pages: [page("home", 'Column(children: [Text(child: t("cart.title")), Text(child: t("cart.items", { count: 3 })), Text(child: t("hello", { name: "Ana" })), Text(child: language()), Button(label: "Français", onTap: SetLanguage(language: "fr"))])')],
  entryPageId: "home",
  shellSource: "",
});
// A project's own sign-in (duet.json's providers.auth): SignIn and an import sent with its token.
record("project-own-sign-in", {
  name: "Own sign-in",
  auth: { signIn: "https://api.example.com/auth/login", me: "https://api.example.com/me", signOut: "https://api.example.com/auth/logout", user: "user" },
  pages: [
    {
      id: "home",
      name: "Home",
      path: "/",
      source: `Page(name: "Home", route: Route(path: "/"))

usingClient(
  session<Session>(src: Client.session()),
  notes<Json[]>(src: Http(url: "https://api.example.com/notes", auth: true)),
)

Build(
  If(condition: session.signed_in, then: Column(children: [
    Text(child: "Hello \${session.user.name}"),
    ForEach(items: notes, as: "note", child: Text(child: note.text)),
    Button(label: "Sign out", onTap: SignOut()),
  ]), else: Form(id: "login", onSubmit: SignIn(), child: Column(children: [
    TextField(name: "email", label: "Email"),
    TextField(name: "password", label: "Password", type: InputType.password),
    SubmitButton(label: "Sign in"),
  ])))
)
`,
      data: [
        { name: "session", source: "client", resource: "session", fetch: "client" },
        { name: "notes", source: "external", url: "https://api.example.com/notes", auth: true, fetch: "client" },
      ],
    },
  ],
  entryPageId: "home",
  shellSource: "",
});
// lib.duet: lets every page and component can read, functions too.
record("project-lib", {
  name: "Lib",
  libSource: `Let(
  vat: 0.15,
  withVat: cents => cents * (1 + vat),
  brand: upper("Bean & Bloom"),
)`,
  pages: [page("home", 'Column(children: [Text(child: brand), Text(child: formatMoney(withVat(1000))), Badge(label: "${vat * 100}% VAT")])')],
  entryPageId: "home",
  shellSource: "",
  componentSources: {
    Price: `Component(dsl: 1, id: "custom/price", name: "Price", kind: Kind.section, description: "Price",
      options: [NumberOption(name: "cents", label: "Cents", min: 0, max: 1000000, default: 100)],
      variants: [Variant(id: "default", label: "Default", build: Text(child: formatMoney(withVat(options.cents))))])`,
  },
});
record("project-lib-problems", {
  name: "Lib",
  libSource: `Let(
  a: state.nope,
  vat: 0.15,
)`,
  pages: [page("home", 'Column(children: [Text(child: vat), Text(child: b)])', 'states: [NumberState(name: "vat", default: 1)],')],
  entryPageId: "home",
  shellSource: "",
});
// A layout: a component with an Outlet, given its content with child:.
record("project-layout", {
  name: "Layout",
  pages: [
    page("home", 'AppLayout(title: "Home", child: Column(children: [Text(child: "Welcome"), Button(label: "More", onTap: SetState(state: "more", value: true))]))', 'states: [BoolState(name: "more", default: false)],'),
    page("about", 'AppLayout(child: Text(child: "About us"))'),
  ],
  entryPageId: "home",
  shellSource: "",
  componentSources: {
    AppLayout: `Component(dsl: 1, id: "custom/app-layout", name: "AppLayout", kind: Kind.section, description: "Layout",
      options: [StringOption(name: "title", label: "Title", maxLength: 40, default: "Café")],
      variants: [Variant(id: "default", label: "Default", build: Column(children: [Text(child: options.title, weight: FontWeight.bold), Outlet(), Text(child: "Footer")]))])`,
  },
});
// Fragment: its children spread into a list, a component that builds one too
// (items()), and either on its own a full-width vertical stack.
record("project-fragment", {
  name: "Fragments",
  pages: [page("home", 'Column(gap: Space.md, children: [Text(child: "Before"), Fragment(children: [Text(child: "One"), If(condition: true, then: Text(child: "Two"))]), PriceLines(label: "Pizza"), Row(children: [PriceLines(), Text(child: "End")]), Box(child: PriceLines()), Box(child: Fragment(children: [Text(child: "Alone")]))])')],
  entryPageId: "home",
  shellSource: "",
  componentSources: {
    PriceLines: `Component(dsl: 1, id: "custom/price-lines", name: "PriceLines", kind: Kind.section, description: "Two lines",
      options: [StringOption(name: "label", label: "Label", maxLength: 40, default: "Dish")],
      variants: [Variant(id: "default", label: "Default", build: Fragment(children: [Text(child: options.label), Text(child: "From R89")]))])`,
  },
});
// A component's own data: fetched where it's drawn, its params from its options.
record("project-component-data", {
  name: "Component data",
  pages: [page("home", 'Column(children: [Stock(sku: "B2", child: Text(child: "Given")), Stock()])')],
  entryPageId: "home",
  shellSource: "",
  componentSources: { Stock: "Component(id: \"custom/stock\", name: \"Stock\", kind: Kind.section, description: \"What is in stock\")\n\nOptions(\n  sku: String(label: \"SKU\", maxLength: 20, default: \"A1\"),\n)\n\nusingClient(\n  stock<Json>(src: Http(url: \"https://api.example.com/stock/{sku}\", params: [Param(name: \"sku\", value: options.sku)])),\n  cities<StoreCity[]>(src: Tenant.cities()),\n)\n\nBuild(Column(children: [If(condition: imports.stock.loading, then: Spinner(), else: Text(child: \"In stock: ${stock.count}\")), Text(child: \"Cities: ${cities.length}\"), Outlet()]))\n" },
});
record("project-component-data-misused", {
  name: "Component data",
  pages: [page("home", "BadStock()")],
  entryPageId: "home",
  shellSource: "",
  componentSources: { BadStock: "Component(id: \"custom/bad-stock\", name: \"BadStock\", kind: Kind.section, description: \"Reads what a component cannot\")\n\nusingClient(\n  stock<Json>(src: Http(url: \"https://api.example.com/stock/{sku}\", params: [Param(name: \"sku\", value: route.sku)])),\n  me<Me>(src: Tenant.me()),\n)\n\nBuild(Text(child: \"x\"))\n" },
});
record("project-outlet-in-page", { name: "Outlet", pages: [{ id: "bad", name: "Bad", path: "/", source: 'Page(name: "Bad", route: Route(path: "/"), build: Column(children: [Outlet(), Text(child: "x")]))' }], entryPageId: "bad", shellSource: "" });
// A not-found page: Route(path: "*"), what any address no page has opens.
record("project-not-found", {
  name: "Missing",
  pages: [page("home", 'Text(child: "Home")'), { id: "missing", name: "Missing", path: "*", source: 'Page(name: "Missing", route: Route(path: "*"), build: Column(children: [Text(child: "Nothing here"), Link(label: "Home", to: "/")]))' }],
  entryPageId: "home",
  shellSource: "",
});
record("project-bad-component-name", { name: "Bad", source: component("x", 'Text(child: "x")'), componentSources: { lowercase: component("y", 'Text(child: "y")') } });
record("project-bad-config", { name: "Config", source: component("x", 'Text(child: "x")'), config: { colors: { primary: "red" }, spacing: {}, radii: {}, fontSizes: {}, iconSizes: {}, iconLibrary: "material" } });
record("project-bad-dark-config", { name: "Config", source: component("x", 'Text(child: "x")'), config: { colors: {}, darkColors: { unknownToken: "#000000" }, themeMode: "dusk", spacing: {}, radii: {}, fontSizes: {}, iconSizes: {}, iconLibrary: "material" } });
record("project-missing-entry", { name: "Entry", pages: [page("home", 'Text(child: "x")')], entryPageId: "gone", shellSource: "" });
record("project-duplicate-pages", { name: "Dup", pages: [page("home", 'Text(child: "a")'), { ...page("home", 'Text(child: "b")'), path: "/b" }], entryPageId: "home", shellSource: "" });
record("project-location-start", {
  name: "Shop",
  apiUrl: "https://shop.example.com/api/v1",
  pages: [page("home", 'Scaffold(body: Text(child: "Menu"))'), { ...page("location", 'Text(child: "Where?")'), path: "/select-location" }, page("product-page", 'Text(child: "Product")')],
  entryPageId: "home",
  shellSource: 'Component(dsl: 1, id: "custom/shell", name: "Shell", kind: Kind.navigation, description: "Shell", variants: [Variant(id: "default", label: "Default", build: Text(child: "Shell"))])',
});

// Every registry entry's own usage example, placed where it belongs: actions
// on a button, functions in text, everything else as the page's build.
const slug = (name) => name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase();
const { readPageFields } = loadStudioModule("pageSource");
// A usage line in the block form (DUET.md) is a whole file, or a block of
// one: recorded as the file it belongs in, so it's compiled for real.
const usagePage = (id, source) => {
  const fields = readPageFields(source);
  return {
    name: "Usage",
    pages: [{ id, name: "Usage", path: fields.path ?? "/" + id, source, ...(fields.data.length && { data: fields.data }) }],
    entryPageId: id,
    shellSource: "",
  };
};
const blockHeader = 'Component(id: "test/usage", name: "usage", kind: Kind.section, description: "Golden case")';
for (const item of constructors) {
  if (!item.usage) continue;
  const usage = item.usage.trim();
  if (/^Page\(/.test(usage)) {
    record("usage-" + slug(item.name), usagePage("usage", usage));
    continue;
  }
  if (/^Component\(/.test(usage) && usage.includes("\n\n")) {
    record("usage-" + slug(item.name), { name: "usage", source: usage });
    continue;
  }
  if (/^(usingServer|usingClient)\(/.test(usage)) {
    record("usage-" + slug(item.name), usagePage("usage", 'Page(name: "Usage", route: Route(path: "/usage/$store/$id/$dish"))\n\n' + usage + '\n\nBuild(\n  Text(child: "x")\n)\n'));
    continue;
  }
  if (/^(Options|State|Parts|Variants)\(/.test(usage)) {
    const build = usage.startsWith("Variants(") ? "" : '\n\nBuild(\n  Text(child: "x")\n)';
    record("usage-" + slug(item.name), { name: "usage", source: blockHeader + "\n\n" + usage + build + "\n" });
    continue;
  }
  if (item.name === "Component") continue;
  const build =
    item.group === "Actions"
      ? `Button(label: "Go", onTap: ${item.usage})`
      : /^[A-Z]/.test(item.usage.trim())
        ? item.usage
        : `Text(child: ${item.usage})`;
  record("usage-" + slug(item.name), single("usage", build, 'states: [StringState(name: "quantity", default: "1"), BoolState(name: "open", default: false)],'));
}
for (const item of functions)
  record("usage-fn-" + slug(item.name), single("usage", `Column(children: [${/^[A-Z]/.test(item.usage) ? item.usage : `Text(child: ${item.usage})`}])`));

// Every Duet example in the editor docs.
const { readdirSync, readFileSync } = await import("node:fs");
for (const file of readdirSync("docs/studio-editor").filter((name) => name.endsWith(".md"))) {
  const blocks = [...readFileSync(join("docs/studio-editor", file), "utf8").matchAll(/```cdsl\r?\n([\s\S]*?)```/g)];
  blocks.forEach((match, index) =>
    record(`docs-${slug(file.replace(/\.md$/, ""))}-${index}`, { name: file, source: match[1] }),
  );
}

console.log(`Exported registry, bindings, runtime and ${count} golden cases to ${out}`);

// The Flutter importer duet import flutter runs.
await import("./export-flutter-import.mjs");
