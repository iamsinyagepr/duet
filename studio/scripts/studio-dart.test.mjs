import test from "node:test";
import assert from "node:assert/strict";
import {
  loadStudioModule,
  dartFixtureProject,
  dartCorpusProjects,
} from "./studio-dart-modules.mjs";
const { compileDartProject } = loadStudioModule("dartCompiler");
const { dartLibArchive } = loadStudioModule("dartArchive");
const { defaultStudioConfig } = loadStudioModule("projectConfig");

test("Library download preserves every generated file, UTF-8 source and valid ZIP checksums", () => {
  const result = compileDartProject(dartFixtureProject());
  assert.equal(result.success, true);
  result.files.push({
    path: "lib/unicode.dart",
    source: "// café 🌍",
    mappings: [],
  });
  const zip = Buffer.from(dartLibArchive(result));
  const files = new Map();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(offset + 6), 0x800);
    assert.equal(zip.readUInt16LE(offset + 8), 0);
    const size = zip.readUInt32LE(offset + 18),
      nameLength = zip.readUInt16LE(offset + 26);
    const name = zip.toString("utf8", offset + 30, offset + 30 + nameLength);
    const data = zip.subarray(
      offset + 30 + nameLength,
      offset + 30 + nameLength + size,
    );
    files.set(name, data.toString("utf8"));
    offset += 30 + nameLength + size;
  }
  assert.deepEqual(
    files,
    new Map(result.files.map((file) => [file.path, file.source])),
  );
  const centralStart = offset;
  for (const file of result.files) {
    assert.equal(zip.readUInt32LE(offset), 0x02014b50);
    const local = zip.readUInt32LE(offset + 42);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    assert.equal(zip.readUInt32LE(offset + 16), zip.readUInt32LE(local + 14));
    const length = zip.readUInt16LE(offset + 28);
    assert.equal(
      zip.toString("utf8", offset + 46, offset + 46 + length),
      file.path,
    );
    offset += 46 + length;
  }
  assert.equal(zip.readUInt32LE(offset), 0x06054b50);
  assert.equal(zip.readUInt16LE(offset + 10), result.files.length);
  assert.equal(zip.readUInt32LE(offset + 16), centralStart);
  assert.equal(offset + 22, zip.length);
  const known = Buffer.from(
    dartLibArchive({
      success: true,
      files: [{ path: "lib/crc.dart", source: "123456789" }],
    }),
  );
  assert.equal(known.readUInt32LE(14), 0xcbf43926);
  for (const invalid of [
    { ...result, success: false },
    { ...result, files: [{ path: "../outside.dart", source: "" }] },
    { ...result, files: [result.files[0], result.files[0]] },
  ])
    assert.throws(() => dartLibArchive(invalid));
});

const component = (
  build,
  extra = "",
) => `Component(dsl: 1, id: "test/code", name: "Test code", kind: Kind.section,
  description: "Compiler check", ${extra} variants: [Variant(id: "default", label: "Default", build: ${build})])`;
const compile = (build, extra) =>
  compileDartProject({ source: component(build, extra) });
const generated = (result) =>
  result.files
    .filter((file) => file.documentId !== undefined)
    .map((file) => file.source)
    .join("\n");

test("Dart generation compiles parent-owned callbacks, all variants and input state without preview dependencies", () => {
  const project = dartFixtureProject();
  const before = JSON.stringify(project);
  const result = compileDartProject(project);
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  assert.equal(result.documents.length, 9);
  assert.equal(result.entryClass, "StudioPage1Menu");
  const dart = generated(result);
  for (const fragment of [
    "setState(()",
    // Stateless widgets read their fields directly, stateful ones via widget.
    "actions[",
    'case "compact"',
    'case "detailed"',
    'case "standard"',
    'case "alternate"',
    "MediaQuery.sizeOf(context).width >= 1024",
    "StudioTextInput(",
    // The Motion page: entrance animations, their curves, a staggered delay.
    'effect: "slideUp"',
    "curve: Curves.easeOutBack",
  ])
    assert.ok(dart.includes(fragment), fragment);
  assert.ok(!dart.includes("preview"));
  assert.ok(!dart.includes("@cdsl"));
  assert.equal(JSON.stringify(project), before);
  const withPreview = compileDartProject({
    ...project,
    preview: {
      variant: "alternate",
      device: "desktop",
      values: { title: "Unsaved preview override" },
    },
  });
  assert.equal(JSON.stringify(withPreview), JSON.stringify(result));
});

test("Dart generation preserves bindings, loop scope, parts, spacing and project token overrides", () => {
  const config = defaultStudioConfig();
  config.spacing.md = 12.5;
  config.colors.primary = "#123456";
  const source = component(
    `Column(gap: Space.md, children: [Use(part: "heading"),
    ForEach(items: items, as: "item", indexAs: "position", child:
      Box(background: Color.primary, radius: Radius.md, padding: Insets(x: Space.sm),
        border: Border(width: 1, color: Color.border), child: Text(child: item.label))),
    If(condition: isMobile(), then: Text(child: "Mobile")),
  ])`,
    'data: [Data(name: "store", from: Client.store(), fetch: "client", type: Store)], parts: [Part(name: "heading", build: Text(child: store.name))],',
  );
  const result = compileDartProject({ source, config });
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const file = result.files.find((file) => file.documentId === "");
  for (const fragment of [
    "12.5",
    "0xff123456",
    "studioAmbient(context, ",
    // The chosen store, imported from the client: read live.
    'studioClient(context, ',
    "for (var index",
    "EdgeInsets.fromLTRB",
    "Border.all(",
  ])
    assert.ok(file.source.includes(fragment), fragment);
  assert.ok(!file.source.includes("12.5.0"));
  for (const map of file.mappings) {
    assert.equal(map.documentId, "");
    assert.ok(map.from < map.to);
    assert.ok(map.generatedFrom < map.generatedTo);
    assert.ok(map.to <= source.length);
  }
  const box = file.mappings.find((map) =>
    source.slice(map.from, map.to).startsWith("Box("),
  );
  assert.ok(
    file.source
      .slice(box.generatedFrom, box.generatedTo)
      .trim()
      .startsWith("Container("),
  );
});

test("Dart strings escape interpolation, quotes, control characters and compiler marker text", () => {
  const text =
    'Literal $variable ${notAnExpression} "quoted" \\ slash\n// @cdsl 0 0 1\n\t';
  const source = component(
    `Text(child: ${JSON.stringify(text).replaceAll("${", "\\${")})`,
  );
  // Ordinary dollar signs also need escaping, independent of Duet interpolation.
  const result = compileDartProject({ source });
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  assert.ok(generated(result).includes("\\$variable"));
  assert.equal(
    result.files.find((file) => file.documentId === "").mappings.length,
    1,
  );
});

test("Registered constructs generate Dart and explicit runtime integrations instead of blocking every file", () => {
  for (const build of [
    'Grid(cols: 2, children: [Text(child: "One")])',
    'Box(shadow: Shadow.sm, child: Text(child: "Shadow"))',
    'Button(label: "Next", onTap: Navigate(to: Route.menu))',
    'Text(child: upper("name"))',
  ]) {
    const result = compile(build);
    assert.equal(result.success, true, JSON.stringify(result.diagnostics));
    assert.ok(result.files.some((file) => file.documentId === ""));
    assert.ok(
      result.diagnostics.every((issue) => issue.severity === "warning"),
    );
  }
});

test("Dart generation validates every document and rejects cycles and invalid project metadata", () => {
  for (const project of [
    { source: "Component(" },
    {
      source: component('Text(child: "OK")'),
      componentSources: { Broken: "Component(" },
    },
    {
      source: component("Loop()"),
      componentSources: { Loop: component("Loop()") },
    },
    { ...dartFixtureProject(), entryPageId: "missing" },
    { source: component('Text(child: "OK")'), pages: [] },
    {
      source: component('Text(child: "OK")'),
      componentSources: { "Bad name;": component('Text(child: "OK")') },
    },
    {
      ...dartFixtureProject(),
      pages: [dartFixtureProject().pages[0], dartFixtureProject().pages[0]],
    },
  ]) {
    const result = compileDartProject(project);
    assert.equal(result.success, false);
    assert.ok(result.diagnostics.some((issue) => issue.severity === "error"));
  }
});

test("Dart anchors use native Flutter alignment names, including edge centers", () => {
  const result = compile(
    "Column(children: [" +
      ["top", "bottom", "left", "right", "center", "topLeft"]
        .map(
          (anchor) =>
            `SizedBox(height: 20, child: Stack(alignment: Anchor.${anchor}, children: [Text(child: "Anchor")]))`,
        )
        .join(",") +
      "])",
  );
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  for (const name of [
    "topCenter",
    "bottomCenter",
    "centerLeft",
    "centerRight",
    "center",
    "topLeft",
  ])
    assert.ok(generated(result).includes("Alignment." + name), name);
  assert.ok(!generated(result).includes("Alignment.undefined"));
});

test("Actions lists retain forwarded callback references alongside local state updates", () => {
  const result = compile(
    'Button(label: "Run", onTap: Actions(actions: [options.onDone, SetState(state: "count", value: state.count + 1)]))',
    'options: [ActionOption(name: "onDone")], states: [NumberState(name: "count", default: 0)],',
  );
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const dart = generated(result);
  assert.ok(
    dart.indexOf('widget.actions["onDone"]') <
      dart.indexOf('localState["count"] ='),
  );
});

test("Every starter, expanded app page and editable component generates a separate Dart file", () => {
  for (const { id, project } of dartCorpusProjects()) {
    const result = compileDartProject(project);
    assert.equal(
      result.success,
      true,
      id + ": " + JSON.stringify(result.diagnostics),
    );
    assert.equal(
      result.files.filter((file) => file.documentId !== undefined).length,
      result.documents.length,
      id,
    );
    for (const document of result.documents) {
      const file = result.files.find((file) => file.path === document.path);
      assert.ok(file, document.path);
      assert.ok(file.source.includes("class " + document.className));
      assert.ok(!file.path.includes(".."));
    }
  }
});

test("A broken document preserves unrelated code and blocks only its dependents", () => {
  const result = compileDartProject({
    source: component("Good()"),
    componentSources: {
      Good: component('Text(child: "Available")'),
      Broken: "Component(",
      Dependent: component("Broken()"),
    },
  });
  assert.equal(result.success, false);
  assert.ok(result.files.some((file) => file.documentId === "component:Good"));
  assert.ok(result.files.some((file) => file.documentId === ""));
  assert.ok(
    !result.files.some((file) => file.documentId === "component:Broken"),
  );
  assert.ok(
    !result.files.some((file) => file.documentId === "component:Dependent"),
  );
});

test("Dart generation accepts a project's own Config tokens", () => {
  const config = defaultStudioConfig();
  config.colors.brand = "#ff4400";
  config.spacing.cardGap = 18;
  const source = component(
    `Column(gap: Space.cardGap, children: [Box(background: Color.brand, child: Text(child: "Custom"))])`,
  );
  const result = compileDartProject({ source, config });
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const dart = generated(result);
  assert.ok(dart.includes("0xffff4400"));
  assert.ok(dart.includes("18.0"));
  // Without the Config entry the same token is an unknown-token error.
  assert.equal(compileDartProject({ source }).success, false);
});

test("Generated Dart is formatted: no stray breaks, consistent indentation, 80 columns", () => {
  const result = compileDartProject(dartFixtureProject());
  assert.equal(result.success, true);
  for (const file of result.files.filter((file) => file.documentId !== undefined)) {
    const lines = file.source.split("\n");
    for (const line of lines) {
      assert.ok(!/^\s*[,;]\s*$/.test(line), `stray punctuation line in ${file.path}`);
      assert.ok(!/^\s*return\s*$/.test(line), `bare return in ${file.path}`);
      assert.equal(line.match(/^ */)[0].length % 2, 0, `odd indent in ${file.path}: ${line}`);
      // Long lines are allowed only when a long string, a comment or a loop or
      // condition header (kept whole) forces them.
      if (line.length > 80)
        assert.ok(
          /'[^']{20,}'|"[^"]{20,}"|\/\/|^\s*(for|if) \(/.test(line),
          `${file.path}: ${line}`,
        );
    }
    assert.ok(!file.source.includes("\n\n\n"), `blank-line runs in ${file.path}`);
  }
});

test("Formatting never turns a grouping parenthesis into a record", () => {
  const { formatDart } = loadStudioModule("dartFormat");
  const long = "someCondition(alpha, beta, gamma)";
  const source = `class A { Widget build() { return Text(studioText((${long} ? "A fairly long label" : "Another fairly long label"))); } }
var f = (event) => (${long} ? "A fairly long label here" : "Another fairly long label here");
var g = (() { return 1; })();`;
  const out = formatDart(source).source;
  // A trailing comma straight inside a grouping paren would make a record.
  assert.ok(!/"Another fairly long label( here)?",\s*\)/.test(out), out);
  assert.ok(out.includes('studioText(('), out);
  assert.ok(/\}\)\(\);/.test(out.replace(/\s+/g, "")) || out.includes("})();"), out);
  // Formatting is stable.
  assert.equal(formatDart(out).source, out);
});

test("Generated widgets contain only what they use", () => {
  // One variant, no state, options or bindings: a plain StatelessWidget.
  const plain = generated(compile('Text(child: "Hello")'));
  assert.ok(plain.includes("extends StatelessWidget"), plain);
  for (const unused of ["switch (", "variant", "localState", "options", "bindings", "actions", "StatefulWidget", "widget."])
    assert.ok(!plain.includes(unused), `${unused} in\n${plain}`);
  assert.ok(plain.includes('return Text('), plain);

  // Options with defaults are merged once, only because they are read.
  const withOptions = generated(
    compile('Text(child: options.title)', 'options: [StringOption(name: "title", default: "Hi", maxLength: 40)],'),
  );
  assert.ok(withOptions.includes("final Map<String, dynamic> options;"), withOptions);
  assert.ok(withOptions.includes('final optionValues = <String, dynamic>{"title": "Hi", ...options}'), withOptions);
  assert.ok(!withOptions.includes("bindings"), withOptions);

  // State makes it stateful; fields are then read through `widget.`.
  const stateful = generated(
    compile(
      'Button(label: "Add", onTap: SetState(state: "count", value: state.count + 1))',
      'states: [NumberState(name: "count", default: 0)],',
    ),
  );
  assert.ok(stateful.includes("extends StatefulWidget"), stateful);
  assert.ok(stateful.includes("localState"), stateful);
  assert.ok(!stateful.includes("switch ("), stateful);

  // More than one variant keeps the variant parameter and the switch.
  const variants = compileDartProject({
    source: `Component(dsl: 1, id: "test/v", name: "V", kind: Kind.section, description: "Variants",
      variants: [Variant(id: "a", label: "A", build: Text(child: "A")), Variant(id: "b", label: "B", build: Text(child: "B"))])`,
  });
  const multi = generated(variants);
  assert.ok(multi.includes("final String? variant;"), multi);
  assert.ok(multi.includes("switch (variant ?? "), multi);
});

test("A downloaded Flutter project has a pubspec, an app entry routing every page and the generated lib", () => {
  const { flutterProjectFiles, flutterProjectArchive, packageName } = loadStudioModule("flutterProject");
  const project = { ...dartFixtureProject(), name: "Sunday Kitchen" };
  const result = compileDartProject(project);
  const files = flutterProjectFiles(result, project);
  const byPath = new Map(files.map((file) => [file.path, file.source]));
  for (const path of ["pubspec.yaml", "README.md", ".gitignore", "lib/main.dart", "lib/studio_generated.dart"])
    assert.ok(byPath.has(path), path);
  assert.ok(byPath.get("pubspec.yaml").startsWith("name: sunday_kitchen\n"));
  const main = byPath.get("lib/main.dart");
  for (const document of result.documents.filter((doc) => !doc.documentId.startsWith("component:") && doc.documentId !== "shared-shell"))
    assert.ok(main.includes(`return const ${document.className}();`), document.className);
  assert.ok(!files.some((file) => /^(android|ios|web)\//.test(file.path)));
  const archive = flutterProjectArchive(result, project);
  assert.equal(archive.fileName, "sunday_kitchen.zip");
  assert.equal(Buffer.from(archive.bytes).readUInt32LE(0), 0x04034b50);
  // Package names are valid Dart identifiers whatever the project is called.
  assert.equal(packageName("  2 Café & Bar! "), "studio_2_cafe_bar");
  assert.equal(packageName("class"), "class_app");
  assert.equal(packageName("***"), "studio_app");
  // The local cart sits above every route until the app connects a platform.
  assert.ok(main.includes("builder: (context, child) => StudioStorefrontScope(child: child!),"), main);
});

test("A storefront app opens on Location, talks to the chosen instance and installs the storefront SDK", () => {
  const { flutterProjectFiles, storefrontSdk } = loadStudioModule("flutterProject");
  const page = (id) =>
    `Component(dsl: 1, id: "page/${id}", name: "${id}", kind: Kind.section, description: "Page", variants: [Variant(id: "default", label: "Default", build: Text(child: "${id}"))])`;
  const project = {
    name: "Shop",
    source: page("menu"),
    entryPageId: "menu",
    pages: [
      { id: "menu", name: "Menu", path: "/", source: page("menu") },
      { id: "location", name: "Location", path: "/select-location", source: page("location") },
    ],
  };
  const result = compileDartProject(project);
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const files = (input) => new Map(flutterProjectFiles(result, input).map((file) => [file.path, file.source]));
  const connected = files({ ...project, apiUrl: "https://shop.example.com" });
  const main = connected.get("lib/main.dart");
  // Location first, even though Menu is the entry page.
  assert.ok(main.includes('initialRoute: "/select-location",'), main);
  // The customer's session is kept on the device, securely, between starts.
  assert.ok(main.includes('Storefront.configure(apiBaseUrl: "https://shop.example.com", tokens: const StudioTokenStore());'), main);
  assert.ok(main.includes("import 'package:upskale_storefront/upskale_storefront.dart';"), main);
  assert.ok(main.includes("StudioStorefrontScope(child: child!)"), main);
  const pubspec = connected.get("pubspec.yaml");
  assert.ok(pubspec.includes(`  upskale_storefront:\n    git:\n      url: ${storefrontSdk.git}\n      ref: ${storefrontSdk.ref}\n`), pubspec);
  assert.match(pubspec, /\n  flutter_secure_storage: \^\d/);
  // Without an instance the app runs on sample data and never configures the SDK.
  const offline = files(project).get("lib/main.dart");
  assert.ok(!offline.includes("Storefront.configure"), offline);
  // The runtime draws the SDK's state; it no longer carries a cart of its own.
  const { dartRuntimeSource } = loadStudioModule("dartRuntime");
  assert.ok(dartRuntimeSource.includes("import 'package:upskale_storefront/upskale_storefront.dart';"));
  assert.ok(!dartRuntimeSource.includes("class StudioLocalStore"));
  assert.ok(dartRuntimeSource.includes("class StudioTokenStore implements StorefrontTokenStore"));
});

test("Icons use the preview's glyphs, and only libraries in use are imported and depended on", () => {
  const { flutterProjectFiles } = loadStudioModule("flutterProject");
  const icons = generated(
    compile('Row(children: [Icon(name: MaterialIcons.cart), Icon(name: FeatherIcons.home), Icon(name: BootstrapIcons.heart)])'),
  );
  for (const glyph of ["Icons.shopping_bag", "LucideIcons.house", "BootstrapIcons.heart_fill"])
    assert.ok(icons.includes(glyph), glyph + "\n" + icons);
  assert.ok(icons.includes("import 'package:lucide_icons_flutter/lucide_icons.dart';"), icons);
  assert.ok(icons.includes("import 'package:bootstrap_icons/bootstrap_icons.dart';"), icons);
  assert.ok(!icons.includes("studioPlatformIcon"), icons);
  const project = { ...dartFixtureProject(), name: "Plain" };
  const plain = flutterProjectFiles(compileDartProject(project), project);
  const pubspec = plain.find((file) => file.path === "pubspec.yaml").source;
  assert.ok(!pubspec.includes("lucide_icons_flutter") && !pubspec.includes("bootstrap_icons"), pubspec);
  // Icons follows the Config library.
  const configured = compileDartProject({
    source: `Component(dsl: 1, id: "test/i", name: "I", kind: Kind.section, description: "Icon", variants: [Variant(id: "default", label: "Default", build: Icon(name: Icons.cart))])`,
    config: { ...defaultStudioConfig(), iconLibrary: "bootstrap" },
  });
  assert.ok(generated(configured).includes("BootstrapIcons.bag_fill"), generated(configured));
  const withIcons = flutterProjectFiles(configured, { name: "Icons" });
  assert.ok(withIcons.find((file) => file.path === "pubspec.yaml").source.includes("  bootstrap_icons: ^1.13.2"));
});

test("Pages get the preview's 16px padding unless they lay out a Scaffold, and buttons use Radius.md", () => {
  const { flutterProjectFiles } = loadStudioModule("flutterProject");
  const page = (id, build) =>
    `Component(dsl: 1, id: "page/${id}", name: "${id}", kind: Kind.section, description: "Page", variants: [Variant(id: "default", label: "Default", build: ${build})])`;
  const project = {
    name: "Pad",
    source: page("plain", 'Text(child: "Hi")'),
    pages: [
      { id: "plain", name: "Plain", path: "/", source: page("plain", 'Text(child: "Hi")') },
      { id: "framed", name: "Framed", path: "/framed", source: page("framed", 'Scaffold(body: Text(child: "Hi"))') },
    ],
    config: { ...defaultStudioConfig(), radii: { md: 10 }, fontSizes: { md: 18 } },
  };
  const result = compileDartProject(project);
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const main = flutterProjectFiles(result, project).find((file) => file.path === "lib/main.dart").source;
  assert.ok(main.includes('const _padded = <String>{"plain"};'), main);
  assert.ok(main.includes("buttonRadius: 10, fontSize: 18, buttonFontSize: 18"), main);
});

test("Tap handlers are plain closures, declaring an event only when they read one", () => {
  const plain = generated(compile('Button(label: "Go", onTap: Navigate(to: Route.cart))'));
  assert.ok(/onPressed: \(\) \{\s*studioNavigate\(context, studioRoute\("cart"\)\);\s*\}/.test(plain), plain);
  assert.ok(!plain.includes("(<String, dynamic>{})"), plain);
  const forwarded = generated(
    compile('Button(label: "Done", onTap: options.onDone)', 'options: [ActionOption(name: "onDone")],'),
  );
  assert.ok(forwarded.includes("final event = <String, dynamic>{};"), forwarded);
  assert.ok(forwarded.includes('actions["onDone"]?.call(event);'), forwarded);
});

test("The runtime tolerates preview-style values and runs without a host platform", () => {
  const { dartRuntimeSource } = loadStudioModule("dartRuntime");
  // `isDesktop() && Insets(...)` is false on a phone: no padding, not a crash.
  assert.ok(dartRuntimeSource.includes("double studioNumber(dynamic value) => value is num ? value.toDouble() : 0;"));
  assert.ok(dartRuntimeSource.includes(": EdgeInsets.zero;"));
  // A fresh download renders integrations as placeholders until connected.
  assert.ok(dartRuntimeSource.includes("return const StudioStorefrontPlatform();"));
  assert.ok(!dartRuntimeSource.includes("throw UnsupportedError('Supply a StudioPlatform"));
  // Aspect ratios also lay out where nothing bounds them.
  const dart = generated(compile('Box(aspectRatio: 1, child: Text(child: "Square"))'));
  assert.ok(dart.includes("StudioAspectRatio("), dart);
});

const { constructors } = loadStudioModule("registry");
const { FLUTTER_PLACEHOLDERS } = loadStudioModule("flutterSupport");
const { analyzeSource } = loadStudioModule("languageService");
const { dartRuntimeSource } = loadStudioModule("dartRuntime");

test("Every widget is compiled, drawn by the runtime, or flagged as a Flutter placeholder", async () => {
  const { readFileSync } = await import("node:fs");
  const compiler = readFileSync("src/lib/studio/dartCompiler.ts", "utf8");
  const compiled = new Set([...compiler.matchAll(/case "([A-Z][A-Za-z]+)":/g)].map((match) => match[1]));
  const drawn = new Set([...dartRuntimeSource.matchAll(/case '([A-Z][A-Za-z]+)':/g)].map((match) => match[1]));
  // Declarations and values, not widgets drawn on their own.
  // A page's route, data and SEO (the Page group) are settings, not widgets.
  const notDrawn = new Set(["Structure", "Options", "Values", "Actions", "Page"]);
  const missing = constructors
    .filter((entry) => !notDrawn.has(entry.group))
    .map((entry) => entry.name)
    .filter((name) => !compiled.has(name) && !drawn.has(name) && !FLUTTER_PLACEHOLDERS.has(name));
  assert.equal(missing.join(", "), "", "each of these would be a grey placeholder in the app, unflagged");
  for (const name of FLUTTER_PLACEHOLDERS.keys())
    assert.ok(!compiled.has(name) && !drawn.has(name), `${name} is supported now: take it off FLUTTER_PLACEHOLDERS`);
  // Every action runs in the app: compiled, or run by the runtime.
  const actionsRun = new Set([...compiled, ...drawn]);
  const silent = constructors
    .filter((entry) => entry.group === "Actions" && !entry.name.includes("."))
    .map((entry) => entry.name)
    .filter((name) => !actionsRun.has(name));
  assert.equal(silent.join(", "), "", "these would only say 'coming soon' in the app");
});

test("Forms validate and reset, checkboxes keep their state, and the other gaps compile natively", () => {
  const result = compile(
    `Column(children: [
      Form(id: "signup", onSubmit: ShowMessage(message: "Sent"), child: Column(children: [
        TextField(name: "email", label: "Email", type: "email", required: true, minLength: 5),
        TextField(name: "age", label: "Age", type: "number", min: 18, max: 120),
        Checkbox(state: "agree", label: "I agree", required: true),
        SubmitButton(label: "Send"),
        ResetButton(label: "Clear"),
      ])),
      Button(label: "Send", onTap: SubmitForm(form: "signup")),
      Button(label: "Clear", onTap: ResetForm()),
      Layers(child: Text(child: "Base"), layers: [Layer(anchor: Anchor.bottomLeft, inset: Space.md, child: Text(child: "Over"))]),
      Carousel(itemWidth: 200, gap: Space.sm, showDots: true, children: [Text(child: "A"), Text(child: "B")]),
      Tabs(tabStyle: TabsStyle.pill, tabs: [Tab(label: "One", child: Text(child: "1"))]),
      Row(wrap: true, gap: Space.sm, children: [Text(child: "a")]),
      Spacer(size: Space.lg),
      Box(id: "faq", child: Text(child: "FAQ")),
      Button(label: "To FAQ", onTap: ScrollTo(id: "faq")),
    ])`,
    'states: [BoolState(name: "agree", default: false)],',
  );
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const code = generated(result).replace(/\s+/g, " ");
  assert.match(code, /StudioCheckbox\( controlled: true, value: localState\["agree"\]/);
  assert.match(code, /required: studioTruthy\(true\), minLength: studioInt\(5\)/);
  assert.match(code, /min: studioNumber\(18\), max: studioNumber\(120\)/);
  assert.match(code, /studioForm\(context, studioText\("signup"\)\)\?\.submit\(\);/);
  assert.match(code, /studioForm\(context, ''\)\?\.reset\(\);/);
  assert.match(code, /studioScrollTo\(studioText\("faq"\)\);/);
  assert.match(code, /StudioAnchor\(id: studioText\("faq"\)/);
  assert.match(code, /studioTruthy\(true\) \? Wrap\(/);
  assert.match(code, /SizedBox\.square\(dimension: /);
  for (const name of ["Layers", "Layer", "Carousel", "Tabs", "Tab", "ResetButton"])
    assert.ok(code.includes(`StudioPlatformWidget( name: "${name}"`), name);
  // Never a placeholder: the checkbox and the text fields are compiled.
  assert.doesNotMatch(code, /name: "(Checkbox|TextField)"/);
  // The runtime draws each of them, and runs the actions.
  for (const piece of ["class StudioLayers", "class StudioCarousel", "class StudioTabs", "class StudioCheckbox", "class StudioAnchor",
    "void studioScrollTo", "StudioFormState? studioForm", "String? studioValidate", "'ResetButton' => () => StudioForm.of(context)?.reset()"])
    assert.ok(dartRuntimeSource.includes(piece), piece);
  // The preview's messages, word for word.
  for (const message of ["' is required.'", "'Enter a number for '", "' must be at least '", "' needs at least '", "'Enter a valid email address.'", "'Enter an HTTP(S) URL.'"])
    assert.ok(dartRuntimeSource.includes(message), message);
});

test("Studio's checks say where a widget would be a placeholder in the Flutter app", () => {
  // None today; one listed is warned about wherever it's used.
  FLUTTER_PLACEHOLDERS.set("Badge", "for this test.");
  try {
    const analysis = analyzeSource(component('Badge(label: "New")'));
    const warning = analysis.diagnostics.find((issue) => issue.code === "flutter-placeholder");
    assert.ok(warning, JSON.stringify(analysis.diagnostics));
    assert.equal(warning.severity, "warning");
    assert.equal(warning.message, "Badge shows as a placeholder in the Flutter app: for this test.");
  } finally {
    FLUTTER_PLACEHOLDERS.delete("Badge");
  }
  assert.ok(!analyzeSource(component('Badge(label: "New")')).diagnostics.some((issue) => issue.code === "flutter-placeholder"));
});

test("Embed compiles the catalog's product card into the app, with the product it's given", () => {
  const result = compile('Embed(component: "core/product-card", product: options.product)', 'options: [DataOption(name: "product", type: Product)],');
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const card = result.documents.find((document) => document.documentId === "component:EmbeddedProductCard");
  assert.ok(card, "the card is one of the app's components");
  const code = generated(result).replace(/\s+/g, " ");
  // The card's product is its option, as a page passes it.
  const at = code.indexOf(card.className + "( bindings:");
  const call = code.slice(at, at + 160).replace(/\s+/g, "");
  assert.ok(call.startsWith(card.className + '(bindings:bindings,options:{"product":studioRead('), call);
  assert.doesNotMatch(code, /name: "Embed"/);
  // Nothing to embed, nothing added.
  assert.ok(!compile('Text(child: "Plain")').documents.some((document) => document.documentId === "component:EmbeddedProductCard"));
});

test("Lists of remote data get a loading outline of their item, unless the page has a skeleton of its own", () => {
  const list = 'Column(children: [ForEach(items: products, as: "p", child: Box(padding: Space.sm, onTap: OpenProduct(product: p), ariaLabel: p.name, child: Column(children: [Image(src: p.image_url, alt: p.name, aspectRatio: 1), Text(child: p.name, weight: FontWeight.bold), Button(label: "Add", onTap: AddToCart(product: p))])), empty: Text(child: "None")), ForEach(items: cart.lines, as: "line", child: Text(child: line.name))])';
  // A page importing the chosen store's products, and the cart.
  const menuPage = (build) => `Page(name: "Menu", route: Route(path: "/menu"))

usingClient(
  store<Store>(src: Client.store()),
  products<Product[]>(src: Tenant.products(store: store.id)),
  cart<Cart>(src: Client.cart()),
)

Build(
  ${build}
)
`;
  const result = compileDartProject({ source: menuPage(list) });
  assert.equal(result.success, true, JSON.stringify(result.diagnostics));
  const code = generated(result).replace(/\s+/g, " ");
  // Only the menu's list: the cart is local.
  assert.equal(code.match(/studioLoading\(context, bindings, "menu"\)/g)?.length, 1, code.slice(0, 600));
  assert.doesNotMatch(code, /studioLoading\(context, bindings, "(stores|orders)"\)/);
  // The menu's items are built as they scroll near; the cart's at once.
  assert.equal(code.match(/StudioLazyItem\(/g)?.length, 1);
  assert.ok(code.includes("StudioSkeletonGroup("));
  const tight = code.replace(/\s+/g, "");
  assert.ok(tight.includes("StudioSkeletonBlock(aspectRatio:studioNumber(1))"));
  assert.ok(tight.includes("StudioSkeletonText(widthFactor:0.7,lines:1)"));
  assert.ok(tight.includes("StudioSkeletonBlock(width:studioNumber(96),height:studioNumber(40)"));
  // The outline reads nothing of the missing item and taps nothing.
  const outline = code.slice(code.indexOf("StudioSkeletonGroup("), code.indexOf("StudioSkeletonGroup(") + 1500);
  assert.doesNotMatch(outline.slice(0, outline.indexOf("]; }")), /OpenProduct|AddToCart|'p'|"p"/);

  // A page with a skeleton of its own keeps it.
  const own = compileDartProject({
    source: menuPage(`Column(children: [MenuSkeleton(), ${list}])`),
    componentSources: { MenuSkeleton: component('Box(height: 40)').replace('"test/code", name: "Test code"', '"test/skeleton", name: "Menu skeleton"') },
  });
  assert.equal(own.success, true, JSON.stringify(own.diagnostics));
  assert.doesNotMatch(generated(own), /studioLoading\(/);
});

test("Page transitions: Config's default, a page's own, and none between pages sharing a bar", () => {
  const { enterTransition } = loadStudioModule("pageTransitions");
  const { validStudioConfig, defaultStudioConfig } = loadStudioModule("projectConfig");
  const { validAppFiles } = loadStudioModule("appFiles");
  const { flutterProjectFiles } = loadStudioModule("flutterProject");
  const withBar = 'Scaffold(appBar: Header(), body: Text(child: "x"))';
  const plain = 'Column(children: [])';
  assert.equal(enterTransition(undefined, undefined, { source: plain }), "platform");
  assert.equal(enterTransition("fade", { source: plain }, { source: plain }), "fade");
  assert.equal(enterTransition("fade", { source: withBar }, { source: withBar }), "none");
  assert.equal(enterTransition("fade", { source: withBar }, { source: withBar, transition: "slideUp" }), "slideUp");

  const config = { ...defaultStudioConfig(), pageTransition: "slideLeft" };
  assert.equal(validStudioConfig(config), true);
  assert.equal(validStudioConfig({ ...config, pageTransition: "spin" }), false);
  const page = { id: "main", name: "Main", path: "/", source: plain };
  assert.equal(validAppFiles({ pages: [{ ...page, transition: "fade" }], entryPageId: "main", shellSource: "" }), true);
  assert.equal(validAppFiles({ pages: [{ ...page, transition: "spin" }], entryPageId: "main", shellSource: "" }), false);

  // main.dart: unchanged without transitions; routed by them with.
  const result = compileDartProject(dartFixtureProject());
  const main = (project) =>
    flutterProjectFiles(result, project).find((file) => file.path === "lib/main.dart").source;
  const project = { ...dartFixtureProject(), name: "Check app" };
  assert.doesNotMatch(main(project), /_transitions|_transitionRoute/);
  const routed = main({
    ...project,
    config: { ...defaultStudioConfig(), pageTransition: "fade" },
    pages: project.pages?.map((item, index) => (index === 0 ? { ...item, transition: "slideUp" } : item)),
  });
  assert.match(routed, /const _transitions = <String, String>\{/);
  assert.match(routed, /return _transitionRoute\(settings, build, transition\);/);
});

test("Converting to Dart: the project's Flutter files, main.dart reading the instance from Studio's config, one way only", async () => {
  const { build } = await import("esbuild");
  const load = async (entry) =>
    import("data:text/javascript;base64," + Buffer.from((await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" })).outputFiles[0].text).toString("base64"));
  const mode = await load("src/lib/studio/dartMode.ts");
  const reducer = await load("src/lib/studio/workspaceReducer.ts");
  const { STUDIO_EXAMPLES } = await load("src/lib/studio/exampleSources.ts");
  const app = STUDIO_EXAMPLES.find((example) => example.pages?.length);
  const files = mode.dartProjectFrom({ ...app, name: app.name });
  assert.ok(files["lib/main.dart"] && files["pubspec.yaml"] && files["lib/studio_runtime.dart"]);
  assert.match(files["lib/main.dart"], /import 'upskale_config\.dart';/);
  assert.match(files["lib/main.dart"], /Storefront\.configure\(apiBaseUrl: upskaleApiUrl, storeId: upskaleStoreId,/);
  assert.ok(!files["lib/main.dart"].includes("upskale-config.invalid"));
  assert.equal(files[mode.DART_CONFIG_PATH], undefined, "the config is Studio's, written on each build");
  assert.equal(mode.dartProjectProblem(files), undefined);
  for (const bad of ["../x.dart", "android/build.gradle", "lib/.hidden.dart", mode.DART_CONFIG_PATH])
    assert.ok(mode.dartProjectProblem({ ...files, [bad]: "x" }), bad);
  // A project that doesn't build isn't converted.
  assert.throws(() => mode.dartProjectFrom({ name: "Broken", source: "Component(" }), /has to build to be converted/);

  // The reducer converts once, edits files, and never goes back.
  const draft = { ...app, id: "p", name: app.name, revisions: [], preview: { variant: "default" } };
  let state = { draft, dirty: false };
  state = reducer.workspaceReducer(state, { type: "convert-to-dart", files });
  assert.equal(state.draft.language, "dart");
  const again = reducer.workspaceReducer(state, { type: "convert-to-dart", files: { ...files, "lib/x.dart": "x" } });
  assert.equal(again, state, "converted twice");
  state = reducer.workspaceReducer(state, { type: "dart-file", path: "lib/widgets/banner.dart", source: "// mine" });
  assert.equal(state.draft.dartProject["lib/widgets/banner.dart"], "// mine");
  assert.equal(reducer.workspaceReducer(state, { type: "dart-file", path: "lib/main.dart", source: null }), state, "removed main.dart");
});

test("The Library in the app: each component's file and package only when a page draws it, the map's key for the build", () => {
  const { flutterProjectFiles } = loadStudioModule("flutterProject");
  const config = { ...defaultStudioConfig(), googleMapsKey: "AIzaSyTestKey_0123456789-abcdefgh" };
  const build = (body, withConfig = config) => {
    const source = `Page(name: "Home", build: ${body})`;
    const project = { name: "Lib", source, pages: [{ id: "home", name: "Home", path: "/", source }], entryPageId: "home", config: withConfig };
    const result = compileDartProject(project);
    assert.equal(result.success, true, JSON.stringify(result.diagnostics));
    return Object.fromEntries(flutterProjectFiles(result, project).map((file) => [file.path, file.source]));
  };
  const lottie = build('Lottie(src: "https://cdn.example.com/a.json", loop: false)');
  assert.match(lottie["lib/pages/home.dart"], /import '\.\.\/studio_library\/lottie\.dart';/);
  assert.match(lottie["lib/pages/home.dart"], /StudioLottie\(\s*src: studioText\("https:\/\/cdn\.example\.com\/a\.json"\),\s*loop: studioTruthy\(false\),?\s*\)/);
  assert.match(lottie["pubspec.yaml"], /\n  lottie: \^3\.3\.1\n/);
  assert.ok(!lottie["pubspec.yaml"].includes("google_maps_flutter") && !lottie["lib/studio_library/google_map.dart"] && !lottie["upskale_native.json"]);

  const map = build('GoogleMap(latitude: 1, longitude: 2, markers: [MapMarker(latitude: 1, longitude: 2, title: "Here")], onMarkerTap: ShowMessage(message: event.title))');
  assert.match(map["lib/pages/home.dart"], /StudioGoogleMap\(\s*configured: true,/);
  assert.match(map["pubspec.yaml"], /\n  google_maps_flutter: \^2\.12\.1\n/);
  assert.deepEqual(JSON.parse(map["upskale_native.json"]), { googleMapsKey: config.googleMapsKey });
  assert.match(map["README.md"], /## Google Maps/);
  // Without a key: still built, saying the map is unavailable; nothing for the build to give the platforms.
  const keyless = build("GoogleMap(latitude: 1, longitude: 2)", defaultStudioConfig());
  assert.match(keyless["lib/pages/home.dart"], /configured: false/);
  assert.equal(keyless["upskale_native.json"], undefined);
  // Nothing of the Library in an app that doesn't draw it.
  const plain = build('Text(child: "Hi")');
  assert.ok(!Object.keys(plain).some((path) => path.includes("studio_library")) && !/lottie|google_maps/.test(plain["pubspec.yaml"]));
});
