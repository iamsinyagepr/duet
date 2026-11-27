// Synced from Upskale Studio (upskaleapp/src/lib/studio/claudeWorkspace.ts). Edit it there, then npm run sync.
import { toBlockSource } from "./blockSource";
import { ensurePageFields } from "./pageSource";
import { DART_CONFIG_PATH, DART_PROJECT_PATH, dartProjectProblem } from "./dartComponents";
import { COMPONENT_PREFIX, SHELL_ID, validAppFiles } from "./appFiles";
import { bindingFields, rootBindingTypes } from "./dataBindings";
import { analyzeComponents, analyzeSource } from "./languageService";
import { componentReferences } from "./projectComponents";
import { validStudioConfig, withProjectConfig, type StudioConfig } from "./projectConfig";
import { constructors, functions, tokenFamilies, type ReferenceEntry } from "./registry";
import { WIDGET_RULES } from "./widgetRules";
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
 *   CLAUDE.md              the rules, this project, and an index of the DSL, regenerated each session
 *   docs/reference.md      the DSL's full reference, read by Claude only when it needs a part
 *
 * CLAUDE.md goes with every message, so it stays short; the reference (most
 * of the words) costs only what Claude reads of it.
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

/**
 * Every data type expressions reach (from the root bindings, two levels in),
 * each with its fields: `Store`: id, name, logo_url…
 */
function dataTypes(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const visit = (type: unknown, depth: number) => {
    if (typeof type !== "string" || depth > 2) return;
    const base = type.replace(/\s*\|\s*(null|undefined)/g, "").replace(/\[\]$/, "").trim();
    if (seen.has(base)) return;
    const fields = bindingFields(base);
    if (!Object.keys(fields).length) return;
    seen.set(base, Object.keys(fields));
    for (const field of Object.values(fields)) visit(field.type, depth + 1);
  };
  for (const type of Object.values(rootBindingTypes)) visit(type, 0);
  return seen;
}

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

function groupsOf(entries: ReferenceEntry[]): Map<string, ReferenceEntry[]> {
  const groups = new Map<string, ReferenceEntry[]>();
  for (const entry of entries) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  return groups;
}

/**
 * One line per group: each name with its required parameters, and the page
 * of the reference that documents them (the index in CLAUDE.md). pathOf is
 * the group's page; one path for all (the functions) is said once, after.
 */
function indexLines(entries: ReferenceEntry[], pathOf: (group: string) => string): string {
  return [...groupsOf(entries)]
    .map(([group, items]) => `- ${group} (\`${pathOf(group)}\`): ${items.map((item) => (item.required.length ? `${item.name}(${item.required.join(", ")})` : item.name)).join(", ")}`)
    .join("\n");
}

function referenceLines(items: ReferenceEntry[]): string {
  const out: string[] = [];
  for (const item of items) {
    const params = Object.entries(item.parameters)
      .map(([name, type]) => `${name}${item.required.includes(name) ? "!" : ""}: ${type}`)
      .join(", ");
    out.push(`- **${item.name}**(${params}): ${item.description}`, `  \`${item.usage}\``);
    // Where it can go and what it needs together, as the checker holds it.
    for (const rule of WIDGET_RULES[item.name] ?? []) out.push(`  Rule: ${rule.rule} Right: \`${rule.right}\``);
  }
  return out.join("\n") + "\n";
}

/**
 * CLAUDE.md for the session: what the folder is, the rules, and the whole
 * DSL reference, generated from Studio's own registry so it can't drift from
 * what the editor accepts.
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
  // Families with the same names (the icon sets) are listed once, together.
  const families = new Map<string, string[]>();
  for (const [family, names] of Object.entries(tokenFamilies)) families.set(names.join(","), [...(families.get(names.join(",")) ?? []), family]);
  const tokens = [...families]
    .map(([joined, group]) => {
      const names = joined.split(",");
      if (group.length === 1) return `- **${group[0]}**: ${names.map((name) => `${group[0]}.${name}`).join(", ")}`;
      return `- ${group.map((family) => `**${family}**`).join(", ")} (the same names in each: \`${group[0]}.${names[0]}\`, \`${group[1]}.${names[0]}\`…): ${names.join(", ")}`;
    })
    .join("\n");
  const bindings = Object.entries(rootBindingTypes)
    .map(([name, type]) => `- \`${name}\`: ${Array.isArray(type) ? `{ ${type.join(", ")} }` : type}`)
    .join("\n");
  const custom = project.config
    ? Object.entries(project.config)
        .filter(([, value]) => value && typeof value === "object")
        .map(([group, value]) => `- ${group}: ${Object.keys(value as object).join(", ")}`)
        .join("\n")
    : "";
  return `# ${project.name}: an Upskale Studio project

You are editing one Upskale Studio ${app ? "app" : "component"} project, "${project.name}"${project.description ? `: ${project.description}` : ""}.
This folder is the whole project, and the only thing you work on. Upskale Studio's editor has it open:
every file you save appears in its live preview as an unsaved change, and the person decides what to keep.

## Rules

- Write Studio's component DSL (\`.duet\`), described below. Nothing else runs here: no HTML, CSS, JavaScript or Dart.
- After every edit, Studio's own checker runs on the folder and reports problems back to you. Fix every one before moving on:
  a page with an error doesn't render in Studio.
- Use design tokens (\`Color.primary\`, \`Space.md\`, \`Radius.lg\`), never raw colours or pixel sizes. Colours live in \`config.json\`.
- Keep each source under 64 KB.${app
    ? `
- A new page is a file in \`pages/\` plus an entry in \`pages.json\` (\`id\` lowercase-with-dashes matching the file name, a \`name\`, a unique \`path\` starting with \`/\`). Exactly one page has \`"entry": true\`.
- ${project.shellSource?.trim() ? "`shell.duet` wraps" : "There's no `shell.duet` yet: one would wrap"} every page (navigation, header, footer).`
    : ""}
- A component the project needs in more than one place goes in \`components/<PascalCaseName>.duet\` (at most 20), and is then used by name like any built-in.
- How the messages actions show look (ShowMessage, a failed order) is \`config.json\`'s \`notice\`: \`{ "background": "danger",
  "color": "primaryInk", "position": "top", "seconds": 3 }\` (colour tokens the project has; position top or bottom; 1–10 seconds).
- A light/dark switch is \`ToggleDarkMode()\` (an action: the app, the website and the preview switch for the rest of the
  visit, with Config's dark palette), and \`isDarkMode()\` reads which is on: \`Button(label: isDarkMode() ? "Light mode" :
  "Dark mode", onTap: ToggleDarkMode())\`, \`Icon(name: isDarkMode() ? Icons.sun : Icons.moon)\`.
- For an animation or a map, use the Library: \`Lottie(src: "https://…")\` and \`GoogleMap(latitude:, longitude:, markers: [MapMarker(...)])\`
  (docs/library.md). Upskale builds and reviews these for the app, the website and the preview; a project can't write
  its own Dart or React. When something can't be built with Duet and the Library, say so plainly and suggest the person
  asks for it with Add component → Request a component.
- Don't create other files or folders: Studio only reads the ones listed below. Don't edit \`docs/\`.
- Read only the files a change needs. Start from the file in the focus note and the components it uses; the file list
  below is enough to know what else exists, so don't read every page to "understand the project" first.
- Read only the reference page you need (each group's page is named in the index below), never all of \`${REFERENCE_DIR}/\`.
- This file is already in front of you, all of it: never Grep or Read CLAUDE.md. Every widget, icon and token is listed
  below; one that isn't listed doesn't exist (there's no IconButton: an icon-only button is \`Button(icon: …, ariaLabel: …)\`).
- When the person names something the project doesn't have and this file doesn't list (an image, a page, a value), say
  so and ask, after one search at most: don't hunt for it. A logo is the store's, \`store.logo_url\` (set in the store
  editor, shown with \`Image(src: store.logo_url, …, fallback: ImageFallback.initials)\`); the app's own icon (its
  App identity) is the launcher icon, not something a page can show.

## How to make a change

Most changes are a puzzle: adding, removing, moving or replacing widgets, or changing their arguments. Work it out in that order:

1. Which widgets it's about: the focus note's file and line, and that file's outline (a line per widget, each with an
   id like \`#12\`), which comes with the message as \`<studio-outline>\`: don't outline that file again. Use \`outline\`
   for other files instead of reading them whole; Read only the lines you need beyond an outline.
2. Which widgets it needs: the index below, and the reference page for any you haven't used in this conversation.
3. Make it with Studio's tools, by id: \`insert\`, \`replace\`, \`remove\`, \`move\`, \`set\` (a widget's own arguments) and \`wrap\`.
   Each is checked before it's written and refused, with why, if it would break the page; ids change after each edit,
   and each answer shows the new ones around what changed. Do several small changes as several calls, not one rewrite.
4. Use Read and Edit only for what the tools don't do: states, options, \`pages.json\`, \`config.json\`, or a source that
   doesn't parse.
- Each message starts with a \`<studio-focus>\` note from Studio: the file the person has open, the line their cursor
  (or selection) is on, and the widget there. That's what they're looking at, so it's almost always what they mean
  by "this", "here" or "the button": open that file first, at that line, and look elsewhere only when the request
  needs it. Never mention the note itself.

## Files

${files}

## The DSL

A file is a header call and then blocks, with no commas between them (Duet's block form):

\`\`\`
Component(id: "acme/dish-card", name: "DishCard", kind: Kind.section, description: "A dish, passed in.")

Options(
  product<Product>(required: true),
  title: String(label: "Title", maxLength: 40, default: "Today's pick"),
  onTap: Action(label: "When tapped"),
)

State(
  expanded: Bool(default: false),
)

Build(
  Column(gap: Space.sm, children: [Text(child: options.title), Text(child: options.product.name)])
)
\`\`\`

A component's blocks: \`Options\` (data as \`name<Type>(required: …)\`, \`name<Type[]>()\`; others \`name: String(…)\`,
\`Number\`, \`Bool\`, \`Color\`, \`Enum\`, \`Slot\` (another component) or \`Action\`), \`State\` (\`name: String(default: …)\`,
\`Number\`, \`Bool\`), \`Parts\` (\`name: <widget>\`, placed with \`Use(part: "name")\`), and \`Build(<widget>)\`, or for several
layouts \`Variants(compact: Variant(label: "Compact", options: Options(…), Build(…)), …)\` with \`defaultVariant:\` in the header.
An entry's name is its name: \`state.expanded\`, \`options.title\`. Inside a block, entries are comma separated.
Calls take named arguments (\`Text(child: "Hi", style: TextStyle.title)\`), lists are \`[a, b]\`, strings interpolate \`\${expression}\`,
and expressions support \`state.name\`, \`a ? b : c\`, comparisons and the functions listed below.

Below is every widget and function, with its required parameters and the reference page that has each one's full
parameters, types and a usage line. Before using a widget for the first time in a conversation, read its entry on
that page (Grep the page for \`**Name**\`) rather than guessing parameters. Short example components are in
\`${EXAMPLES_PATH}\`, for when the shape of a whole source is the question.

### Widgets

${indexLines(constructors, referencePath)}

### Functions

${indexLines(functions, () => FUNCTIONS_PATH)}

## Design tokens

${tokens}
${custom ? `\nThis project's own tokens (config.json):\n${custom}\n` : ""}
## Pages and components

A page file is a \`Page(name:, route:, seo:)\` header and then its blocks; it has no options, variants, kind,
description or dsl:

\`\`\`
Page(name: "Dish", route: Route(path: "/dishes/$dish"), seo: Seo(title: "\${dish.name}", schema: Schema.product(of: dish)))

usingServer(
  dish<Product>(src: Tenant.product(id: route.dish)),
  store<Store>(src: Tenant.store(store: dish.store_id)),
)

usingClient(
  stores<Store[]>(src: Tenant.stores()),
)

State(
  quantity: Number(default: 1),
)

Build(
  Column(gap: Space.md, children: [Text(child: dish.name), DishCard(product: dish)])
)
\`\`\`

\`usingServer\` is data the website fetches on its server and renders into the page (the SEO can read it);
\`usingClient\`, data the browser fetches once the page shows (it can read server data, not the other way). A website
sends each import with only the fields its page (and the components it places) reads; a record handed whole to an
action (AddToCart, ChooseStore) or read whole is sent whole. Each entry
is \`name<Type>(src: …)\`, read by its name (\`dish.name\`). For \`Tenant.…\` (the business's API; the Page group of the
reference lists them) the type is the source's: \`Tenant.stores()\` is \`<Store[]>\` (its list), \`Tenant.product()\`
\`<Product>\`; the checker says when it isn't. \`Http(url: ..., params: [Param(...)])\` reads another API, typed as one of
the API's types or \`<Json>\`, with \`select:\` for a part of the answer. \`Client.…\` is what the app itself holds,
read live as it changes, in \`usingClient\` only and without parameters: \`cart<Cart>(src: Client.cart())\` (lines,
count, total_cents), \`Client.store()\` (the chosen store), \`Client.stores()\` (StoreSearch: results, loading),
\`Client.location()\` (label, latitude, longitude, set, locating, error, places, cities), \`Client.checkout()\` (the
choices and their quote), \`Client.session()\` (signed_in, signing_in, error), \`Client.choices()\` (the open product's
option groups) and \`Client.review()\`. Nothing is assumed: a name that isn't imported is an error, and the checker
says which import to add. Each parameter says where its value comes
from: \`route.x\` (a $param of the path), \`query.x\`, \`site.store\`, an earlier entry's field (\`dish.store_id\`) or
a value. pages.json only names pages: their route, data and SEO are in their files.

A store's own pages carry the store in their address and read it on the server: the menu at \`/stores/$storeId\`, a
product at \`/stores/$storeId/products/$productId\`, \`/stores/$storeId/cart\` and \`/stores/$storeId/checkout\`, each with
\`store<Store>(src: Tenant.store(store: route.storeId))\` first in usingServer (not Client.store()), so the store and its
currency are in the first render. Route.menu / Route.cart / Route.checkout fill $storeId themselves.

A route may declare its search params, \`?city=\` in its address:
\`Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1)))\`, read by its data as
\`query.city\` (one it doesn't declare is a mistake; one the address doesn't give is its default). A
\`Navigate(to: "/stores", search: Search(city: state.city))\` passes them. In \`Seo(...)\`, \`sitemap: false\` leaves the page
out of the website's sitemap.xml, and \`index: false\` asks search engines not to index it.

A component never has a route or data of its own: what it shows of a page's data comes in through a typed option
(\`product<Product>(required: true)\` in its Options), read as \`options.product.name\` and passed where it's placed
(\`DishCard(product: dish)\`). A component may import the customer's own data in its own \`usingClient\`
(\`cart<Cart>(src: Client.cart())\`, for a header's cart count); anything else a page passes it.

## Names every file can read without importing them

${bindings}

Each type's fields are in \`${DATA_PATH}\` (Grep it for the type, like \`Store:\`). The store's, which brand a page
(its logo, banner, colours, address), are: ${(dataTypes().get("Store") ?? []).join(", ")}.
`;
}

const REFERENCE_KEY = "`!` marks a required parameter. Each entry: **Name**(parameters): what it is, then a usage line.";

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
      allow: ["Read", "Edit", "Write", "MultiEdit", "Glob", "Grep"],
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
