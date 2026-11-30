import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { catalog } = loadStudioModule("catalog");
const { templateTexts, applyTextOverrides } = loadStudioModule("templateTexts");
const { analyzeSource, analyzeComponents } = loadStudioModule("languageService");
const { componentReferences } = loadStudioModule("projectComponents");

const bean = catalog.find((item) => item.id === "market:bean-and-bloom").example;
const texts = (example) => templateTexts(example).map((entry) => entry.text);
const errors = (example) => {
  const registry = componentReferences(example.componentSources);
  return [
    ...(example.pages ?? []).flatMap((page) => analyzeSource(page.source, registry).diagnostics),
    ...Object.values(analyzeComponents(example.componentSources)).flatMap((analysis) => analysis.diagnostics),
  ].filter((issue) => issue.severity === "error");
};

test("a template's readable texts are offered, once each, with where they are", () => {
  const all = templateTexts(bean);
  const found = all.map((entry) => entry.text);
  for (const text of ["Use my current location", "Finding you...", "Save my details for next time", "Place order", "Add to order", "Menu"])
    assert.ok(found.includes(text), text);
  assert.equal(new Set(found).size, found.length, "each text once");
  assert.ok(all.find((entry) => entry.text === "Place order").where.includes("Checkout"));
  // Live data stays part of the design; names and routes aren't words.
  assert.ok(!found.some((text) => text.includes("${")), "no text with live data");
  assert.ok(!found.includes("checkout") && !found.includes("address"), "form field names aren't offered");
});

test("overrides change the words and nothing else, everywhere they appear", () => {
  const changed = applyTextOverrides(bean, { "Place order": "Send it to the kitchen", "Add to order": "Pop it in" });
  assert.deepEqual(errors(changed), [], "still compiles");
  const after = texts(changed);
  assert.ok(after.includes("Send it to the kitchen") && after.includes("Pop it in"));
  assert.ok(!after.includes("Place order") && !after.includes("Add to order"));
  // The rest of the source is byte for byte the same.
  const page = (example) => example.pages.find((p) => p.id === "checkout").source;
  assert.equal(page(changed).replace('"Send it to the kitchen"', '"Place order"'), page(bean));
  // The total beside "Add to order" is still the live total.
  assert.ok(changed.pages.find((p) => p.id === "product").source.includes('${"Pop it in"} · ${formatMoney('));
});

test("any text a business writes stays text: quotes, dollars and backslashes", () => {
  const tricky = 'Say "hi" ${cartTotal} \\ for $5';
  const changed = applyTextOverrides(bean, { "Place order": tricky });
  assert.deepEqual(errors(changed), []);
  assert.ok(texts(changed).includes(tricky), "read back exactly, not interpolated");
});

test("every store template's texts can be found and replaced", () => {
  for (const item of catalog.filter((entry) => entry.category === "Store templates")) {
    const all = texts(item.example);
    assert.ok(all.length > 30, `${item.id} offers its texts (${all.length})`);
    const overrides = Object.fromEntries(all.map((text) => [text, text + " ·"]));
    assert.deepEqual(errors(applyTextOverrides(item.example, overrides)), [], `${item.id} with every text changed`);
  }
});

const { templateColors, applyColorOverrides, DEFAULT_COLORS } = loadStudioModule("templateColors");

test("a template's colours are offered with the design's values, the defaults filling the rest", () => {
  const colors = templateColors(bean);
  const byName = Object.fromEntries(colors.map((color) => [color.name, color.value]));
  for (const [name, value] of Object.entries(bean.config.colors)) assert.equal(byName[name], value.toLowerCase(), name);
  assert.equal(byName.danger, (bean.config.colors.danger ?? DEFAULT_COLORS.danger).toLowerCase());
  assert.equal(colors[0].label, "Brand");
});

test("the defaults are the colours a built app paints when a role isn't set", async () => {
  const { readFile } = await import("node:fs/promises");
  const runtime = await readFile(new URL("../src/lib/studio/dartRuntime.ts", import.meta.url), "utf8");
  const block = runtime.slice(runtime.indexOf("const studioDefaultColors"), runtime.indexOf("const studioDarkDefaultColors"));
  for (const [name, hex] of Object.entries(DEFAULT_COLORS))
    assert.ok(block.includes(`'${name}': Color(0xff${hex.slice(1)})`), name);
});

test("a business's colours repaint the palette and nothing else", () => {
  const painted = applyColorOverrides(bean, { primary: "#123456", surface: "red", text: "#ABCDEF" });
  assert.equal(painted.config.colors.primary, "#123456");
  assert.equal(painted.config.colors.text, "#ABCDEF");
  assert.equal(painted.config.colors.surface, bean.config.colors.surface, "an invalid colour is ignored");
  assert.equal(painted.source, bean.source);
  assert.deepEqual(painted.pages, bean.pages, "the layout stays as it is");
  assert.equal(applyColorOverrides(bean, {}), bean);
  const dark = { ...bean, config: { ...bean.config, themeMode: "system", darkColors: { background: "#000000" } } };
  const both = applyColorOverrides(dark, { primary: "#123456", background: "#ffffff" });
  assert.equal(JSON.stringify(both.config.darkColors), JSON.stringify({ background: "#000000", primary: "#123456" }), "only accents carry into dark");
});
