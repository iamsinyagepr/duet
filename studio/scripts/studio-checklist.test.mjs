import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { pageRequirements } = loadStudioModule("pageChecklist");
const { storefrontTemplate } = loadStudioModule("storefrontTemplate");
const { analyzeSource } = loadStudioModule("languageService");
const { insertWidget } = loadStudioModule("sourceEdits");
const { parseSource } = loadStudioModule("parser");
const { migrateImports } = loadStudioModule("migrateImports");

const plain = (value) => JSON.parse(JSON.stringify(value));
const page = (build) => `Component(
  dsl: 1, id: "test/page", name: "Page", kind: Kind.section, description: "Checklist",
  variants: [Variant(id: "default", label: "Default", build: ${build})],
)
`;
const missing = (results) => plain(results).filter((item) => !item.met).map((item) => item.id);

test("every storefront starter page already meets its requirements", () => {
  const { pages, componentSources } = storefrontTemplate;
  let checked = 0;
  for (const item of pages) {
    const results = pageRequirements(item, item.source, componentSources);
    assert.ok(results.length > 0, item.id + " has a rule");
    assert.deepEqual(missing(results), [], item.id);
    checked += results.length;
  }
  assert.equal(checked, pages.length);
});

test("a product page without add to cart is flagged, and the fix compiles", () => {
  const source = page('Column(gap: Space.md, children: [Text(child: "Burger")])');
  const results = plain(pageRequirements({ id: "product", path: "/product/$productId" }, source));
  assert.deepEqual(missing(results), ["add-to-cart"]);
  // Insert the suggested snippet into the page's Column and check it.
  const column = parseSource(source).root.args.variants.items[0].args.build;
  const fixed = insertWidget(source, { from: column.from, to: column.to }, "inside", results[0].snippet, {
    components: new Map(),
  }, "children").source;
  assert.deepEqual(
    plain(analyzeSource(fixed).diagnostics.filter((issue) => issue.severity === "error")),
    [],
  );
  assert.deepEqual(missing(pageRequirements({ id: "product", path: "/product/$productId" }, fixed)), []);
});

test("each rule's suggested snippet is valid Duet on its page", () => {
  const pages = [
    ["product", "/product/$productId"],
    ["menu", "/"],
    ["cart", "/cart"],
    ["checkout", "/checkout"],
    ["orders", "/orders"],
    ["tracking", "/orders/$orderId"],
    ["account", "/account"],
    ["addresses", "/addresses"],
    ["reset-password", "/reset-password"],
    ["location", "/select-location"],
    ["stores", "/select-store"],
  ];
  for (const [id, path] of pages) {
    const results = plain(pageRequirements({ id, path }, page("Column(children: [])")));
    assert.equal(results.length, 1, id);
    // As Studio adds it: what it reads imported (migrateImports.ts).
    const source = migrateImports(page(`Column(children: [${results[0].snippet}])`));
    const problems = plain(analyzeSource(source).diagnostics.filter((issue) => issue.severity === "error"));
    assert.deepEqual(problems, [], id + ": " + results[0].snippet);
    assert.deepEqual(missing(pageRequirements({ id, path }, source)), [], id + " is met by its own fix");
  }
});

test("a requirement can be met inside a project component", () => {
  const buy = page('Button(label: "Buy", onTap: AddConfiguredProduct(quantity: 1))');
  const wrapper = page("BuyRow()");
  const source = page("Column(children: [Wrapper()])");
  const results = plain(
    pageRequirements({ id: "product", path: "/product/$productId" }, source, { Wrapper: wrapper, BuyRow: buy }),
  );
  assert.equal(results[0].met, true);
  assert.equal(results[0].via, "Wrapper");
});

test("navigation counts: Navigate to checkout, Route.product, a path string", () => {
  const cart = page('Button(label: "Pay", onTap: Navigate(to: Route.checkout))');
  assert.deepEqual(missing(pageRequirements({ id: "cart", path: "/cart" }, cart)), []);
  const cartByPath = page('Button(label: "Pay", onTap: Navigate(to: "/checkout"))');
  assert.deepEqual(missing(pageRequirements({ id: "basket", path: "/cart" }, cartByPath)), []);
  const elsewhere = page('Button(label: "Home", onTap: Navigate(to: Route.menu))');
  assert.deepEqual(missing(pageRequirements({ id: "cart", path: "/cart" }, elsewhere)), ["checkout"]);
  const menu = page('Button(label: "Open", onTap: Navigate(to: Route.product(id: "burger")))');
  assert.deepEqual(missing(pageRequirements({ id: "menu", path: "/" }, menu)), []);
});

test("pages without a known role have no requirements", () => {
  assert.deepEqual(plain(pageRequirements({ id: "about", path: "/about" }, page('Text(child: "Hi")'))), []);
});
