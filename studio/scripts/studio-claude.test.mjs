import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { loadStudioModule } from "./studio-dart-modules.mjs";

// The real module, bundled with what it imports (parser, language service,
// registry): no browser, nothing stubbed.
const { outputFiles } = await build({
  entryPoints: ["src/lib/studio/claudeWorkspace.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const ws = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
const { STUDIO_EXAMPLES } = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await build({ entryPoints: ["src/lib/studio/exampleSources.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
        .outputFiles[0].text,
    ).toString("base64")
);

const app = STUDIO_EXAMPLES.find((example) => example.pages?.length);
const single = STUDIO_EXAMPLES.find((example) => !example.pages?.length);
const project = (example) => ({
  ...structuredClone(example),
  id: "p1",
  accountId: "a1",
  exampleId: example.id,
  createdAt: "2026-11-04T00:00:00Z",
  updatedAt: "2026-11-04T00:00:00Z",
  preview: { variant: "default" },
  revisions: [],
});

test("an app project goes to the folder and back unchanged", () => {
  // With a shared shell, which the storefront app doesn't have (its header is a component).
  const p = { ...project(app), shellSource: app.componentSources.SharedHeader };
  const files = ws.workspaceFiles(p);
  assert.ok(files.some((file) => file.path === "pages.json"));
  assert.ok(files.some((file) => file.path === "shell.duet"));
  // No shell, no empty shell.duet: it would fail the checker on every edit.
  const bare = { ...p, shellSource: "" };
  assert.ok(!ws.workspaceFiles(bare).some((file) => file.path === "shell.duet"));
  assert.deepEqual(ws.checkWorkspace(ws.workspaceFiles(bare)).filter((problem) => problem.path === "shell.duet"), []);
  const back = ws.applyWorkspaceFiles(p, files);
  assert.equal(back.ok, true);
  assert.deepEqual(back.changed, []);
  // Its pages come back as Pages (pageSource.ts), their data in their source.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(back.project.pages), plain(loadStudioModule("pageSource").ensurePageFields(p).pages));
  assert.equal(back.project.entryPageId, p.entryPageId);
});

test("a single-component project is main.duet", () => {
  const p = project(single);
  const files = ws.workspaceFiles(p);
  // Written in the block form (DUET.md), as Studio keeps every source.
  const source = loadStudioModule("blockSource").toBlockSource(p.source);
  assert.equal(files.find((file) => file.path === "main.duet")?.content, source);
  const edited = files.map((file) => (file.path === "main.duet" ? { ...file, content: file.content + "\n" } : file));
  const back = ws.applyWorkspaceFiles(p, edited);
  assert.equal(back.ok, true);
  assert.deepEqual(back.changed, ["main.duet"]);
  assert.equal(back.project.source, source + "\n");
});

test("a new page arrives listed in pages.json, or by its own Page(name:, route:); one without a route, or at a page's path, doesn't", () => {
  const p = project(app);
  const files = ws.workspaceFiles(p);
  const page = { path: "pages/about.duet", content: `Page(name: "About", route: Route(path: "/about"))

Build(
  Text(child: "About us")
)
` };
  // Unlisted: its own name and route say what it is.
  const unlisted = ws.applyWorkspaceFiles(p, [...files, page]);
  assert.equal(unlisted.ok, true, unlisted.problem);
  assert.ok(unlisted.project.pages.some((each) => each.id === "about" && each.name === "About" && each.path === "/about"));

  const nowhere = ws.applyWorkspaceFiles(p, [...files, { path: "pages/about.duet", content: `Page(name: "About")\n\nBuild(\n  Text(child: "About us")\n)\n` }]);
  assert.equal(nowhere.ok, false);
  assert.match(nowhere.problem, /doesn't say its route/);

  const taken = p.pages[0];
  const twin = ws.applyWorkspaceFiles(p, [...files, { path: "pages/twin.duet", content: `Page(name: "Twin", route: Route(path: "${taken.path}"))\n\nBuild(\n  Text(child: "Hi")\n)\n` }]);
  assert.equal(twin.ok, false);
  assert.match(twin.problem, new RegExp(`pages/twin\\.duet and pages/${taken.id}\\.duet are both at`));

  const manifest = JSON.parse(files.find((file) => file.path === "pages.json").content);
  manifest.push({ id: "about", name: "About", path: "/about" });
  const listed = files.map((file) => (file.path === "pages.json" ? { ...file, content: JSON.stringify(manifest) } : file));
  const added = ws.applyWorkspaceFiles(p, [...listed, page]);
  assert.equal(added.ok, true);
  assert.ok(added.project.pages.some((each) => each.id === "about" && each.path === "/about"));
});

test("a folder Studio wouldn't save changes nothing", () => {
  const p = project(app);
  const files = ws.workspaceFiles(p);
  const broken = (path, content) => files.map((file) => (file.path === path ? { ...file, content } : file));
  assert.equal(ws.applyWorkspaceFiles(p, broken("pages.json", "not json")).ok, false);
  assert.equal(ws.applyWorkspaceFiles(p, broken("pages.json", JSON.stringify([{ id: "ghost", name: "G", path: "/g", entry: true }]))).ok, false);
  const badComponent = ws.applyWorkspaceFiles(p, [...files, { path: "components/lowercase.duet", content: "x" }]);
  assert.equal(badComponent.ok, false);
  const huge = ws.applyWorkspaceFiles(p, broken(files.find((f) => f.path.startsWith("pages/")).path, "x".repeat(70_000)));
  assert.equal(huge.ok, false);
  assert.match(huge.problem, /64 KB/);
});

test("the checker reports Studio's own problems with a place to fix", () => {
  const p = project(single);
  const clean = ws.checkWorkspace(ws.workspaceFiles(p));
  assert.deepEqual(clean, []);
  const broken = p.source.replace(/\b(Column|Row|Text|Stack|Container)\(/, "Nonsense(");
  assert.notEqual(broken, p.source);
  const problems = ws.checkWorkspace([{ path: "main.duet", content: broken }]);
  assert.ok(problems.some((problem) => /Nonsense/.test(problem.message)), JSON.stringify(problems));
  assert.ok(problems.every((problem) => problem.path === "main.duet" && problem.line >= 1 && problem.column >= 1));
  assert.match(ws.formatProblems(problems), /^main\.duet:\d+:\d+: /);
});

test("CLAUDE.md names everything in Duet, short; lookup has the rest", () => {
  const p = project(app);
  const context = ws.claudeContext(p);
  for (const name of ["Column", "Text", "Button", "ForEach"]) assert.match(context, new RegExp(`\\b${name}\\b`));
  assert.match(context, /Space\.md/);
  assert.match(context, /pages\.json/);
  assert.doesNotMatch(context, /# Examples/);
  // It's the session's whole system prompt, with every step: a few thousand tokens at most.
  assert.ok(context.length < 10_000, `CLAUDE.md is ${context.length} characters`);
  // Names, not parameters: those are lookup's.
  assert.doesNotMatch(context, /\*\*Column\*\*\(/);

  const pages = ws.claudeReference([{ name: "Example", source: single.source }]);
  const all = pages.map((page) => page.content).join("\n");
  for (const name of ["Column", "Text", "Button", "ForEach"]) assert.match(all, new RegExp(`\\*\\*${name}\\*\\*\\(`));
  assert.ok(pages.some((page) => page.path === ws.EXAMPLES_PATH && /## Example/.test(page.content)));
});

test("the focus names the file the person has open, and what's under the cursor", () => {
  const p = project(app);
  const page = p.pages.find((item) => item.id !== p.entryPageId) ?? p.pages[0];
  assert.equal(ws.focusFile(p, page.id), `pages/${page.id}.duet`);
  assert.equal(ws.focusFile(p, undefined), `pages/${p.entryPageId ?? p.pages[0].id}.duet`);
  assert.equal(ws.focusFile(p, "component:Card"), "components/Card.duet");
  assert.match(ws.focusFile(p, "shared-shell"), /^(shell\.duet|components\/SharedHeader\.duet)$/);
  assert.equal(ws.focusFile(project(single), undefined), "main.duet");

  const note = ws.focusNote(p, { documentId: page.id, editor: "canvas", line: 24, widget: "Text · Hi", within: ["Column", "Card"], device: "mobile" });
  assert.match(note, /^<studio-focus>/);
  assert.ok(note.includes(`pages/${page.id}.duet`) && note.includes(page.path));
  assert.match(note, /line 24, in Text · Hi \(inside Column › Card\)/);
  assert.match(note, /mobile preview/);
  assert.equal(ws.focusLabel(p, { documentId: page.id, editor: "code", line: 3, widget: "Row" }), `pages/${page.id}.duet:3 · Row`);
  // And Claude is told what the note is for.
  assert.match(ws.claudeContext(p), /<studio-focus>/);
});

test("the session settings keep Claude to edits, with the checker after each", () => {
  const settings = ws.claudeSettings();
  assert.ok(settings.permissions.deny.includes("Bash"));
  assert.ok(settings.permissions.deny.includes("WebFetch"));
  assert.equal(settings.hooks.PostToolUse[0].hooks[0].command, ws.CHECK_PLACEHOLDER);
  assert.match(settings.hooks.PostToolUse[0].matcher, /Edit/);
});

// Claude mode's conversation, from Claude Code's stream-json lines.
const chatModule = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await build({ entryPoints: ["src/lib/studio/claudeChat.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
        .outputFiles[0].text,
    ).toString("base64")
);
const { chatReducer, stepLabel, MAX_RESULT_CHARS } = chatModule;
const run = (actions, start = { items: [], running: false }) => actions.reduce(chatReducer, start);

test("a reply streams in as text and readable steps, and remembers the conversation", () => {
  const state = run([
    { type: "user", text: "Add an about page" },
    { type: "event", event: { type: "system", subtype: "init", session_id: "3f2c9a10-5b7e" } },
    {
      type: "event",
      event: {
        type: "assistant",
        message: {
          content: [
            { type: "text", text: "Adding it now." },
            { type: "tool_use", id: "t1", name: "Write", input: { file_path: String.raw`C:\Users\x\AppData\claude\p1\pages\about.duet` } },
            { type: "tool_use", id: "t2", name: "Edit", input: { file_path: "/data/claude/p1/pages.json" } },
          ],
        },
      },
    },
    { type: "event", event: { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", is_error: true }] } } },
    { type: "event", event: { type: "result", subtype: "success", session_id: "3f2c9a10-5b7e", result: "Done" } },
    { type: "end", code: 0 },
  ]);
  assert.equal(state.running, false);
  assert.equal(state.conversationId, "3f2c9a10-5b7e");
  assert.deepEqual(
    state.items.map((item) => [item.kind, item.text ?? item.label, item.failed ?? false]),
    [
      ["user", "Add an about page", false],
      ["assistant", "Adding it now.", false],
      ["step", "Wrote pages/about.duet", false],
      ["step", "Edited pages.json", true],
    ],
  );
});

test("the plan's session and weekly limits come from rate_limit_event, with no money in the chat", () => {
  const done = run([
    { type: "user", text: "hi" },
    {
      type: "event",
      event: {
        type: "rate_limit_event",
        rate_limit_info: {
          status: "allowed",
          unifiedWindows: {
            five_hour: { utilization: 0.34, resetsAt: 1800000000, status: "allowed" },
            seven_day: { utilization: 0.81, resetsAt: 1800300000, status: "allowed_warning" },
          },
        },
      },
    },
    { type: "event", event: { type: "result", subtype: "success", total_cost_usd: 0.02, usage: { input_tokens: 10, output_tokens: 5 } } },
  ]);
  assert.deepEqual(done.limits, {
    session: { used: 0.34, resetsAt: 1800000000, status: "allowed" },
    week: { used: 0.81, resetsAt: 1800300000, status: "allowed_warning" },
  });
  // A reply's result adds what it took, in tokens and steps: never its cost.
  assert.deepEqual(done.items, [{ kind: "user", text: "hi" }, { kind: "spent", tokens: 15, cached: 0, steps: 0 }]);
  assert.doesNotMatch(JSON.stringify(done.items), /cost|usd|\$/i);
  const cached = run([{ type: "event", event: { type: "result", subtype: "success", num_turns: 4, usage: { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 50 } } }]);
  assert.deepEqual(cached.items, [{ kind: "spent", tokens: 1052, cached: 900, steps: 4 }]);
  // An event about one window keeps the other; a percentage is read as one.
  const later = run([{ type: "event", event: { type: "rate_limit_event", rate_limit_info: { status: "allowed", rateLimitType: "five_hour", utilization: 52, resetsAt: 1800000000 } } }], done);
  assert.equal(later.limits.session.used, 0.52);
  assert.equal(later.limits.week.used, 0.81);
  // A new conversation is the same plan.
  assert.deepEqual(run([{ type: "reset" }], later).limits, later.limits);
  const capped = run([{ type: "user", text: "hi" }, { type: "event", event: { type: "result", subtype: "error_max_turns", is_error: true, num_turns: 30 } }]);
  assert.match(capped.items.find((item) => item.kind === "note").text, /step limit/);
});

const models = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await build({ entryPoints: ["src/lib/studio/claudeModels.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
        .outputFiles[0].text,
    ).toString("base64")
);

test("models are versions; an old saved alias becomes its family's newest", () => {
  assert.equal(models.knownModel("claude-opus-4-7"), "claude-opus-4-7");
  assert.equal(models.knownModel("sonnet"), "claude-sonnet-5-5");
  assert.equal(models.knownModel("claude-gpt-9"), "default");
  assert.equal(models.knownModel(undefined), "default");
  assert.equal(models.modelLabel("claude-haiku-4-5"), "Haiku 4.5");
  for (const family of ["Fable", "Opus", "Sonnet", "Haiku"])
    assert.equal(models.CLAUDE_MODELS.filter((model) => model.family === family && model.latest).length, 1, family);
});

test("a turn that fails says why", () => {
  const crashed = run([{ type: "user", text: "hi" }, { type: "event", event: { type: "stderr", text: "Invalid API key · Please run /login" } }, { type: "end", code: 1 }]);
  assert.equal(crashed.items.at(-1).tone, "error");
  assert.match(crashed.items.at(-1).text, /login/);
  const refused = run([{ type: "user", text: "hi" }, { type: "event", event: { type: "result", subtype: "error_max_turns", is_error: true, result: "" } }]);
  assert.equal(refused.items.at(-1).tone, "error");
  assert.deepEqual(run([{ type: "reset" }], refused), { items: [], running: false });
});

test("steps read in words", () => {
  assert.equal(stepLabel("Read", { file_path: "/x/components/Card.duet" }), "Read components/Card.duet");
  assert.equal(stepLabel("Grep", { pattern: "Hero" }), "Searched for Hero");
  assert.equal(stepLabel("Grep", {}), "Searched the project");
  assert.equal(stepLabel("Glob", { pattern: "pages/*.duet" }), "Listed pages/*.duet");
  assert.equal(stepLabel("MultiEdit", { file_path: "main.duet" }), "Edited main.duet");
  assert.equal(stepLabel("mcp__studio__outline", { file: "pages/menu.duet" }), "Outlined pages/menu.duet");
  assert.equal(stepLabel("mcp__studio__set", { file: "pages/menu.duet", node: "#9" }), "Set #9 in pages/menu.duet");
});

test("each step keeps what its tool answered, clipped, failed or not", () => {
  const state = run([
    { type: "user", text: "Find the hero" },
    { type: "event", event: { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Grep", input: { pattern: "Hero" } }, { type: "tool_use", id: "t2", name: "Read", input: { file_path: "main.duet" } }] } } },
    {
      type: "event",
      event: {
        type: "user",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "t1", content: "pages/home.duet:4: Hero()" },
            { type: "tool_result", tool_use_id: "t2", is_error: true, content: [{ type: "text", text: "1\tComponent(\n2\t  dsl: 1," + "x".repeat(5000) }] },
          ],
        },
      },
    },
  ]);
  const [grep, read] = state.items.filter((item) => item.kind === "step");
  assert.equal(grep.result, "pages/home.duet:4: Hero()");
  assert.equal(grep.failed, undefined);
  assert.equal(read.failed, true);
  // Read's line numbers are dropped, and a long answer is kept only so far.
  assert.match(read.result, /^Component\(\n  dsl: 1,/);
  assert.ok(read.result.length <= MAX_RESULT_CHARS + 2, String(read.result.length));
});

test("a plan from Plan mode is its own item, ready to make", () => {
  const state = run([
    { type: "user", text: "Plan an about page" },
    {
      type: "event",
      event: {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "p1", name: "ExitPlanMode", input: { plan: "## Plan\n1. Add `pages/about.duet`" } }] },
      },
    },
    { type: "end", code: 0 },
  ]);
  assert.deepEqual(state.items.at(-1), { kind: "plan", text: "## Plan\n1. Add `pages/about.duet`" });
});

const changes = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await build({ entryPoints: ["src/lib/studio/claudeChanges.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
        .outputFiles[0].text,
    ).toString("base64")
);

test("the change log keeps each file's changed lines, before and after", () => {
  const before = [
    { path: "pages/menu.duet", content: "a\nb\nc\nd" },
    { path: "components/Old.duet", content: "old" },
  ];
  const after = [
    { path: "pages/menu.duet", content: "a\nB\nB2\nd" },
    { path: "components/New.duet", content: "new" },
  ];
  assert.deepEqual(changes.diffFiles(before, after), [
    { path: "components/New.duet", line: 1, before: "", after: "new" },
    { path: "components/Old.duet", line: 1, before: "old", after: "" },
    { path: "pages/menu.duet", line: 2, before: "b\nc", after: "B\nB2" },
  ]);
  assert.deepEqual(changes.diffFiles(before, before), []);
});

test("the note has the latest change in full and the ones before in a line, keeping only the last few", () => {
  let log = [];
  for (let i = 1; i <= 7; i++) log = changes.withBatch(log, { request: `change ${i}`, hunks: [{ path: "main.duet", line: i, before: "x", after: "y" + i }] });
  log = changes.withBatch(log, { request: "nothing", hunks: [] });
  assert.equal(log.length, changes.MAX_CHANGE_BATCHES);
  const note = changes.changesNote(log);
  assert.match(note, /^<studio-changes>/);
  assert.match(note, /Your last change, for "change 7"/);
  assert.match(note, /main\.duet, from line 7:\nwas\n```\nx\n```\nnow\n```\ny7\n```/);
  assert.match(note, /- "change 3": main\.duet \(line 3\)/);
  assert.doesNotMatch(note, /change 2"/);
  assert.equal(changes.changesNote([]), "");
  // A long change is quoted only so far.
  const long = changes.changesNote([{ request: "big", hunks: [{ path: "main.duet", line: 1, before: "", after: "z".repeat(5000) }] }]);
  assert.ok(long.length < 2000, String(long.length));
});

test("every widget rule is one the checker holds to, and its page says it", async () => {
  const { loadStudioModule } = await import("./studio-dart-modules.mjs");
  const { analyzeSource } = loadStudioModule("languageService");
  const { WIDGET_RULES } = await import(
    "data:text/javascript;base64," +
      Buffer.from(
        (await build({ entryPoints: ["src/lib/studio/widgetRules.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
          .outputFiles[0].text,
      ).toString("base64")
  );
  const page = (body, states) => `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  ${states ? `states: [${states}],` : ""}
  variants: [Variant(id: "default", label: "Default", build: ${body})])`;
  const errors = (source) => analyzeSource(source).diagnostics.filter((issue) => issue.severity === "error").map((issue) => issue.message);
  const pages = ws.claudeReference().map((p) => p.content).join("\n");
  for (const [name, rules] of Object.entries(WIDGET_RULES))
    for (const rule of rules) {
      assert.ok(errors(page(rule.wrong, rule.states)).length > 0, `${name}: the checker takes what its rule forbids`);
      assert.equal(errors(page(rule.right, rule.states)).join(" | "), "", `${name}: the checker refuses its rule's right shape`);
      assert.ok(pages.includes(`Rule: ${rule.rule}`), `${name}'s rule isn't on its page`);
    }
});

const tools = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await build({ entryPoints: ["src/cli/studioMcp.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
        .outputFiles[0].text,
    ).toString("base64")
);

test("the outline numbers each widget, and the tools change one by its id, checked first", () => {
  const page = "pages/home.duet";
  const files = [
    {
      path: page,
      content: `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  variants: [Variant(id: "default", label: "Default", build: Column(gap: Space.md, children: [
    Row(children: [Text(child: "Menu", size: FontSize.lg), Spacer(flex: 1)]),
    Box(padding: Space.lg, child: Text(child: "Made fresh, every morning, in our kitchen"))
  ]))])`,
    },
  ];
  const outline = tools.runStudioTool(files, "outline", { file: page });
  assert.equal(outline.ok, true, outline.text);
  const lines = outline.text.split("\n");
  assert.match(lines[0], /^#1 L\d+ \w+\(/);
  // Far shorter than the source it stands for.
  assert.ok(outline.text.length < files.find((file) => file.path === page).content.length, "the outline is no shorter than the page");
  const text = lines.find((line) => / Text\(/.test(line)).trim().split(" ")[0];

  const set = tools.runStudioTool(files, "set", { file: page, node: text, args: { weight: "FontWeight.bold" } });
  assert.equal(set.ok, true, set.text);
  assert.match(set.files.find((file) => file.path === page).content, /weight: FontWeight\.bold/);
  assert.match(set.text, /^Done\./);

  const added = tools.runStudioTool(files, "insert", { file: page, node: text, placement: "after", widget: 'Text(child: "Added")' });
  assert.equal(added.ok, true, added.text);
  assert.match(added.files.find((file) => file.path === page).content, /"Added"/);

  // A change that would break the page is refused, and nothing comes back to write.
  const broken = tools.runStudioTool(files, "insert", { file: page, node: text, placement: "after", widget: 'Text(child: "x", nonsense: 1)' });
  assert.equal(broken.ok, false);
  assert.equal(broken.files, undefined);
  assert.match(broken.text, /Unknown parameter nonsense/);
  const misplaced = tools.runStudioTool(files, "wrap", { file: page, node: "#1", wrapper: "Positioned" });
  assert.equal(misplaced.ok, false);

  // Only the project's own sources, by id from the outline.
  assert.equal(tools.runStudioTool(files, "outline", { file: "../CLAUDE.md" }).ok, false);
  assert.equal(tools.runStudioTool(files, "outline", { file: "docs/layout.md" }).ok, false);
  assert.match(tools.runStudioTool(files, "remove", { file: page, node: "#9999" }).text, /outline the file again/);
});

test("the MCP server lists Studio's tools", () => {
  const names = tools.STUDIO_TOOLS.map((tool) => tool.name);
  assert.deepEqual(names.join(","), "outline,insert,replace,remove,move,set,wrap,lookup,search,example,check,import_flutter,selection,select,open");
  // CLAUDE.md tells Claude to use them.
  const context = ws.claudeContext(project(app));
  for (const name of names) assert.ok(context.includes("`" + name + "`"), name);
  // And the session's settings let a run outside Studio (foreman) use them without asking.
  assert.ok(ws.claudeSettings().permissions.allow.includes("mcp__studio"));
});

test("CLAUDE.md names the icon families, not every icon, and says not to search itself", () => {
  const context = ws.claudeContext(project(app));
  assert.match(context, /Token families: .*FeatherIcons/);
  assert.doesNotMatch(context, /FeatherIcons\.\w/);
  assert.match(context, /Never Grep or Read CLAUDE\.md/);
});

test("the message carries the open file's outline: all of it, or the part around the cursor", async () => {
  const studio = await import(
    "data:text/javascript;base64," +
      Buffer.from(
        (await build({ entryPoints: ["src/lib/studio/studioTools.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" }))
          .outputFiles[0].text,
      ).toString("base64")
  );
  const rows = Array.from({ length: 40 }, (_, i) => `    Row(children: [Text(child: "Row ${i}"), Spacer(flex: 1), Text(child: "Price ${i}")])`).join(",\n");
  const content = `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  variants: [Variant(id: "default", label: "Default", build: Column(children: [
    Column(children: [
${rows}
    ]),
    Box(padding: Space.lg, child: Text(child: "Footer"))
  ]))])`;
  const files = [{ path: "pages/home.duet", content }];
  const whole = studio.focusOutline(files, "pages/home.duet", 1);
  assert.match(whole, /^#1 /);
  assert.match(whole, /Footer/);
  // Too long for the message: the part around the cursor (a row near the end), said to be a part.
  const line = content.split("\n").findIndex((text) => text.includes('"Row 38"')) + 1;
  const part = studio.focusOutline(files, "pages/home.duet", line, 300);
  assert.ok(part.length > 0 && part.length < whole.length, part);
  assert.match(part, /Row 38/);
  assert.match(part, /part of pages\/home\.duet/);
  assert.equal(studio.focusOutline([{ path: "pages/home.duet", content: "Component(" }], "pages/home.duet", 1), "");
});

test("a short request on the open page goes to a quick edit first, and a declined one to the full session", () => {
  assert.equal(ws.quickRequest('make the title bold', "#1 L1 Text()"), true);
  assert.equal(ws.quickRequest('make the title bold', ""), false, "no outline to work from");
  assert.equal(ws.quickRequest("a\nb", "#1 L1 Text()"), false);
  assert.equal(ws.quickRequest("x".repeat(201), "#1 L1 Text()"), false);
  assert.ok(ws.QUICK_PROMPT.includes(ws.QUICK_ESCALATE), "the quick prompt says how to decline");

  // A declined quick edit: its reply gives way to a note, and the full session is under way.
  const declined = run([
    { type: "user", text: "add a reviews section" },
    { type: "event", event: { type: "assistant", message: { content: [{ type: "text", text: ws.QUICK_ESCALATE }] } } },
    { type: "end", code: 0 },
    { type: "escalate", reply: ws.QUICK_ESCALATE },
  ]);
  assert.equal(declined.running, true);
  assert.ok(!declined.items.some((item) => item.kind === "assistant"), JSON.stringify(declined.items));
  assert.equal(declined.items.filter((item) => item.kind === "user").length, 1, "the message isn't repeated");
  assert.match(declined.items.at(-1).text, /full editor/);
});

test("a request that changed nothing is kept as the latest, so 'try again' has it", () => {
  const change = { request: "make it bold", hunks: [{ path: "main.duet", line: 2, before: "a", after: "b" }] };
  let log = changes.withBatch([], change);
  log = changes.withRequest(log, "sign in before paying");
  const note = changes.changesNote(log);
  assert.match(note, /last request, which changed nothing: "sign in before paying"/);
  assert.match(note, /Your last change, for "make it bold"/);
  // Only the latest such request; and when it's tried again and changes something, that takes its place.
  log = changes.withRequest(log, "sign in before paying, again");
  assert.equal(log.filter((batch) => !batch.hunks.length).length, 1);
  log = changes.withBatch(log, { request: "sign in before paying, again", hunks: [{ path: "pages/checkout.duet", line: 9, before: "", after: "Drawer()" }] });
  assert.deepEqual(log.map((batch) => batch.request).join(" | "), "make it bold | sign in before paying, again");
  assert.doesNotMatch(changes.changesNote(log), /changed nothing/);
  assert.match(changes.changesNote(changes.withRequest([], "hello")), /changed nothing: "hello"/);
});

test("A Dart project's session: its Flutter files and Studio's config out, its files (never the config) back", () => {
  const dartProject = { "lib/main.dart": "import 'upskale_config.dart';\nvoid main() {}\n", "pubspec.yaml": "name: shop\n", "lib/pages/menu.dart": "// menu\n" };
  const p = { ...project(app), language: "dart", dartProject };
  const files = ws.workspaceFiles(p);
  assert.ok(files.some((file) => file.path === "lib/pages/menu.dart"));
  assert.ok(files.some((file) => file.path === "lib/upskale_config.dart" && /const String upskaleApiUrl = "";/.test(file.content)));
  assert.ok(!files.some((file) => file.path.endsWith(".duet")), "no Duet in a Dart project's session");
  const edited = [
    ...files.map((file) => (file.path === "lib/pages/menu.dart" ? { ...file, content: "// Claude's menu\n" } : file)),
    { path: "lib/widgets/banner.dart", content: "// new\n" },
  ];
  const back = ws.applyWorkspaceFiles(p, edited);
  assert.equal(back.ok, true, back.problem);
  assert.equal(back.project.dartProject["lib/pages/menu.dart"], "// Claude's menu\n");
  assert.equal(back.project.dartProject["lib/widgets/banner.dart"], "// new\n");
  assert.equal(back.project.dartProject["lib/upskale_config.dart"], undefined, "Studio's config came back as the project's");
  assert.deepEqual(back.changed.sort().join(","), "lib/pages/menu.dart,lib/widgets/banner.dart");
  // Removing main.dart is refused, not kept.
  assert.equal(ws.applyWorkspaceFiles(p, files.filter((file) => file.path !== "lib/main.dart")).ok, false);
  const context = ws.claudeContext(p);
  assert.match(context, /a Flutter app/);
  assert.match(context, /call the `analyze` tool once/);
  assert.doesNotMatch(context, /## The DSL/);
});

test("lookup answers a widget, a group, a token family, a type and a guide; search finds by words", () => {
  const ask = (names) => tools.runStudioTool([], "lookup", { names });
  const image = ask(["Image"]);
  assert.equal(image.ok, true);
  assert.match(image.text, /\*\*Image\*\*\(src: .*alt!: String/);
  assert.match(ask(["Layout"]).text, /# Layout widgets/);
  assert.match(ask(["Color"]).text, /Color\.primary/);
  assert.match(ask(["Store"]).text, /^Store: .*logo_url/);
  assert.match(ask(["page"]).text, /usingServer/);
  assert.match(ask(["FeatherIcons"]).text, /FeatherIcons\./);
  // A name Duet doesn't have says so, with the closest it does.
  assert.match(ask(["Colum"]).text, /No Colum in Duet: did you mean Column/);
  assert.match(ask(["IconButton"]).text, /No IconButton in Duet/);
  // Each answer is a part of the reference, not all of it.
  const reference = ws.claudeReference().map((page) => page.content).join("\n");
  assert.ok(image.text.length * 50 < reference.length);

  const found = tools.runStudioTool([], "search", { query: "image" });
  assert.match(found.text, /^- Image\(/m);
  assert.match(tools.runStudioTool([], "search", { query: "zzqqxx" }).text, /Nothing in Duet matches/);
  assert.match(tools.runStudioTool([], "example", {}).text, /^Examples: /);
});

test("check runs Studio's checker without writing: the project, a file, or a widget in place", () => {
  const page = "pages/home.duet";
  const files = [{ path: page, content: `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  variants: [Variant(id: "default", label: "Default", build: Column(children: [Text(child: "Hi")]))])` }];
  assert.equal(tools.runStudioTool(files, "check", {}).ok, true);
  assert.equal(tools.runStudioTool(files, "check", { file: page }).ok, true);
  const text = tools.runStudioTool(files, "outline", { file: page }).text.split("\n").find((line) => / Text\(/.test(line)).trim().split(" ")[0];
  const fits = tools.runStudioTool(files, "check", { file: page, node: text, widget: 'Text(child: "Bye")' });
  assert.equal(fits.ok, true, fits.text);
  assert.equal(fits.files, undefined, "nothing to write");
  assert.equal(tools.runStudioTool(files, "check", { file: page, node: text, widget: "Nonsense(x: 1)" }).ok, false);
});

test("the live tools ask Studio over its bridge, by outline id, and say when it isn't there", async () => {
  const page = "pages/home.duet";
  const files = [{ path: page, content: `Component(dsl: 1, id: "t/home", name: "Home", kind: Kind.section, description: "Home",
  variants: [Variant(id: "default", label: "Default", build: Column(children: [Text(child: "Hi")]))])` }];
  const away = await tools.runLiveTool(files, "selection", {}, undefined, "p1");
  assert.equal(away.ok, false);
  assert.match(away.content, /Studio isn't open/);

  const asked = [];
  const offset = files[0].content.indexOf("Text(");
  const bridge = async (name, input) => {
    asked.push({ name, input });
    if (name === "selection") return { ok: true, content: JSON.stringify({ file: page, line: 3, offset, editor: "canvas", widget: "Text", within: ["Column"] }) };
    return { ok: true, content: "done" };
  };
  const selected = await tools.runLiveTool(files, "selection", {}, bridge, "p1");
  assert.match(selected.content, /^pages\/home\.duet:3, Text #\d+, inside Column, in canvas\.$/);
  const id = /#\d+/.exec(selected.content)[0];
  const select = await tools.runLiveTool(files, "select", { file: page, node: id }, bridge, "p1");
  assert.equal(select.ok, true, select.content);
  assert.deepEqual(asked.at(-1), { name: "select", input: { project: "p1", file: page, from: offset, to: asked.at(-1).input.to } });
  assert.equal((await tools.runLiveTool(files, "select", { file: "../x.duet", node: id }, bridge, "p1")).ok, false);
});
