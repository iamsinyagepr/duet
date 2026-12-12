import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { catalog, storeTemplateCatalog, componentCorpus } = loadStudioModule("catalog");
const { STORE_TEMPLATES } = loadStudioModule("templates");
const { analyzeSource, analyzeComponents } = loadStudioModule("languageService");
const { compileDartProject } = loadStudioModule("dartCompiler");
const { componentReferences } = loadStudioModule("projectComponents");
const { withProjectConfig } = loadStudioModule("projectConfig");

const plain = (value) => JSON.parse(JSON.stringify(value));
const errors = (diagnostics) => plain(diagnostics.filter((issue) => issue.severity === "error"));

test("the catalogue is well populated: store templates, and components for the compilers", () => {
  const counts = {};
  for (const item of catalog) counts[item.category] = (counts[item.category] ?? 0) + 1;
  assert.ok(catalog.length >= 110, "the compilers' corpus stays large: " + catalog.length);
  for (const category of ["Buttons", "Text", "Cards", "Navigation", "Forms", "Commerce", "Marketing", "Store templates"])
    assert.ok((counts[category] ?? 0) >= 5, category + ": " + counts[category]);
  assert.equal(new Set(catalog.map((item) => item.id)).size, catalog.length, "unique ids");
  // Templates and components are apart: New project offers the templates only.
  assert.ok(storeTemplateCatalog.every((item) => item.category === "Store templates" && item.example.type === "template"));
  assert.ok(componentCorpus.every((item) => item.example.type === "component"));
  // Studio's templates are the catalogue's, every one (premium is a storefront's plan).
  assert.deepEqual(plain(STORE_TEMPLATES.map((t) => t.id)), plain(storeTemplateCatalog.map((item) => item.id)));
  assert.ok(STORE_TEMPLATES.every((t) => t.creator === "Upskale"));
  assert.ok(STORE_TEMPLATES.some((t) => t.premium) && STORE_TEMPLATES.some((t) => !t.premium));
});

test("storefront components use the SDK's widgets and actions", () => {
  const source = (id) => catalog.find((item) => item.id === "market:" + id).example.source;
  assert.match(source("product-grid"), /AddToCart\(product: p, quantity: 1\)/);
  assert.match(source("recent-orders"), /Navigate\(to: Route\.order\(id: o\.id\)\)/);
  assert.match(source("checkout-button"), /disabled: cart\.count == 0/);
  assert.match(source("account-menu"), /SignOut\(\)/);
});

test("every component and store page is valid Duet", () => {
  for (const item of catalog) {
    const example = item.example;
    if (example.pages) {
      const components = componentReferences(example.componentSources);
      withProjectConfig(example.config, () => {
        for (const [name, analysis] of Object.entries(analyzeComponents(example.componentSources)))
          assert.deepEqual(errors(analysis.diagnostics), [], `${item.id} component ${name}`);
        for (const page of example.pages)
          assert.deepEqual(errors(analyzeSource(page.source, components).diagnostics), [], `${item.id} page ${page.id}`);
      });
    } else assert.deepEqual(errors(analyzeSource(example.source).diagnostics), [], item.id);
  }
});

test("every catalogue item compiles to Flutter", () => {
  for (const item of catalog) {
    const out = compileDartProject(item.example);
    assert.equal(out.success, true, item.id + ": " + JSON.stringify(plain(out.diagnostics).slice(0, 2)));
  }
});

test("the interactive ones keep their behaviour", () => {
  const source = (id) => catalog.find((item) => item.id === "market:" + id).example.source;
  assert.match(source("quantity-stepper"), /state\.quantity > 1 \? state\.quantity - 1 : 1/, "never below one");
  assert.match(source("add-to-cart-quantity"), /AddConfiguredProduct\(quantity: state\.quantity\)/);
  assert.match(source("fulfilment-toggle"), /SetState\(state: "method", value: "delivery"\)/);
  assert.match(source("fulfilment-toggle"), /SetState\(state: "method", value: "collection"\)/);
  assert.match(source("tip-selector"), /SetTip\(percent: 15\)/, "the checkout tip, not a local one");
  assert.match(source("rating-input"), /SubmitReview\(foodRating: state\.rating\)/);
  assert.match(source("order-notes"), /SetCheckout\(field: "delivery_instructions", value: input\.value\)/);
  assert.match(source("place-order-button"), /PlaceOrder\(fulfilment: checkout\.fulfilment\)/);
  assert.match(source("review-prompt"), /SubmitReview\(foodRating: state\.food, deliveryRating: state\.delivery\)/);
  assert.match(source("rating-input"), /SetState\(state: "rating", value: 5\)/);
});

test("store templates follow the storefront SDK's flow, and only that", () => {
  const { storefrontTemplate } = loadStudioModule("storefrontTemplate");
  const reference = plain(storefrontTemplate.pages.map((page) => [page.id, page.path]));
  const templates = catalog.filter((item) => item.category === "Store templates");
  assert.ok(templates.length >= 5);
  for (const item of templates) {
    const pages = plain(item.example.pages.map((page) => [page.id, page.path]));
    assert.deepEqual([...pages].sort(), [...reference].sort(), item.id + " has the storefront's pages and routes");
    assert.equal(item.example.entryPageId, "location", item.id + " starts by finding the customer");
    // Only its own header and bottom navigation: no components for features
    // the SDK doesn't have.
    const own = Object.keys(item.example.componentSources);
    assert.ok(own.length === 1 || own.length === 2, item.id);
    const nav = own.find((name) => /Tabs$/.test(name));
    // Every page is a screen: header in the app bar, a scrolling body, and
    // the bottom navigation on the tab pages only.
    for (const page of item.example.pages) {
      assert.match(page.source, /Scaffold\(\s*appBar: \w+Header\(\),\s*body: ScrollView\(/, `${item.id} ${page.id} is a Scaffold`);
      const tab = ["menu", "cart", "orders", "account"].includes(page.id);
      // On a phone; a desktop window has the header's links instead.
      const bar = new RegExp(`bottomNavigationBar: (?:If\\(condition: isDesktop\\(\\), then: Empty\\(\\), else: )?${nav}\\(\\)`);
      assert.equal(Boolean(nav) && bar.test(page.source), Boolean(nav) && tab, `${item.id} ${page.id}'s bottom navigation`);
    }
    const all = item.example.pages.map((page) => page.source).join("\n");
    // Each draws every part itself, on the storefront's data and actions:
    // no ready-made storefront block anywhere.
    for (const part of ["UseMyLocation", "SearchPlaces", "ChoosePlace", "ChooseCity", "SearchStores", "ChooseStore", "OpenProduct", "AddToCart", "ToggleOption", "AddConfiguredProduct", "ChangeCartLine", "RemoveCartLine", "PlaceOrder", "SetTip", "OpenOrder", "CancelOrder", "RemoveAddress", "SaveAddress", "ResetPassword"])
      assert.ok(all.includes(part + "("), `${item.id} uses ${part}`);
    // What it reads, imported (DUET.md, Data): the client's places, cities,
    // stores, choices and cart, and the tenant's orders and addresses.
    for (const data of ["location.places", "location.cities|cities", "stores.results", "choices.groups", "cart.lines", "orders", "addresses"])
      assert.ok(data.split("|").some((name) => all.includes(`items: ${name},`)), `${item.id} lists ${data} itself`);
    assert.doesNotMatch(all, /\b(LocationPicker|StorePicker|StoreMenu|ProductOptionGroups|CartLines|OrderCards|OrderProgress|AddressCards|SelectLocation|SelectStore|ProductDetails|CartPage|CheckoutPage|OrderHistory|OrderTracking|AccountPanel|AddressBook|PasswordReset)\(/, item.id + " uses no ready-made storefront block");
    for (const field of ["name", "phone", "address", "instructions", "payment", "notes", "email", "password"])
      assert.ok(all.includes(`name: "${field}"`), `${item.id}'s checkout has ${field}`);
    // Tips are the SDK's (SetTip); nothing else it doesn't have.
    assert.doesNotMatch(all, /\b(slot|loyalty|stamps|promo|coupon|schedule)\b/i, item.id + " invents nothing");
  }
  // Lists that grow with the business's data (its categories, its cities)
  // scroll sideways, so a long one never pushes the page down.
  const scrollsSideways = (source, list) => {
    const before = source.slice(0, source.indexOf(`items: ${list},`));
    return before.lastIndexOf("ScrollView(direction: Axis.horizontal") > Math.max(before.lastIndexOf("Wrap("), before.lastIndexOf("Grid("));
  };
  for (const item of templates)
    for (const page of item.example.pages)
      for (const list of ["menu.categories", "location.cities", "cities"])
        if (page.source.includes(`items: ${list},`))
          assert.ok(scrollsSideways(page.source, list), `${item.id} ${page.id}: ${list} scroll sideways`);
  // And no two templates share a page layout.
  for (const id of ["location", "stores", "product", "cart", "checkout", "orders", "tracking", "account", "addresses", "reset-password"]) {
    const layouts = templates.map((item) => item.example.pages.find((page) => page.id === id).source.replace(/id: "[^"]*"/, ""));
    assert.equal(new Set(layouts).size, layouts.length, `every template lays out its ${id} page its own way`);
  }
});

test("no text is joined to data with +, which is null in Flutter", () => {
  // Flutter's runtime only joins two strings (or adds two numbers); "a" + 1
  // is null there though the preview shows "a1". Templates ("${x}") work in both.
  const data = String.raw`(?:state|options|store|cart)\.\w+|cartCount|cartTotal`;
  const mixed = new RegExp(String.raw`"\s*\+\s*(?:${data})|(?:${data})\s*\+\s*"`);
  for (const item of catalog) {
    const sources = item.example.pages
      ? [...item.example.pages.map((page) => page.source), ...Object.values(item.example.componentSources)]
      : [item.example.source];
    for (const source of sources) assert.doesNotMatch(source, mixed, item.id);
  }
});

test("card previews take turns: one builds at a time, the next after the last has drawn", async () => {
  const { requestPreviewTurn, releasePreviewTurn, waitingPreviews } = loadStudioModule("previewQueue");
  const started = [];
  const wait = () => new Promise((resolve) => setTimeout(resolve, 40));
  requestPreviewTurn(() => started.push("a"));
  const cancelB = requestPreviewTurn(() => started.push("b"));
  requestPreviewTurn(() => started.push("c"));
  await wait();
  assert.deepEqual(started, ["a"], "one at a time");
  cancelB();
  assert.equal(waitingPreviews(), 1, "a card that leaves gives up its place");
  releasePreviewTurn();
  await wait();
  assert.deepEqual(started, ["a", "c"]);
  releasePreviewTurn();
  await wait();
  assert.equal(waitingPreviews(), 0);
});
