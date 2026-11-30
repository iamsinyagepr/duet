import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule, dartCorpusProjects } from "./studio-dart-modules.mjs";

const { toBlockSource, isBlockSource } = loadStudioModule("blockSource");
const { parseSource, literalValue, lex } = loadStudioModule("parser");
const { formatSource } = loadStudioModule("formatter");
const { analyzeSource } = loadStudioModule("languageService");
const { readPageFields } = loadStudioModule("pageSource");
const { compileDartProject } = loadStudioModule("dartCompiler");
const { componentReferences } = loadStudioModule("projectComponents");

const plain = (value) => JSON.parse(JSON.stringify(value ?? null));
const messages = (source, components) =>
  plain(analyzeSource(source, components).diagnostics.map((d) => d.severity + ": " + d.message)).sort();

/** Every source of a project in the block form. */
function blocks(project) {
  const next = structuredClone(project);
  if (next.source) next.source = toBlockSource(next.source);
  for (const page of next.pages ?? []) page.source = toBlockSource(page.source);
  if (next.shellSource) next.shellSource = toBlockSource(next.shellSource);
  for (const name of Object.keys(next.componentSources ?? {})) next.componentSources[name] = toBlockSource(next.componentSources[name]);
  return next;
}

test("every corpus project reads, checks and compiles the same in the block form", () => {
  let converted = 0;
  for (const { id, project } of dartCorpusProjects()) {
    const after = blocks(project);
    const sources = [
      ...(project.source ? [[project.source, after.source]] : []),
      ...(project.pages ?? []).map((page, i) => [page.source, after.pages[i].source]),
      ...Object.keys(project.componentSources ?? {}).map((name) => [project.componentSources[name], after.componentSources[name]]),
    ];
    const components = componentReferences(project.componentSources ?? {});
    // Components read the same in blocks: what a placement may pass, and their variants.
    assert.deepEqual(plain([...componentReferences(after.componentSources ?? {})]), plain([...components]), id + " components");
    for (const [before, now] of sources) {
      if (before === now) continue;
      converted++;
      assert.ok(isBlockSource(now), id + ": not in blocks:\n" + now);
      assert.deepEqual(plain(parseSource(now).diagnostics), [], id + ":\n" + now);
      // The checker says the same of both (a page's data typed by its blocks
      // may only get stricter, never looser: compared below).
      assert.deepEqual(messages(now, components), messages(before, components), id + ":\n" + now);
      assert.equal(toBlockSource(now), now, id + ": converting twice changes it");
      // Formatting a block-form file moves whitespace only, and settles.
      const formatted = formatSource(now);
      assert.deepEqual(lex(formatted).map((t) => t.text), lex(now).map((t) => t.text), id + ": formatting changed a token");
      assert.equal(formatSource(formatted), formatted, id + ": formatting twice changes it");
    }
    for (const [i, page] of (project.pages ?? []).entries()) {
      const was = plain(readPageFields(page.source).data).map(({ type, ...rest }) => rest);
      const is = plain(readPageFields(after.pages[i].source).data).map(({ type, ...rest }) => rest);
      assert.deepEqual(is, was, id + " " + page.id + " data");
    }
    const code = (out) => Object.fromEntries((out.files ?? []).map((file) => [file.path, file.source]));
    const was = compileDartProject(project),
      is = compileDartProject(after);
    assert.equal(is.success, was.success, id);
    assert.deepEqual(Object.keys(code(is)).sort(), Object.keys(code(was)).sort(), id);
    for (const [path, source] of Object.entries(code(was))) assert.equal(code(is)[path], source, id + " " + path);
  }
  assert.ok(converted > 50, "converted only " + converted);
});

const edits = loadStudioModule("sourceEdits");
const { withPageField } = loadStudioModule("pageSource");
const reads = (source) => {
  const parsed = parseSource(source);
  assert.deepEqual(plain(parsed.diagnostics), [], source);
  return parsed.root;
};

test("Studio's edits write the block form into a file in blocks", () => {
  const page = `Page(name: "Menu", route: Route(path: "/"))

Build(
  Text(child: "Hi")
)
`;
  // A state where there's no State(...) yet: the block, before Build.
  let source = edits.addDeclaration(page, "states", 'StringState(name: "query", default: "")').source;
  assert.match(source, /\)\n\nState\(\n  query: String\(default: ""\),\n\)\n\nBuild\(/, source);
  // Another, in the block.
  source = edits.addDeclaration(source, "states", 'BoolState(name: "open", default: false)').source;
  assert.match(source, /State\(\n  query: String\(default: ""\),\n  open: Bool\(default: false\),\n\)/, source);
  let root = reads(source);
  assert.deepEqual(plain(root.args.states.items.map((s) => [s.name, literalValue(s.args.name)])), [["StringState", "query"], ["BoolState", "open"]]);
  // Renamed: the bare name, and its uses.
  source = source.replace('Text(child: "Hi")', "Text(child: state.query)");
  root = reads(source);
  const query = root.args.states.items[0];
  source = edits.renameDeclaration(source, { from: query.from, to: query.to }, "state", "search").source;
  assert.match(source, /  search: String\(default: ""\),/, source);
  assert.match(source, /Text\(child: state\.search\)/, source);
  reads(source);

  // The Route, SEO and Data buttons: the header's, and a usingServer block.
  const bare = { id: "menu", name: "Menu", path: "/", source: 'Page(name: "Menu")\n\nBuild(\n  Text(child: "Hi")\n)\n' };
  const routed = withPageField(bare, "route");
  assert.match(routed, /^Page\(name: "Menu", route: Route\(path: "\/"\)\)\n/, routed);
  const seo = withPageField({ ...bare, source: routed }, "seo");
  assert.match(seo, /route: Route\(path: "\/"\), seo: Seo\(title: ""\)\)/, seo);
  const data = withPageField({ ...bare, source: seo }, "data");
  assert.match(data, /\n\nusingServer\(\n\)\n\nBuild\(/, data);
  reads(data);

  // A component: an option, a header field, and variants from its Build.
  const component = `Component(id: "acme/card", name: "Card", kind: Kind.section, description: "A card.")

Build(
  Text(child: "Card")
)
`;
  let card = edits.addDeclaration(component, "options", 'StringOption(name: "title", label: "Title", maxLength: 40, default: "Hi")').source;
  assert.match(card, /\n\nOptions\(\n  title: String\(label: "Title", maxLength: 40, default: "Hi"\),\n\)\n\nBuild\(/, card);
  root = reads(card);
  card = edits.setArgument(card, { from: root.from, to: root.to }, "defaultVariant", '"default"').source;
  // In the header (one field a line, now that it's long), not in a block.
  assert.match(card, /^Component\([^)]*defaultVariant: "default"\n?\)\n\nOptions\(/, card);
  root = reads(card);
  const only = root.args.variants.items[0];
  card = edits.duplicateVariant(card, { from: only.from, to: only.to }, "Compact view").source;
  assert.match(card, /\n\nVariants\(\n  default: Variant\(label: "Default", Build\(Text\(child: "Card"\)\)\),\n  compactView: Variant\(label: "Compact view", Build\(/, card);
  assert.doesNotMatch(card, /\nBuild\(/, "the component's Build became its default variant");
  root = reads(card);
  assert.deepEqual(plain(root.args.variants.items.map((v) => literalValue(v.args.id))), ["default", "compactView"]);
  const second = root.args.variants.items[1];
  card = edits.duplicateVariant(card, { from: second.from, to: second.to }, "Compact view").source;
  root = reads(card);
  assert.deepEqual(plain(root.args.variants.items.map((v) => literalValue(v.args.id))), ["default", "compactView", "compactView2"]);
  assert.deepEqual(messages(card, new Map()).filter((m) => m.startsWith("error")), [], card);
});
