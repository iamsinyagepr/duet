// Synced from Upskale Studio (upskaleapp/src/lib/studio/claudeWorkspace.ts). Edit it there, then npm run sync.
import { toBlockSource } from "./blockSource";
import { ensurePageFields } from "./pageSource";
import { DART_CONFIG_PATH, DART_PROJECT_PATH, dartProjectProblem } from "./dartComponents";
import { COMPONENT_PREFIX, SHELL_ID, validAppFiles } from "./appFiles";
import { analyzeComponents, analyzeSource } from "./languageService";
import { componentReferences } from "./projectComponents";
import { validStudioConfig, withProjectConfig, type StudioConfig } from "./projectConfig";
import { constructors, functions, type ReferenceEntry } from "./registry";
import { entryText, groupsOf, dataTypes, lookupKinds, namesIndex, REFERENCE_KEY } from "./studioLookup";
import { MAX_SOURCE_BYTES, sourceBytes, type StudioAppFiles, type StudioPage, type StudioProject } from "./types";

/**
 * A Studio project as a folder Claude Code can work in (desktop only).
 *
 * The desktop app writes these files to the project's own session folder,
 * starts `claude` there, and reads every change back into the open editor as
 * an unsaved edit. The folder is the whole of Claude's world: one project,
 * nothing else on the machine (see claudeSettings).
 *
 *   main.duet              a single-component project's source
 *   pages/<id>.duet        an app's pages, each a Page (its route, data, seo, states, build),
 *                          listed (name, path, entry) in pages.json
 *   shell.duet             an app's shared shell
 *   components/<Name>.duet the project's own components
 *   config.json            theme, colours and tokens
 *   CLAUDE.md              the rules, this project, and a names-only index of Duet, regenerated each
 *                          session: the session's whole system prompt (claude.rs, isolate_studio)
 *
 * CLAUDE.md goes with every step, so it stays short (npm run studio:context-size
 * measures it); the reference (most of the words) is behind Studio's lookup,
 * search and example tools (studioLookup.ts), and costs only what Claude asks.
 */

/**
 * Where the full reference is, in the session folder (the desktop app writes
 * it): a file per group of widgets, one for the functions and one of
 * examples, so a question about layout reads layout's page, not all of it.
 */
export const REFERENCE_DIR = "docs";
export const FUNCTIONS_PATH = `${REFERENCE_DIR}/functions.md`;
export const EXAMPLES_PATH = `${REFERENCE_DIR}/examples.md`;
export const DATA_PATH = `${REFERENCE_DIR}/data.md`;

/** A group's page of the reference: "Storefront controls" is docs/storefront-controls.md. */
export function referencePath(group: string): string {
  return `${REFERENCE_DIR}/${group.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.md`;
}

export interface WorkspaceFile {
  path: string;
  content: string;
}

interface PageEntry {
  id: string;
  name: string;
  path: string;
  entry?: boolean;
  /** The page's own transition. Its route, data and SEO are in its .duet. */
  transition?: StudioPage["transition"];
  /** Read if Claude writes them here anyway: they move into the page's source. */
  data?: StudioPage["data"];
  seo?: StudioPage["seo"];
}

/** Where the person is in the editor when they send a message. */
export interface StudioFocus {
  /** The open document: a page id, SHELL_ID, COMPONENT_PREFIX + a name, or none (a single-component project). */
  documentId?: string;
  editor: "canvas" | "tree" | "code";
  /** The cursor (1-based), which is also the selection in Canvas and Tree. */
  line: number;
  /** The widget the cursor is in ("Text", "ProductCard"), and the ones around it, outermost first. */
  widget?: string;
  within?: string[];
  /** The preview's variant and device, when they matter. */
  variant?: string;
  device?: string;
}

/** The session file a document is in: what Claude should open first. */
export function focusFile(project: StudioProject, documentId?: string): string {
  if (documentId?.startsWith(COMPONENT_PREFIX)) return `components/${documentId.slice(COMPONENT_PREFIX.length)}.duet`;
  if (!project.pages?.length) return "main.duet";
  if (documentId === SHELL_ID) return project.componentSources?.SharedHeader !== undefined ? "components/SharedHeader.duet" : "shell.duet";
  const page = project.pages.find((item) => item.id === documentId) ?? project.pages.find((item) => item.id === project.entryPageId) ?? project.pages[0];
  return `pages/${page.id}.duet`;
}

/** The document a session file is, the other way from focusFile: "" for main.duet, undefined for no source. */
export function documentOf(path: string): string | undefined {
  if (path === "main.duet") return "";
  if (path === "shell.duet") return SHELL_ID;
  const page = /^pages\/([A-Za-z0-9_-]+)\.duet$/.exec(path);
  if (page) return page[1];
  const component = /^components\/([A-Za-z0-9_-]+)\.duet$/.exec(path);
  return component ? COMPONENT_PREFIX + component[1] : undefined;
}

/** The offset of a line's first character past its indent (1-based line): where a widget starting there begins. */
export function lineOffset(source: string, line: number): number {
  let offset = 0;
  for (let at = 1; at < line && offset >= 0; at++) offset = source.indexOf("\n", offset) + 1 || -1;
  if (offset < 0) offset = 0;
  while (offset < source.length && (source[offset] === " " || source[offset] === "\t")) offset++;
  return offset;
}

/** "pages/menu.duet:24 · Text": the focus in a few characters, for the panel. */
export function focusLabel(project: StudioProject, focus: StudioFocus): string {
  return `${focusFile(project, focus.documentId)}:${focus.line}${focus.widget ? ` · ${focus.widget}` : ""}`;
}

/**
 * The note before each message (see the rules in CLAUDE.md): which file the
 * person has open, where, and what's under the cursor. What they ask about is
 * most likely what they're looking at, so Claude starts there instead of
 * searching the project.
 */
export function focusNote(project: StudioProject, focus: StudioFocus): string {
  const file = focusFile(project, focus.documentId);
  const page = project.pages?.find((item) => `pages/${item.id}.duet` === file);
  const what = page
    ? `the "${page.name}" page (${page.path})`
    : file === "shell.duet" || file === "components/SharedHeader.duet"
      ? "the app's shell, around every page"
      : file.startsWith("components/")
        ? `the ${file.slice("components/".length, -".duet".length)} component`
        : "the component";
  const view = { canvas: "Canvas (the selected widget's properties)", tree: "Tree (the widget tree)", code: "Code (the source)" }[focus.editor];
  const at = focus.widget
    ? `the cursor on line ${focus.line}, in ${focus.widget}${focus.within?.length ? ` (inside ${focus.within.join(" › ")})` : ""}`
    : `the cursor on line ${focus.line}`;
  const preview = [focus.variant && focus.variant !== "default" ? `variant "${focus.variant}"` : "", focus.device ? `${focus.device} preview` : ""]
    .filter(Boolean)
    .join(", ");
  return `<studio-focus>
Open: ${file}, ${what}, in ${view}, with ${at}.${preview ? `\nPreview: ${preview}.` : ""}
</studio-focus>`;
}

/** Files Claude doesn't edit: the session's own context and settings. */
export const SESSION_FILES = ["CLAUDE.md", ".claude/settings.json"];

export function workspaceFiles(project: StudioProject): WorkspaceFile[] {
  // Pages as Pages, their route, data and SEO in their source (pageSource.ts):
  // Claude edits them there.
  project = ensurePageFields(project);
  // A Dart project is its Flutter files, and the config a build writes (with
  // no instance), so they analyze; that one isn't read back.
  if (project.language === "dart")
    return [
      ...Object.entries(project.dartProject ?? {}).map(([path, content]) => ({ path, content })),
      { path: DART_CONFIG_PATH, content: DART_SESSION_CONFIG },
    ];
  const files: WorkspaceFile[] = [];
  if (project.pages?.length) {
    const manifest: PageEntry[] = project.pages.map((page) => ({
      id: page.id,
      name: page.name,
      path: page.path,
      ...(page.id === project.entryPageId ? { entry: true } : {}),
      ...(page.transition && { transition: page.transition }),
    }));
    files.push({ path: "pages.json", content: JSON.stringify(manifest, null, 2) + "\n" });
    for (const page of project.pages) files.push({ path: `pages/${page.id}.duet`, content: page.source });
    // Only a shell there is: an empty shell.duet fails Studio's checker, and
    // every edit anywhere would come back with its error.
    if (project.shellSource?.trim()) files.push({ path: "shell.duet", content: project.shellSource });
  } else {
    files.push({ path: "main.duet", content: project.source });
  }
  for (const [name, source] of Object.entries(project.componentSources ?? {}))
    files.push({ path: `components/${name}.duet`, content: source });
  if (project.config) files.push({ path: "config.json", content: JSON.stringify(project.config, null, 2) + "\n" });
  return files;
}

export type ApplyResult =
  | { ok: true; project: StudioProject; changed: string[] }
  | { ok: false; problem: string };

/**
 * The folder's files back as the project. All or nothing: a folder Studio
 * wouldn't save (a page without a file, a component name it refuses, an
 * oversized source) changes nothing, and says why, so Claude can put it right.
 */
export function applyWorkspaceFiles(project: StudioProject, files: WorkspaceFile[]): ApplyResult {
  const byPath = new Map(files.map((file) => [file.path.replace(/\\/g, "/"), file.content]));
  if (project.language === "dart") {
    // Its Flutter files, as Claude left them: all but Studio's config.
    const dartProject: Record<string, string> = {};
    for (const [path, content] of byPath) if (path !== DART_CONFIG_PATH && DART_PROJECT_PATH.test(path)) dartProject[path] = content;
    const problem = dartProjectProblem(dartProject);
    if (problem) return { ok: false, problem };
    const before = project.dartProject ?? {};
    const changed = [...new Set([...Object.keys(before), ...Object.keys(dartProject)])].filter((path) => before[path] !== dartProject[path]);
    return { ok: true, project: { ...structuredClone(project), dartProject }, changed };
  }
  for (const [path, content] of byPath)
    if (path.endsWith(".duet") && sourceBytes(content) > MAX_SOURCE_BYTES)
      return { ok: false, problem: `${path} is over Studio's 64 KB limit for one source.` };

  const next: StudioProject = structuredClone(project);

  const componentSources: Record<string, string> = {};
  for (const [path, content] of byPath) {
    const match = /^components\/([^/]+)\.duet$/.exec(path);
    if (match) componentSources[match[1]] = content;
  }
  next.componentSources = Object.keys(componentSources).length ? componentSources : undefined;

  if (byPath.has("config.json")) {
    let config: unknown;
    try {
      config = JSON.parse(byPath.get("config.json")!);
    } catch {
      return { ok: false, problem: "config.json isn't valid JSON." };
    }
    if (!validStudioConfig(config as StudioConfig)) return { ok: false, problem: "config.json isn't a configuration Studio accepts." };
    next.config = config as StudioConfig;
  }

  if (project.pages?.length) {
    let manifest: PageEntry[];
    try {
      manifest = JSON.parse(byPath.get("pages.json") ?? "[]");
    } catch {
      return { ok: false, problem: "pages.json isn't valid JSON." };
    }
    if (!Array.isArray(manifest)) return { ok: false, problem: "pages.json must be a list of pages." };
    const pages: StudioPage[] = [];
    for (const entry of manifest) {
      const source = byPath.get(`pages/${entry?.id}.duet`);
      if (source === undefined) return { ok: false, problem: `pages.json lists "${entry?.id}", but pages/${entry?.id}.duet doesn't exist.` };
      pages.push({
        id: entry.id,
        name: entry.name,
        path: entry.path,
        ...(entry.transition && { transition: entry.transition }),
        ...(entry.data && { data: entry.data }),
        ...(entry.seo && { seo: entry.seo }),
        source,
      });
    }
    for (const path of byPath.keys()) {
      const match = /^pages\/([^/]+)\.duet$/.exec(path);
      if (match && !manifest.some((entry) => entry.id === match[1]))
        return { ok: false, problem: `pages/${match[1]}.duet isn't listed in pages.json: add it there with a name and a path.` };
    }
    next.pages = pages;
    next.entryPageId = manifest.find((entry) => entry.entry)?.id ?? pages[0]?.id;
    next.shellSource = byPath.get("shell.duet") ?? project.shellSource;
  } else {
    next.source = byPath.get("main.duet") ?? project.source;
  }

  const appFiles: StudioAppFiles = {
    config: next.config,
    pages: next.pages,
    shellSource: next.shellSource,
    entryPageId: next.entryPageId,
    componentSources: next.componentSources,
  };
  if (!validAppFiles(appFiles))
    return {
      ok: false,
      problem:
        "Studio can't save this folder as a project: check page ids (lowercase, unique), paths (unique, starting with /), " +
        "that one page is the entry, component names (PascalCase, at most 20), and sizes.",
    };

  const before = new Map(workspaceFiles(project).map((file) => [file.path, file.content]));
  const after = workspaceFiles(next);
  const changed = after.filter((file) => before.get(file.path) !== file.content).map((file) => file.path);
  for (const path of before.keys()) if (!after.some((file) => file.path === path)) changed.push(path);
  // Pages read back as their sources say: their path, data and SEO from them.
  return { ok: true, project: ensurePageFields(next), changed };
}

export interface WorkspaceProblem {
  path: string;
  line: number;
  column: number;
  message: string;
}

function position(source: string, offset: number) {
  const before = source.slice(0, offset).split("\n");
  return { line: before.length, column: before[before.length - 1].length + 1 };
}

/**
 * Every problem Studio would show in the folder's sources: the same parser and
 * checks the editor runs, with the project's own components and tokens known.
 */
export function checkWorkspace(files: WorkspaceFile[]): WorkspaceProblem[] {
  const byPath = new Map(files.map((file) => [file.path.replace(/\\/g, "/"), file.content]));
  let config: StudioConfig | undefined;
  try {
    config = byPath.has("config.json") ? JSON.parse(byPath.get("config.json")!) : undefined;
  } catch {
    return [{ path: "config.json", line: 1, column: 1, message: "config.json isn't valid JSON." }];
  }
  const componentSources: Record<string, string> = {};
  for (const [path, content] of byPath) {
    const match = /^components\/([^/]+)\.duet$/.exec(path);
    if (match) componentSources[match[1]] = content;
  }
  return withProjectConfig(config, () => {
    const problems: WorkspaceProblem[] = [];
    const report = (path: string, source: string, diagnostics: { from: number; message: string }[]) => {
      for (const diagnostic of diagnostics) problems.push({ path, ...position(source, diagnostic.from), message: diagnostic.message });
    };
    for (const [name, analysis] of Object.entries(analyzeComponents(componentSources)))
      report(`components/${name}.duet`, analysis.source, analysis.diagnostics);
    const references = componentReferences(componentSources);
    for (const [path, content] of byPath) {
      if (!path.endsWith(".duet") || path.startsWith("components/")) continue;
      report(path, content, analyzeSource(content, references).diagnostics);
    }
    return problems;
  });
}

export function formatProblems(problems: WorkspaceProblem[]): string {
  return problems.map((problem) => `${problem.path}:${problem.line}:${problem.column}: ${problem.message}`).join("\n");
}

function referenceLines(items: ReferenceEntry[]): string {
  return items.map(entryText).join("\n") + "\n";
}

/**
 * CLAUDE.md for the session: what the folder is, the rules, and a names-only
 * index of Duet, generated from Studio's own registry so it can't drift from
 * what the editor accepts. The reference itself is behind Studio's lookup
 * tools (studioLookup.ts).
 */
/** The config a session's Dart project has, so it analyzes: no instance (a build writes the real one). */
const DART_SESSION_CONFIG = `// Written by Upskale Studio on every build and run: the instance this app
// talks to. Every other file is yours; this one is rewritten each time.
const String upskaleApiUrl = "";
const String? upskaleStoreId = null;
`;

/** CLAUDE.md for a Dart project (dartMode.ts): its Flutter files, built as they are. */
function dartContext(project: StudioProject): string {
  const files = Object.keys(project.dartProject ?? {}).sort().map((path) => `- \`${path}\``).join("\n");
  return `# ${project.name}: an Upskale Studio Dart project

You are editing "${project.name}"${project.description ? `: ${project.description}` : ""}, a Flutter app. It was an Upskale Studio
(Duet) project, converted for good to the Flutter code it compiled to: this folder is that code, and the person's
own now. Studio has it open: every file you save comes back to it as an unsaved change, and the person decides what
to keep. Builds and runs on a device take these files exactly as they are.

## Rules

- Write Dart and Flutter. There's no Duet here.
- \`${DART_CONFIG_PATH}\` is Studio's: it's rewritten on every build with the instance the app talks to
  (\`upskaleApiUrl\`, \`upskaleStoreId\`), which \`lib/main.dart\` hands to \`Storefront.configure\`. Read it, never edit it.
- Files go in \`lib/\`, \`assets/\` or \`test/\`, or are \`pubspec.yaml\`. A package goes in \`pubspec.yaml\`.
- The app talks to its tenant API through \`package:upskale_storefront\` (\`Storefront.instance\`: stores, the menu,
  the cart, checkout, orders, the session). Read what it offers rather than calling the API another way.
- \`lib/studio_runtime.dart\` is the helper library the pages were generated with (StudioScope, studioRead, the
  storefront controls): it's the project's own now, to use and change like any file.
- Read only the files a change needs. When you're done changing Dart, call the \`analyze\` tool once (flutter analyze)
  and fix what it reports, then say what you changed in a sentence or two.

## Files

${files}
`;
}

export function claudeContext(project: StudioProject): string {
  if (project.language === "dart") return dartContext(project);
  const app = Boolean(project.pages?.length);
  const files = workspaceFiles(project).map((file) => `- \`${file.path}\``).join("\n");
  const custom = project.config
    ? Object.entries(project.config)
        .filter(([, value]) => value && typeof value === "object")
        .map(([group, value]) => `- ${group}: ${Object.keys(value as object).join(", ")}`)
        .join("\n")
    : "";
  // It's the session's whole system prompt (claude.rs, isolate_studio), so it
  // says how to work as well as what the project is; and it goes with every
  // step, so the reference stays behind lookup (studioLookup.ts), named here.
  return `# ${project.name}: an Upskale Studio project

You are Upskale Studio's assistant, editing one Studio ${app ? "app" : "component"} project, "${project.name}"${project.description ? `: ${project.description}` : ""}.
This folder is the whole project, and the only thing you work on. Studio's editor has it open: every file you save
appears in its live preview as an unsaved change, and the person decides what to keep. Make the change in the fewest
steps, then say what you changed in a sentence or two. No preamble, no plan unless asked.

## Rules

- Write Duet (\`.duet\`), Studio's language. Nothing else runs here: no HTML, CSS, JavaScript or Dart.
- After every edit Studio's checker runs and reports problems back: fix every one before moving on (a page with an
  error doesn't render).
- Use design tokens (\`Color.primary\`, \`Space.md\`, \`Radius.lg\`), never raw colours or pixel sizes. Colours live in
  \`config.json\`. Keep each source under 64 KB.${app
    ? `
- A new page is a file in \`pages/\` plus an entry in \`pages.json\` (\`id\` lowercase-with-dashes matching the file name, a \`name\`, a unique \`path\` starting with \`/\`). Exactly one page has \`"entry": true\`.
- ${project.shellSource?.trim() ? "`shell.duet` wraps" : "There's no `shell.duet` yet: one would wrap"} every page (navigation, header, footer).`
    : ""}
- A component used in more than one place goes in \`components/<PascalCaseName>.duet\` (at most 20), then is used by name like a built-in.
- How messages from actions look (ShowMessage, a failed order) is \`config.json\`'s \`notice\`: \`{ "background": "danger",
  "color": "primaryInk", "position": "top", "seconds": 3 }\`. Light/dark is \`ToggleDarkMode()\` (an action) and \`isDarkMode()\`.
- Animations and maps come from the Library (\`Lottie\`, \`GoogleMap\`): a project can't write its own Dart or React. When
  something can't be built with Duet and the Library, say so and suggest Add component → Request a component.
- Don't create other files or folders than those below. Read only the files a change needs, starting from the focus
  note's file. Never Grep or Read CLAUDE.md: it's all in front of you.
- A name the index below doesn't have doesn't exist (there's no IconButton: an icon-only button is
  \`Button(icon: …, ariaLabel: …)\`). When the person names something the project doesn't have (an image, a page, a
  value), say so and ask, after one search at most. A logo is the store's, \`store.logo_url\` (shown with
  \`Image(src: store.logo_url, …, fallback: ImageFallback.initials)\`).

## How to make a change

1. Where: each message starts with a \`<studio-focus>\` note (the file the person has open, their line, the widget
   there: almost always what "this", "here" or "the button" means; never mention the note) and that file's
   \`<studio-outline>\` (a line per widget, \`#id Lline Name(its own arguments)\`): don't outline it again. \`outline\`
   other files rather than reading them whole. \`selection\` asks Studio what's selected now; \`select\` shows the
   person a widget, \`open\` a file.
2. With what: the index below names everything. \`lookup\` a widget before its first use in a conversation (its
   parameters, a usage line and its rules) rather than guessing; it takes ${lookupKinds()}.
   \`search\` finds a name by words; \`example\` shows a whole source.
3. Make it with Studio's tools, by id: \`insert\`, \`replace\`, \`remove\`, \`move\`, \`set\` (a widget's own arguments) and
   \`wrap\`. Each is checked first and refused, with why, if it would break the page; ids change after each edit, and each
   answer shows the new ones. Several small calls, not one rewrite. \`check\` tries Duet text, or the project, without writing.
4. Read and Edit only for what the tools don't do: states, options, \`pages.json\`, \`config.json\`, or a source that
   doesn't parse.

## Files

${files}

## Duet in brief

A file is a header call and then blocks, with no commas between them:

\`\`\`
Component(id: "acme/dish-card", name: "DishCard", kind: Kind.section, description: "A dish, passed in.")

Options(
  product<Product>(required: true),
  title: String(label: "Title", maxLength: 40, default: "Today's pick"),
)

State(
  expanded: Bool(default: false),
)

Build(
  Column(gap: Space.sm, children: [Text(child: options.title), Text(child: options.product.name)])
)
\`\`\`

Inside a block, entries are comma separated, read by name (\`state.expanded\`, \`options.title\`). Calls take named
arguments, lists are \`[a, b]\`, strings interpolate \`\${expression}\`, and expressions have \`a ? b : c\`, comparisons and
the functions. A page is \`Page(name:, route:, seo:)\` with its data in \`usingServer\`/\`usingClient\`: \`lookup(["page"])\`.

## Index

${namesIndex()}
${custom ? `\nThis project's own tokens (config.json):\n${custom}\n` : ""}`;
}

/**
 * The DSL's full reference, as the session's docs/ pages: a page per group
 * of widgets, the functions, and examples. The same for every project.
 */
export function claudeReference(examples: { name: string; source: string }[] = []): WorkspaceFile[] {
  // The examples in the form Studio writes.
  examples = examples.map((example) => ({ ...example, source: toBlockSource(example.source) }));
  const pages = [...groupsOf(constructors)].map(([group, items]) => ({
    path: referencePath(group),
    content: `# ${group} widgets\n\n${REFERENCE_KEY}\n\n${referenceLines(items)}`,
  }));
  pages.push({ path: FUNCTIONS_PATH, content: `# Functions\n\n${REFERENCE_KEY}\n\n${referenceLines(functions)}` });
  pages.push({
    path: DATA_PATH,
    content: `# Data types\n\nEach type expressions reach, and its fields (\`store.logo_url\`, \`product.name\`).\n\n${[...dataTypes()].map(([type, fields]) => `- ${type}: ${fields.join(", ")}`).join("\n")}\n`,
  });
  if (examples.length)
    pages.push({
      path: EXAMPLES_PATH,
      content: `# Examples\n\n${examples.map((example) => `## ${example.name}\n\n\`\`\`\n${example.source.trim()}\n\`\`\``).join("\n\n")}\n`,
    });
  return pages;
}

/**
 * Claude Code's settings for the session: only this folder, edits only, and
 * Studio's checker after every edit (its problems come back to Claude). No
 * shell, no web.
 */
/** The desktop app puts the bundled checker's real command line in place of this. */
export const CHECK_PLACEHOLDER = "__UPSKALE_CHECK__";

/** What a quick edit answers when the request is more than one: Studio then sends it to the full session. */
export const QUICK_ESCALATE = "This needs the full editor.";

/**
 * A quick edit's whole prompt, in place of Claude Code's and CLAUDE.md: a
 * text or an argument changed on the open page, by the outline it's sent,
 * with Studio's tools only. A few thousand tokens a step instead of ten.
 */
export const QUICK_PROMPT = `You make small edits to an Upskale Studio page, written in Duet, Studio's language, with Studio's tools only.

The message has a <studio-focus> note (the open file and the cursor's line) and a <studio-outline> of that file: a line per widget, \`#id Lline Name(its own arguments)\`. Find the widget the person means there, then change it in one call:
- \`set\`: change, add or remove a widget's own arguments, each as Duet text: \`"New text"\`, \`FontWeight.bold\`, \`Space.lg\`, \`Color.primary\`; null removes one. A Text's words are its \`child\`.
- \`replace\`: put a different widget in its place.
Use design tokens (Color.*, Space.*, Radius.*, FontSize.*, FontWeight.*), never raw colours or pixel sizes. Strings are in double quotes.

A tool refuses a change that would break the page, and says why: fix it and try once more. If the request isn't a small edit to one or two widgets on this page (new sections, other pages, states, data), don't attempt it: reply only "${QUICK_ESCALATE}"

Reply in one short sentence: what you changed. No preamble.`;

/** The most a request can be and still go to a quick edit first. */
const MAX_QUICK_REQUEST = 200;

/**
 * Whether a request goes to a quick edit first: short, one line, and with
 * the open file's outline to work from. A quick edit that finds it's more
 * hands it to the full session (QUICK_ESCALATE).
 */
export function quickRequest(message: string, outline: string): boolean {
  return Boolean(outline) && message.length <= MAX_QUICK_REQUEST && !message.includes("\n");
}

export function claudeSettings(checkCommand = CHECK_PLACEHOLDER) {
  return {
    permissions: {
      // Studio's own tools too: a session run elsewhere (foreman, a terminal)
      // reads these settings, and shouldn't ask before each of them.
      allow: ["Read", "Edit", "Write", "MultiEdit", "Glob", "Grep", "mcp__studio"],
      deny: [
        "Bash",
        "PowerShell",
        "WebFetch",
        "WebSearch",
        "NotebookEdit",
        "Read(.claude/**)",
        "Edit(.claude/**)",
        "Write(.claude/**)",
        "Edit(CLAUDE.md)",
        "Write(CLAUDE.md)",
        "Edit(docs/**)",
        "Write(docs/**)",
      ],
      defaultMode: "acceptEdits",
    },
    hooks: {
      PostToolUse: [{ matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: checkCommand }] }],
    },
  };
}
