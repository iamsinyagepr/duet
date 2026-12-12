import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { readPageFields, ensurePageFields, syncPage, asPageSource, withPageField, pageFieldRange } = loadStudioModule("pageSource");
const { storeTemplateCatalog } = loadStudioModule("catalog");
const { storefrontTemplate } = loadStudioModule("storefrontTemplate");
const { analyzeSource, analyzeComponents } = loadStudioModule("languageService");
const { componentReferences } = loadStudioModule("projectComponents");
const { importScope } = loadStudioModule("pageData");
const { withProjectConfig } = loadStudioModule("projectConfig");
const { compileDartProject } = loadStudioModule("dartCompiler");

const plain = (value) => JSON.parse(JSON.stringify(value ?? null));
const errors = (analysis) => plain(analysis.diagnostics.filter((d) => d.severity === "error").map((d) => d.message));

const page = (fields, build = "Text(child: dish.name)") => `Page(
  name: "Dish",
${fields}
  build: ${build},
)
`;

test("a Page's route, data and SEO read as the page's path, data and SEO", () => {
  const fields = readPageFields(
    page(`  route: Route(path: "/dishes/$dish"),
  data: [
    Data(name: "dish", from: Tenant.product(id: route.dish)),
    Data(name: "store", from: Tenant.store(store: dish.store_id)),
    Data(name: "menu", from: Tenant.menu(store: site.store)),
    Data(name: "weather", select: "data", from: Http(url: "https://api.example.com/w?city={city}&n={n}", secret: "WEATHER_KEY", header: "X-Key",
      params: [Param(name: "city", value: query.city), Param(name: "n", value: 3)])),
  ],
  seo: Seo(title: "\${dish.name} | \${store.name}", description: dish.description, schema: Schema.product(of: dish)),`),
  );
  assert.deepEqual(plain(fields.problems), []);
  assert.equal(fields.path, "/dishes/$dish");
  assert.deepEqual(plain(fields.data), [
    { name: "dish", source: "tenant", resource: "product", params: [{ name: "id", from: "route", value: "dish" }] },
    { name: "store", source: "tenant", resource: "store", params: [{ name: "store", from: "import", value: "dish.store_id" }] },
    { name: "menu", source: "tenant", resource: "menu", params: [{ name: "store", from: "store" }] },
    {
      name: "weather",
      source: "external",
      url: "https://api.example.com/w?city={city}&n={n}",
      secret: "WEATHER_KEY",
      secretHeader: "X-Key",
      params: [{ name: "city", from: "query", value: "city" }, { name: "n", from: "value", value: "3" }],
      select: "data",
    },
  ]);
  assert.deepEqual(plain(fields.seo), { title: '"${dish.name} | ${store.name}"', description: "dish.description", schema: "Product", subject: "dish" });
});

test("a Page checks cleanly; a Component can't have a page's fields", () => {
  const ok = page(`  route: Route(path: "/dishes/$dish"),\n  data: [Data(name: "dish", from: Tenant.product(id: route.dish))],\n  states: [NumberState(name: "quantity", default: 1)],`);
  assert.deepEqual(errors(analyzeSource(ok)), []);
  const analysis = analyzeSource(ok);
  assert.equal(analysis.variants.length, 1, "its build, as one variant");
  assert.equal(analysis.kind, "page");
  assert.ok(errors(analyzeSource(ok.replace("Text(child: dish.name)", "Text(child: plate.name)"))).some((m) => /Unknown data scope: plate/.test(m)));
  // Pages have no variants, options, dsl…
  assert.ok(errors(analyzeSource(ok.replace('name: "Dish",', 'name: "Dish", options: [],'))).some((m) => /Unknown parameter options on Page/.test(m)));
  // …and a component has no route: what it fetches itself takes its values from its options, never a page's route.
  const component = `Component(dsl: 1, id: "a/b", name: "B", kind: Kind.section, description: "b",
  data: [Data(name: "dish", from: Tenant.product(id: route.dish))],
  variants: [Variant(id: "default", label: "Default", build: Text(child: "x"))])`;
  assert.ok(errors(analyzeSource(component)).some((m) => /dish\.id needs a value it can be fetched with: options\.x/.test(m)));
  const fromOptions = component.replace("route.dish", "options.dish");
  assert.deepEqual(errors(analyzeSource(fromOptions)), [], "a component may fetch with its options");
  const own = component.replace('Data(name: "dish", from: Tenant.product(id: route.dish))', 'Data(name: "cart", from: Client.cart(), fetch: "client", type: Cart)');
  assert.deepEqual(errors(analyzeSource(own)), [], "a component may import the cart");
});

test("mistakes are said where they are, and leave the page's last good settings", () => {
  const source = page(`  route: Route(path: "/dishes/$dish"),
  data: [
    Data(name: "dish", from: Tenant.product(id: route.dish)),
    Data(name: "other", from: Tenant.nothing()),
    Data(name: "x", from: Tenant.store(store: state.store)),
  ],`);
  const messages = readPageFields(source).problems.map((problem) => problem.message);
  assert.ok(messages.some((m) => /There's no Tenant\.nothing/.test(m)), messages.join(" | "));
  assert.ok(messages.some((m) => /x\.store needs a value it can be fetched with/.test(m)), messages.join(" | "));
  assert.ok(readPageFields(page(`  route: Route(path: "/d/$dish"),\n  data: [Data(name: "dish", from: Tenant.product(id: route.nope))],`)).problems.some((p) => /\$nope/.test(p.message)));
  const before = { id: "dish", name: "Dish", path: "/old", source, data: [{ name: "kept", source: "tenant", resource: "cuisines" }] };
  assert.equal(syncPage(before), before);
  assert.ok(errors(analyzeSource(source)).some((m) => /Tenant\.nothing/.test(m)));
});

test("DataOption: typed data a component is passed", () => {
  const card = `Component(dsl: 1, id: "a/card", name: "Card", kind: Kind.section, description: "c",
  options: [DataOption(name: "product", type: Product, required: true), DataOption(name: "items", type: Category, list: true)],
  variants: [Variant(id: "default", label: "Default", build: Text(child: options.product.name))])`;
  assert.deepEqual(errors(analyzeSource(card)), []);
  assert.ok(errors(analyzeSource(card.replace("options.product.name", "options.product.nope"))).some((m) => /Unknown field: options\.product\.nope/.test(m)));
  assert.ok(errors(analyzeSource(card.replace("type: Product", "type: Nothing"))).some((m) => /type is one of the API's data types/.test(m)));
  const components = componentReferences({ Card: card });
  assert.equal(components.get("Card").parameters.product, "Product");
  assert.deepEqual(plain(components.get("Card").required), ["product"]);
  // Placed on a page: passed the page's data; leaving it out is an error.
  const placed = page(`  route: Route(path: "/d/$dish"),\n  data: [Data(name: "dish", from: Tenant.product(id: route.dish))],`, "Card(product: dish)");
  assert.deepEqual(errors(analyzeSource(placed, components)), []);
  assert.ok(errors(analyzeSource(placed.replace("Card(product: dish)", "Card()"), components)).some((m) => /Card requires product/.test(m)));
});

test("the Route, Data and SEO buttons add a field to start from", () => {
  const p = { id: "x", name: "X", path: "/x", source: page(`  route: Route(path: "/x"),`, 'Text(child: "x")') };
  const withData = withPageField(p, "data");
  assert.ok(pageFieldRange(withData, "data"));
  assert.deepEqual(errors(analyzeSource(withData)), []);
  const withSeo = withPageField({ ...p, source: withData }, "seo");
  assert.ok(pageFieldRange(withSeo, "seo"));
});

test("every template's pages become Pages that read, check and compile the same", () => {
  const projects = [
    { id: "storefront", ...storefrontTemplate },
    ...storeTemplateCatalog.slice(0, 6).map((item) => ({ id: item.id, ...item.example })),
  ];
  let converted = 0;
  for (const project of projects) {
    const after = ensurePageFields(project);
    const components = componentReferences(project.componentSources);
    for (const original of project.pages ?? []) {
      const migrated = after.pages.find((p) => p.id === original.id);
      const label = project.id + " " + original.id;
      assert.match(migrated.source, /^Page\(/, label + " is a Page");
      converted++;
      assert.equal(migrated.path, original.path, label + " path");
      // The same data; its blocks also say what each is read as (type).
      const untyped = (data) => plain(data)?.map(({ type, ...rest }) => rest) ?? null;
      assert.deepEqual(untyped(migrated.data), untyped(original.data), label + " data");
      assert.deepEqual(plain(migrated.seo), plain(original.seo), label + " seo");
      assert.deepEqual(plain(readPageFields(migrated.source).problems), [], label + " reads cleanly");
      withProjectConfig(project.config, () => {
        const was = errors(analyzeSource(original.source, components, undefined, importScope(original.data)));
        const now = errors(analyzeSource(migrated.source, components));
        assert.deepEqual(now, was, label + " diagnostics");
      });
      assert.equal(asPageSource(migrated), migrated.source, label + " converting twice changes nothing");
    }
    // The Flutter app it compiles to is the same, page for page.
    const before = compileDartProject(project);
    const now = compileDartProject(after);
    assert.equal(now.success, before.success, project.id + " compiles");
    const code = (out) => Object.fromEntries((out.files ?? []).map((file) => [file.path, file.source]));
    const was = code(before), is = code(now);
    assert.deepEqual(Object.keys(is).sort(), Object.keys(was).sort(), project.id + " files");
    for (const path of Object.keys(was)) assert.equal(is[path], was[path], project.id + " " + path);
    if (project.componentSources) analyzeComponents(project.componentSources);
  }
  assert.ok(converted > 50);
});

test("Data's fetch: server by default, client when it says so, nothing else", () => {
  const { dataText } = loadStudioModule("pageSource");
  const source = page(`  route: Route(path: "/dishes/$dish"),
  data: [
    Data(name: "dish", from: Tenant.product(id: route.dish), fetch: "server"),
    Data(name: "store", from: Tenant.store(store: dish.store_id), fetch: "client"),
  ],`);
  const fields = readPageFields(source);
  assert.deepEqual(plain(fields.problems), []);
  // Server is the default, so it isn't written down.
  assert.equal(fields.data[0].fetch, undefined);
  assert.equal(fields.data[1].fetch, "client");
  assert.deepEqual(errors(analyzeSource(source)), []);
  // Written back as it was read.
  assert.match(dataText(fields.data[1]), /fetch: "client"\)$/);
  assert.doesNotMatch(dataText(fields.data[0]), /fetch/);
  const wrong = readPageFields(page(`  route: Route(path: "/d/$dish"),\n  data: [Data(name: "dish", from: Tenant.product(id: route.dish), fetch: "later")],`));
  assert.ok(wrong.problems.some((p) => /fetch is "server"/.test(p.message)), JSON.stringify(plain(wrong.problems)));
});

test("the signed-in customer's data: client only, and typed", () => {
  const client = `Page(name: "Orders", route: Route(path: "/orders"))

usingClient(
  orders<Order[]>(src: Tenant.history(limit: 20)),
  me<Me>(src: Tenant.me()),
  addresses<Address[]>(src: Tenant.addresses()),
)

Build(
  Text(child: "\${me.display_name}: \${orders.length} orders, \${addresses.length} addresses")
)
`;
  const fields = readPageFields(client);
  assert.deepEqual(plain(fields.problems), []);
  assert.deepEqual(plain(fields.data.map((item) => [item.resource, item.fetch, item.type ?? null])), [
    ["history", "client", "Order[]"],
    ["me", "client", null],
    ["addresses", "client", "Address[]"],
  ]);
  assert.deepEqual(errors(analyzeSource(client)), []);
  // On the server: said where it's written, and why.
  const server = client.replace("usingClient(", "usingServer(");
  const problems = readPageFields(server).problems.map((problem) => problem.message);
  assert.ok(problems.some((m) => /signed-in customer's \(Tenant\.history\).*usingClient/.test(m)), problems.join(" | "));
});

test("a route's search params, read by its data with their defaults; SEO's sitemap and index", () => {
  const source = `Page(name: "Stores", route: Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1), open: Bool())), seo: Seo(title: "Stores", sitemap: false, index: true))

usingServer(
  stores<Store[]>(src: Tenant.stores(city: query.city, limit: query.page)),
)

Build(
  Text(child: "\${stores.length} stores")
)
`;
  const fields = readPageFields(source);
  assert.deepEqual(plain(fields.problems), []);
  assert.deepEqual(plain(fields.search), [
    { name: "city", type: "String", default: "" },
    { name: "page", type: "Number", default: 1 },
    { name: "open", type: "Bool" },
  ]);
  assert.deepEqual(plain(fields.data[0].params), [
    { name: "city", from: "query", value: "city", fallback: "" },
    { name: "limit", from: "query", value: "page", fallback: "1" },
  ]);
  assert.equal(fields.seo.sitemap, false);
  assert.equal(fields.seo.index, true);
  assert.deepEqual(errors(analyzeSource(source)), []);
  // The page keeps them.
  const { syncPage } = loadStudioModule("pageSource");
  assert.deepEqual(plain(syncPage({ id: "stores", name: "Stores", path: "/stores", source }).search), plain(fields.search));

  const problems = (text) => readPageFields(text).problems.map((problem) => problem.message);
  assert.ok(problems(source.replace("city: query.city", "city: query.town")).some((m) => /query\.town, which isn't one of the route's search params/.test(m)));
  assert.ok(problems(source.replace('city: String(default: "")', "city: Text(child: 1)")).some((m) => /city is String\(default: …\)/.test(m)));
  assert.ok(problems(source.replace("page: Number(default: 1)", 'page: Number(default: "one")')).some((m) => /page's default is a number/.test(m)));
  assert.ok(problems(source.replace("sitemap: false", 'sitemap: "no"')).some((m) => /sitemap is true or false/.test(m)));
  const many = `Page(name: "Dish", route: Route(path: "/dishes/$dish"), seo: Seo(title: "Dish", sitemap: true))\n\nBuild(\n  Text(child: "x")\n)\n`;
  assert.ok(problems(many).some((m) => /has \$params, so it's at many addresses/.test(m)), problems(many).join(" | "));
});

test("Navigate's info card shows the search params of the page it opens", () => {
  // Just what the card uses of a document.
  const element = (tag) => ({ tag, textContent: "", className: "", children: [], append(child) { this.children.push(child); } });
  const doc = { createElement: element };
  const text = (node) => (node ? [node.textContent, ...node.children.map(text)].filter(Boolean).join(" ") : "");
  {
    const { navigateSearchCard } = loadStudioModule("navigateCard");
    const { parseSource: parse } = loadStudioModule("parser");
    const pages = [
      { id: "home", name: "Home", path: "/" },
      { id: "stores", name: "Stores", path: "/stores", search: [{ name: "city", type: "String", default: "" }, { name: "page", type: "Number", default: 1 }] },
    ];
    const navigate = (call) => parse(`Component(value: ${call})`).root.args.value;
    const card = text(navigateSearchCard(navigate('Navigate(to: "/stores", search: Search(city: "Joburg", town: "x"))'), pages, doc));
    assert.match(card, /Search params of Stores \(\/stores\)/);
    assert.match(card, /city String "" Yes/);
    assert.match(card, /page Number 1 No/);
    assert.match(card, /Not Stores's: town/);
    // Somewhere without search params says so; nowhere yet lists every page's.
    assert.match(text(navigateSearchCard(navigate('Navigate(to: "/")'), pages, doc)), /Home declares none/);
    assert.match(text(navigateSearchCard(navigate("Navigate(to: state.where)"), pages, doc)), /\/stores: city \(String\), page \(Number\)/);
  }
});
