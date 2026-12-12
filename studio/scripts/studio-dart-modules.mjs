import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { buildSync } from "esbuild";

// Run the actual TypeScript compiler in Node, without a browser or production-only test hooks.
const cache = new Map();
export function loadStudioModule(file) {
  const path = resolve(
    "src/lib/studio",
    file.endsWith(".ts") ? file : file + ".ts",
  );
  if (cache.has(path)) return cache.get(path).exports;
  const module = { exports: {} };
  cache.set(path, module);
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
    // Vite's build settings, which CommonJS can't read through import.meta: the defaults a plain build has.
    .replace(/import\.meta\.env/g, "__viteEnv");
  runInNewContext(
    code,
    {
      __viteEnv: { BASE_URL: "/", DEV: false, PROD: true, MODE: "test" },
      exports: module.exports,
      module,
      TextEncoder,
      URL,
      // Timers, for modules that schedule work (lib/studio/previewQueue).
      setTimeout,
      clearTimeout,
      // Ids, for modules that make them (types.makeId).
      crypto: globalThis.crypto,
      require: (name) => (/^[.\/]/.test(name) ? loadStudioModule(resolve(dirname(path), name)) : loadPackage(name)),
    },
    { filename: path },
  );
  return module.exports;
}

// A package the sources import (@material/material-color-utilities): bundled once, as CommonJS.
const packages = new Map();
function loadPackage(name) {
  if (packages.has(name)) return packages.get(name).exports;
  const module = { exports: {} };
  packages.set(name, module);
  const code = buildSync({
    stdin: { contents: `module.exports = require(${JSON.stringify(name)});`, resolveDir: resolve("."), loader: "js" },
    bundle: true,
    format: "cjs",
    platform: "node",
    write: false,
    logLevel: "silent",
  }).outputFiles[0].text;
  runInNewContext(code, { module, exports: module.exports, Math, Number, Array, Object }, { filename: name });
  return module.exports;
}

export function cdslExamples(path) {
  return [
    ...readFileSync(path, "utf8").matchAll(/```cdsl\r?\n([\s\S]*?)```/g),
  ].map((match) => match[1]);
}
export function dartCorpusProjects() {
  const { STUDIO_EXAMPLES } = loadStudioModule("exampleSources");
  const { componentSource, editableWidgets } =
    loadStudioModule("componentSources");
  const { ensureEditableComponentSources } =
    loadStudioModule("componentMigration");
  // As Studio opens them: every source importing what it reads
  // (migrateImports.ts), a project with pages with its pages' data synced.
  const { withImports, migrateProjectImports } = loadStudioModule("migrateImports");
  const opened = (project) => (project.pages ? withImports(project) : migrateProjectImports(project));
  return [
    ...STUDIO_EXAMPLES.map((example) => ({
      id: example.id,
      project: ensureEditableComponentSources(example),
    })),
    ...editableWidgets.map((name) => ({
      id: "widget-" + name.toLowerCase(),
      project: { source: componentSource(name) },
    })),
    // Every Flutter Text/TextStyle and Container/BoxDecoration property the
    // language supports, including a state-driven shadow and legacy forms.
    { id: "styling-text-box", project: { source: STYLING_TEXT_BOX } },
    // Upskale's catalogue: its store templates, and the component corpus.
    ...loadStudioModule("catalog").catalog.map((item) => ({
      id: item.id.replace(/^market:/, "market-"),
      project: item.example,
    })),
    // Pages as Pages (pageModel.ts): the storefront template's pages turned
    // into Pages, their route, data and SEO in their source; and a component
    // passed a page's data through a typed DataOption.
    { id: "pages-storefront", project: loadStudioModule("pageSource").ensurePageFields(loadStudioModule("storefrontTemplate").storefrontTemplate) },
    { id: "pages-data-option", project: DATA_OPTION_PROJECT },
    // The same in the block form (DUET.md): read into the same tree.
    { id: "blocks-storefront", project: inBlocks(loadStudioModule("pageSource").ensurePageFields(loadStudioModule("storefrontTemplate").storefrontTemplate)) },
    { id: "blocks-data-option", project: inBlocks(DATA_OPTION_PROJECT) },
    // The signed-in customer's own, asked for by the app with their session.
    { id: "blocks-signed-in", project: SIGNED_IN_PROJECT },
    // Search params: declared on a route, read by its data with defaults,
    // passed by a Navigate; and SEO kept out of the sitemap and the index.
    { id: "blocks-search", project: loadStudioModule("pageSource").ensurePageFields(SEARCH_PROJECT) },
    ...editableWidgets.slice(0, 6).map((name) => ({
      id: "blocks-widget-" + name.toLowerCase(),
      project: { source: loadStudioModule("blockSource").toBlockSource(componentSource(name)) },
    })),
  ].map(({ id, project }) => ({ id, project: opened(project) }));
}

/** A project with every source in the block form. */
function inBlocks(project) {
  const { toBlockSource } = loadStudioModule("blockSource");
  const next = structuredClone(project);
  if (next.source) next.source = toBlockSource(next.source);
  for (const page of next.pages ?? []) page.source = toBlockSource(page.source);
  if (next.shellSource) next.shellSource = toBlockSource(next.shellSource);
  for (const name of Object.keys(next.componentSources ?? {})) next.componentSources[name] = toBlockSource(next.componentSources[name]);
  return next;
}

const SEARCH_PROJECT = {
  pages: [
    {
      id: "home",
      name: "Home",
      path: "/",
      source: `Page(name: "Home", route: Route(path: "/"), seo: Seo(title: "Find a kitchen", sitemap: true))

State(
  city: String(default: "Johannesburg"),
)

Build(
  Button(label: "Stores in \${state.city}", onTap: Navigate(to: "/stores", search: Search(city: state.city, page: 2)))
)
`,
    },
    {
      id: "stores",
      name: "Stores",
      path: "/stores",
      source: `Page(name: "Stores", route: Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1), open: Bool())), seo: Seo(title: "Stores", sitemap: false))

usingServer(
  stores<Store[]>(src: Tenant.stores(city: query.city, limit: query.page)),
)

Build(
  Text(child: "\${stores.length} stores")
)
`,
    },
    {
      id: "hidden",
      name: "Hidden",
      path: "/hidden",
      source: `Page(name: "Hidden", route: Route(path: "/hidden"), seo: Seo(title: "Hidden", index: false))

Build(
  Text(child: "Not for search engines")
)
`,
    },
  ],
  entryPageId: "home",
  shellSource: "",
};

// A page of the signed-in customer's: their orders and who they are, client only.
const SIGNED_IN_PROJECT = {
  pages: [
    {
      id: "orders",
      name: "Orders",
      path: "/orders",
      data: [
        { name: "orders", source: "tenant", resource: "history", params: [{ name: "limit", from: "value", value: "20" }], fetch: "client", select: "data", type: "Order[]" },
        { name: "me", source: "tenant", resource: "me", fetch: "client" },
      ],
      source: `Page(name: "Orders", route: Route(path: "/orders"))

usingClient(
  orders<Order[]>(src: Tenant.history(limit: 20)),
  me<Me>(src: Tenant.me()),
)

Build(
  Column(gap: Space.md, children: [
    Text(child: "Hi \${me.display_name}"),
    Text(child: "\${orders.length} orders"),
  ])
)
`,
    },
  ],
  entryPageId: "orders",
  shellSource: "",
};

// A page passing its Data to a component's DataOptions: typed, required, a list.
const DATA_OPTION_PROJECT = {
  pages: [
    {
      id: "dish",
      name: "Dish",
      path: "/dishes/$dish",
      data: [{ name: "dish", source: "tenant", resource: "product", params: [{ name: "id", from: "route", value: "dish" }] }],
      source: `Page(
  name: "Dish",
  route: Route(path: "/dishes/$dish"),
  data: [Data(name: "dish", from: Tenant.product(id: route.dish))],
  states: [NumberState(name: "quantity", default: 1)],
  build: Column(gap: Space.md, children: [
    DishCard(product: dish, title: "Today's pick"),
    Text(child: "Quantity: \${state.quantity}"),
  ]),
)
`,
    },
  ],
  entryPageId: "dish",
  shellSource: "",
  componentSources: {
    DishCard: `Component(
  dsl: 1, id: "corpus/dish-card", name: "DishCard", kind: Kind.section,
  description: "A dish, passed in.",
  options: [
    DataOption(name: "product", type: Product, required: true),
    DataOption(name: "categories", type: Category, list: true),
    StringOption(name: "title", label: "Title", maxLength: 40, default: "Dish"),
  ],
  variants: [Variant(id: "default", label: "Default", build: Column(gap: Space.sm, children: [
    Text(child: options.title, size: FontSize.sm),
    Text(child: options.product.name, weight: FontWeight.bold),
    Text(child: formatMoney(options.product.display_price_cents)),
  ]))],
)
`,
  },
};
const STYLING_TEXT_BOX = `Component(dsl: 1, id: "corpus/styling", name: "Styling", kind: Kind.section,
  description: "Flutter Text and Container properties",
  states: [BoolState(name: "raised", default: false)],
  variants: [Variant(id: "default", label: "Default", build: Column(gap: Space.md, children: [
    Text(child: "Styled text", size: FontSize.lg, weight: FontWeight.bold, maxLines: 1, align: TextAlign.justify,
      fontStyle: FontStyle.italic, letterSpacing: 1.5, wordSpacing: 4, lineHeight: 1.4, background: Color.surface,
      decoration: TextDecoration.underline, decorationColor: Color.primary, decorationStyle: TextDecorationStyle.wavy,
      decorationThickness: 2, fontFamily: "Inter", shadow: Shadow.sm, overflow: TextOverflow.ellipsis,
      softWrap: false, textDirection: TextDirection.ltr, semanticsLabel: "Styled"),
    Text(child: "Legacy align", align: Align.center, strike: true),
    Box(padding: Space.md, margin: Insets(x: 8, y: 4), alignment: Anchor.center,
      gradient: Gradient(from: Color.primary, to: Color.surface, begin: Anchor.left, end: Anchor.right),
      radius: Radius.md, border: Border(width: 1), shadow: state.raised ? Shadow.lg : Shadow.sm,
      minWidth: 40, maxHeight: 400, rotate: 3, scale: 1.02, opacity: 0.9, id: "card",
      child: Text(child: "Box")),
    Box(shape: BoxShape.circle, radius: Radius.full, background: Color.primary, width: 48, height: 48,
      onTap: Toggle(state: "raised"), ariaLabel: "Raise", child: Text(child: "+"))
  ]))],
)`;
export function dartFixtureProject() {
  const callbacks = cdslExamples(
    "docs/studio-editor/CALLBACK_PROPS_EXAMPLE.md",
  );
  const variants = cdslExamples("docs/studio-editor/VARIANTS_EXAMPLE.md");
  return {
    source: callbacks[2],
    componentSources: {
      MenuToggle: callbacks[0],
      MenuHeader: callbacks[1],
      VariantCard: variants[0],
      SearchInput: `Component(dsl: 1, id: "example/search-input", name: "Search input", kind: Kind.section,
        description: "Input callback", options: [ActionOption(name: "onSearch")],
        variants: [Variant(id: "default", label: "Default", build:
          SearchField(label: "Search", onChanged: options.onSearch))])`,
    },
    pages: [
      { id: "menu", name: "Menu", path: "/", source: callbacks[2] },
      {
        id: "variants",
        name: "Variants",
        path: "/variants",
        source: variants[1],
      },
      {
        id: "search",
        name: "Search",
        path: "/search",
        source: `Component(
        dsl: 1, id: "example/search", name: "Search", kind: Kind.section, description: "Callback field",
        states: [StringState(name: "query", default: "")],
        variants: [Variant(id: "default", label: "Default", build: Scaffold(body:
          Column(children: [
            SearchInput(onSearch: SetState(state: "query", value: input.value)),
            Text(child: "Query: \${state.query}"),
            TextField(state: "query", label: "Controlled query"),
            Button(label: "Reset", onTap: SetState(state: "query", value: "")),
          ])
        ))],
      )`,
      },
      {
        id: "motion",
        name: "Motion",
        path: "/motion",
        source: `Component(
        dsl: 1, id: "example/motion", name: "Motion", kind: Kind.section, description: "Entrance animations",
        variants: [Variant(id: "default", label: "Default", build: Column(gap: Space.sm, children: [
          Animate(child: Text(child: "Fades in")),
          Animate(effect: Effect.slideUp, duration: 300, delay: 120, curve: Curve.easeOut, distance: 32, child: Text(child: "Slides up")),
          Animate(effect: Effect.slideDown, curve: Curve.linear, child: Text(child: "Slides down")),
          Animate(effect: Effect.slideLeft, curve: Curve.ease, child: Text(child: "Slides left")),
          Animate(effect: Effect.slideRight, curve: Curve.easeIn, child: Text(child: "Slides right")),
          Animate(effect: Effect.scale, curve: Curve.easeInOut, child: Text(child: "Scales")),
          Animate(effect: Effect.pop, curve: Curve.easeOutBack, child: Box(padding: Space.md, background: Color.primary, radius: Radius.md, child: Text(child: "Pops"))),
          ForEach(items: [1, 2, 3], as: "n", indexAs: "i", child: Animate(effect: Effect.slideUp, delay: i * 60, child: Text(child: "Item \${n}"))),
        ]))],
      )`,
      },
      {
        id: "layout",
        name: "Layout",
        path: "/layout",
        source: `Component(
        dsl: 1, id: "example/layout", name: "Layout", kind: Kind.section, description: "Layout and scope",
        states: [StringState(name: "chosen", default: "none")],
        options: [ColorOption(name: "accent", default: "#123456", allowCustom: true)],
        parts: [Part(name: "heading", build: Text(child: "Layout", role: TextRole.heading))],
        variants: [Variant(id: "default", label: "Default", build: Scaffold(body: ScrollView(child:
          Column(gap: Space.sm, padding: Insets(x: Space.md, top: Space.sm), children: [
            Use(part: "heading"),
            Box(background: options.accent, border: Border(width: 1, color: Color.border), radius: Radius.md,
              padding: Space.sm, child: Text(child: "Styled", size: FontSize.lg, weight: FontWeight.semibold, color: Color.primaryInk)),
            Row(mainAxisSize: MainAxisSize.max, children: [Expanded(child: Text(child: "Expanded")),
              Flexible(fit: FlexFit.loose, child: Text(child: "Flexible")), Spacer(flex: 1)]),
            Wrap(spacing: Space.sm, runSpacing: Space.xs, alignment: WrapAlignment.start,
              children: [Text(child: "Wrap one"), Text(child: "Wrap two")]),
            SizedBox(height: 80, child: Stack(alignment: Anchor.center, children: [
              Box(height: 80, background: Color.surface),
              Positioned(top: 4, left: 4, child: If(condition: true, then: Text(child: "Overlay"))),
            ])),
            Flex(direction: Axis.vertical, children: [Text(child: "Flex")]),
            Divider(thickness: 1, color: Color.border),
            Icon(name: MaterialIcons.check, size: Size.sm),
            Text(child: "Literal $value"),
            ForEach(items: items, as: "item", indexAs: "position", child:
              Button(label: item.label, onTap: SetState(state: "chosen", value: item.label)),
              empty: Text(child: "No choices")),
            Text(child: "Chosen: \${state.chosen}"),
            If(condition: isMobile(), then: Text(child: "Mobile only")),
          ])
        )))],
      )`,
      },
    ],
    entryPageId: "menu",
  };
}
