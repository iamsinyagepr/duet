/**
 * A Duet project as a folder, the way the Duet CLI keeps it, and back:
 *
 *   duet.json                 name, description, entry, theme, transitions…
 *   pages/<id>.duet           an app's pages: the file name is the page's id
 *   components/<Name>.duet    the project's own components
 *   shell.duet                the shared shell (optional)
 *   lib.duet                  a Let(...) block everything can read (optional)
 *   main.duet                 a single-component project's one source
 *   messages/<language>.json  what t("key") says in each language
 *
 * The TypeScript twin of the CLI's project.LoadWith (project/project.go),
 * which turns the same folder into the same project the compilers take.
 *
 * The folder is the person's: Studio changes only what it edits. Writing
 * back merges into the duet.json already there (keys Studio doesn't know,
 * like site, providers and packages, stay as they are), and only ever
 * writes or removes Studio's own sources; custom/, public/ and anything else
 * in the folder is never touched.
 */
import { DATA_FILE_PATH } from "./pageData";
import { COMPONENT_PREFIX, SHELL_ID } from "./appFiles";
import { syncPage } from "./pageSource";
import { literalValue, parseSource } from "./parser";
import { defaultStudioConfig, type StudioConfig } from "./projectConfig";
import { isPackageFile, readFolderPackages } from "./packages";
import type { StudioAppFiles, StudioPage } from "./types";
import type { DuetMessages } from "./duetMessages";

export interface FolderFile {
  /** Relative to the project folder, forward slashes: "pages/home.duet". */
  path: string;
  content: string;
}

/** What a folder's project is: its sources and settings, as Studio keeps a project. */
export interface FolderProject extends StudioAppFiles {
  name: string;
  description: string;
  source: string;
}

const CONFIG = "duet.json";
const LEGACY_CONFIG = "flux.json";
const PAGE_ID = /^[a-z][a-z0-9-]{0,59}$/;
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]{0,59}$/;

/** Whether a folder's file is one Studio reads: its settings, sources and messages. */
export function isFolderProjectFile(path: string): boolean {
  return (
    path === CONFIG ||
    path === LEGACY_CONFIG ||
    /^(main|shell|lib|types)\.(duet|flx)$/.test(path) ||
    /^(pages|components)\/[A-Za-z0-9_-]+\.(duet|flx)$/.test(path) ||
    /^messages\/[A-Za-z0-9_-]+\.json$/.test(path) ||
    DATA_FILE_PATH.test(path) ||
    isPackageFile(path)
  );
}

/** The folder's sources by their name in it ("pages/home"), a Flux project's .flx read as .duet. */
function sourcesOf(files: FolderFile[]): Map<string, { path: string; content: string }> {
  const out = new Map<string, { path: string; content: string }>();
  for (const file of files) {
    if (isPackageFile(file.path)) continue; // a package's: readFolderPackages reads it
    const match = /^(.+)\.(duet|flx)$/.exec(file.path);
    if (!match) continue;
    const base = match[1];
    // Positions are counted in the source as written: Windows line endings would shift every one after them.
    const content = file.content.replace(/\r\n/g, "\n");
    const existing = out.get(base);
    if (existing && existing.path.endsWith(".duet")) continue;
    out.set(base, { path: file.path, content });
  }
  return out;
}

/** A page's name from its Page(name: …) header, if it has one. */
function pageName(source: string): string | undefined {
  const root = parseSource(source).root;
  const name = root?.name === "Page" ? root.args.name : undefined;
  const value = name ? literalValue(name) : undefined;
  return typeof value === "string" && value.trim() ? value : undefined;
}

/** A theme with what it leaves out taken from Studio's defaults; token groups merge key by key. */
function withDefaults(theme: unknown): StudioConfig {
  const base = defaultStudioConfig() as unknown as Record<string, unknown>;
  if (!theme || typeof theme !== "object") return base as unknown as StudioConfig;
  for (const [key, value] of Object.entries(theme as Record<string, unknown>)) {
    const into = base[key];
    if (into && typeof into === "object" && !Array.isArray(into) && value && typeof value === "object" && !Array.isArray(value))
      base[key] = { ...(into as object), ...(value as object) };
    else base[key] = value;
  }
  return base as unknown as StudioConfig;
}

/** The theme as duet.json keeps it: only what differs from the defaults. */
function withoutDefaults(config: StudioConfig): Record<string, unknown> | undefined {
  const defaults = defaultStudioConfig() as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config as unknown as Record<string, unknown>)) {
    const fallback = defaults[key];
    if (value && typeof value === "object" && !Array.isArray(value) && fallback && typeof fallback === "object") {
      if (Object.keys(value).length) out[key] = value;
    } else if (JSON.stringify(value) !== JSON.stringify(fallback)) out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

/** duet.json (or a Flux project's flux.json) as an object, or {} when there's none. */
export function folderSettings(files: FolderFile[]): Record<string, unknown> {
  const file = files.find((f) => f.path === CONFIG) ?? files.find((f) => f.path === LEGACY_CONFIG);
  if (!file) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content);
  } catch (error) {
    throw new Error(`${file.path} isn't valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${file.path} must be an object of settings.`);
  return parsed as Record<string, unknown>;
}

/** Whether a folder holds a Duet project: its duet.json (or flux.json). */
export function isDuetFolder(files: FolderFile[]): boolean {
  return files.some((file) => file.path === CONFIG || file.path === LEGACY_CONFIG);
}

/**
 * A folder's project, as project.LoadWith reads it: pages (their names and
 * routes from their own sources), components, shell, lib, messages and the
 * settings duet.json gives. Throws, with what to fix, for a folder the CLI
 * would refuse too.
 */
export function readProjectFolder(files: FolderFile[], folderName: string): FolderProject {
  const settings = folderSettings(files);
  const sources = sourcesOf(files);
  const text = (key: string) => (typeof settings[key] === "string" ? (settings[key] as string) : "");
  const transitions = (settings.transitions && typeof settings.transitions === "object" ? settings.transitions : {}) as Record<string, string>;
  const project: FolderProject = {
    name: text("name") || folderName,
    description: text("description"),
    source: "",
    shellSource: "",
  };
  if (settings.theme !== undefined) project.config = withDefaults(settings.theme);

  const pages: StudioPage[] = [];
  const components: Record<string, string> = {};
  for (const [base, file] of [...sources].sort(([a], [b]) => a.localeCompare(b))) {
    const page = /^pages\/(.+)$/.exec(base);
    if (page) {
      const id = page[1];
      if (!PAGE_ID.test(id) || id === SHELL_ID)
        throw new Error(`${file.path}: a page's file name is its id: lowercase letters, digits and dashes, starting with a letter.`);
      const read = syncPage({ id, name: id, path: id === "home" ? "/" : `/${id}`, source: file.content });
      pages.push({
        ...read,
        name: pageName(file.content) ?? id,
        ...(transitions[id] ? { transition: transitions[id] as StudioPage["transition"] } : {}),
      });
      continue;
    }
    const component = /^components\/(.+)$/.exec(base);
    if (component) {
      if (!COMPONENT_NAME.test(component[1]))
        throw new Error(`${file.path}: a component's file name is its name: a capital letter, then letters and digits.`);
      components[component[1]] = file.content;
    }
  }
  if (Object.keys(components).length) project.componentSources = components;
  // packages/<name>/: the Duet packages duet.json uses, read-only.
  const packages = readFolderPackages(files, settings.use);
  // A name one of them gives that the project has too is a conflict, shown
  // where it's fixed (withPackages), not a folder that won't open.
  if (packages.length) project.packages = packages;
  const shell = sources.get("shell");
  if (shell) project.shellSource = shell.content;
  const lib = sources.get("lib");
  if (lib) project.libSource = lib.content;
  const types = sources.get("types");
  if (types) project.typesSource = types.content;
  // data/*.json: the data files pages read (File(path: …)), as they are.
  const dataFiles = Object.fromEntries(files.filter((file) => DATA_FILE_PATH.test(file.path)).map((file) => [file.path, file.content]));
  if (Object.keys(dataFiles).length) project.dataFiles = dataFiles;

  const messages: DuetMessages = {};
  for (const file of files) {
    const language = /^messages\/([A-Za-z0-9_-]+)\.json$/.exec(file.path)?.[1];
    if (!language) continue;
    try {
      messages[language] = JSON.parse(file.content);
    } catch {
      throw new Error(`${file.path} isn't valid JSON.`);
    }
  }
  if (Object.keys(messages).length) project.messages = messages;
  if (text("language")) project.defaultLanguage = text("language");
  const providers = (settings.providers ?? {}) as Record<string, unknown>;
  if (providers.auth && typeof providers.auth === "object") project.auth = providers.auth as FolderProject["auth"];

  const main = sources.get("main");
  if (pages.length) {
    if (main) throw new Error("main.duet is a single-component project's source; this project has pages/: move it into pages/ or components/.");
    project.pages = pages;
    project.entryPageId = text("entry") || (pages.some((p) => p.id === "home") ? "home" : pages[0].id);
  } else if (main) {
    project.source = main.content;
  } else {
    throw new Error("Nothing to open: the folder needs pages/<id>.duet (an app or a website) or main.duet (one component).");
  }
  return project;
}

/**
 * The folder's files for a project: duet.json merged into the settings
 * already there (`settings`, from folderSettings), and every source Studio
 * keeps. What it doesn't keep (custom/, public/…) isn't among them, so it's
 * never written over.
 */
export function projectFolderFiles(project: FolderProject, settings: Record<string, unknown> = {}): FolderFile[] {
  const files: FolderFile[] = [];
  const next: Record<string, unknown> = { ...settings, name: project.name };
  if (project.description) next.description = project.description;
  else delete next.description;
  const theme = project.config ? withoutDefaults(project.config) : undefined;
  if (theme) next.theme = theme;
  else delete next.theme;
  if (project.defaultLanguage) next.language = project.defaultLanguage;
  else delete next.language;

  const pages = project.pages ?? [];
  if (pages.length) {
    const defaultEntry = pages.some((p) => p.id === "home") ? "home" : pages[0].id;
    if (project.entryPageId && project.entryPageId !== defaultEntry) next.entry = project.entryPageId;
    else delete next.entry;
    const transitions: Record<string, string> = {};
    for (const page of pages) {
      if (page.transition) transitions[page.id] = page.transition;
      files.push({ path: `pages/${page.id}.duet`, content: page.source });
    }
    if (Object.keys(transitions).length) next.transitions = transitions;
    else delete next.transitions;
  } else {
    delete next.entry;
    delete next.transitions;
    files.push({ path: "main.duet", content: project.source });
  }
  for (const [name, source] of Object.entries(project.componentSources ?? {})) files.push({ path: `components/${name}.duet`, content: source });
  if (project.shellSource?.trim()) files.push({ path: "shell.duet", content: project.shellSource });
  if (project.libSource?.trim()) files.push({ path: "lib.duet", content: project.libSource });
  if (project.typesSource?.trim()) files.push({ path: "types.duet", content: project.typesSource });
  for (const [path, content] of Object.entries(project.dataFiles ?? {})) if (DATA_FILE_PATH.test(path)) files.push({ path, content });
  for (const [language, table] of Object.entries(project.messages ?? {}))
    files.push({ path: `messages/${language}.json`, content: JSON.stringify(table, null, 2) + "\n" });
  // name first, then the rest as they were.
  const { name, ...rest } = next;
  files.unshift({ path: CONFIG, content: JSON.stringify({ name, ...rest }, null, 2) + "\n" });
  return files;
}

/** The documents a folder project has, by session path → Studio's document id (for opening one). */
export function documentIdOf(path: string): string | undefined {
  if (path === "main.duet") return "";
  if (path === "shell.duet") return SHELL_ID;
  const page = /^pages\/([a-z][a-z0-9-]*)\.duet$/.exec(path);
  if (page) return page[1];
  const component = /^components\/([A-Za-z0-9]+)\.duet$/.exec(path);
  return component ? COMPONENT_PREFIX + component[1] : undefined;
}

/**
 * What to change in a folder to go from `before` (what's there) to `after`
 * (what the project is now): files whose content differs, and Studio's own
 * sources it no longer has. Nothing else in the folder is ever removed.
 */
export function folderChanges(before: FolderFile[], after: FolderFile[]): { write: FolderFile[]; remove: string[] } {
  const was = new Map(before.map((file) => [file.path, file.content.replace(/\r\n/g, "\n")]));
  const write = after.filter((file) => was.get(file.path) !== file.content);
  const keep = new Set(after.map((file) => file.path));
  const removable = /^(main|shell|lib|types)\.duet$|^(pages|components)\/[A-Za-z0-9_-]+\.duet$|^messages\/[A-Za-z0-9_-]+\.json$/;
  const remove = before.map((file) => file.path).filter((path) => removable.test(path) && !keep.has(path));
  return { write, remove };
}
