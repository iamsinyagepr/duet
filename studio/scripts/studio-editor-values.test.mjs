import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule, dartFixtureProject } from "./studio-dart-modules.mjs";

const { analyzeSource } = loadStudioModule("languageService");
const { compileDartProject } = loadStudioModule("dartCompiler");
const { ICON_CATALOG } = loadStudioModule("iconCatalog");
const { iconNames } = loadStudioModule("projectConfig");

const page = (build) => `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  variants: [Variant(id: "default", label: "Default", build: ${build})])`;
const errors = (text) => analyzeSource(text).diagnostics.filter((issue) => issue.severity === "error").map((issue) => issue.message);
const dartOf = (build) => {
  const project = dartFixtureProject();
  project.pages = [{ id: "home", name: "Home", path: "/", source: page(build) }];
  project.source = project.pages[0].source;
  project.entryPageId = "home";
  const result = compileDartProject(project);
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  return result.files.map((file) => file.source).join("\n");
};

test("a gradient runs through its via colours, linear, radial or sweep", () => {
  const radial = 'Box(gradient: Gradient(from: Color.primary, via: [Color.surface, Color.text], to: Color.danger, style: GradientStyle.radial), child: Text(child: "x"))';
  assert.equal(errors(page(radial)).join("; "), "");
  assert.match(dartOf(radial), /RadialGradient\(\s*colors: \[(\s*studioPaint\(.*\),){4}\s*\]/);
  const plain = 'Box(gradient: Gradient(from: Color.primary, to: Color.surface), child: Text(child: "x"))';
  assert.match(dartOf(plain), /LinearGradient\(\s*colors: \[(\s*studioPaint\(.*\),?){2}\s*\],\s*begin: Alignment.topCenter/);
});

test("every icon name has a glyph in every library, and compiles", () => {
  assert.equal(iconNames.join(), ICON_CATALOG.map((entry) => entry.name).join());
  assert.equal(new Set(iconNames).size, iconNames.length, "names are unique");
  for (const entry of ICON_CATALOG) for (const glyph of Object.values(entry.dart)) assert.match(glyph, /^\w+\.\w+$/);
  const dart = dartOf('Row(children: [Icon(name: Icons.delivery), Icon(name: FeatherIcons.warning), Icon(name: BootstrapIcons.cash)])');
  assert.match(dart, /Icons\.local_shipping/);
  assert.match(dart, /LucideIcons\.triangleAlert/);
  assert.match(dart, /BootstrapIcons\.cash/);
});
