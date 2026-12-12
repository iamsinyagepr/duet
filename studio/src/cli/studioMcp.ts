/**
 * Studio's structural tools as an MCP server (stdio), for Claude Code in a
 * Studio project's session (src-tauri/src/claude.rs):
 *
 *   upskale-studio studio-mcp <folder>
 *
 * Each call reads the project from the session folder, makes its change
 * through src/lib/studio/studioTools.ts (which refuses one that would break
 * the project) and writes back only the file it changed, which Studio's
 * watch on the folder brings into the editor like any of Claude's saves.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { checkWorkspace, formatProblems, type WorkspaceFile } from "../lib/studio/claudeWorkspace";
import { formatImportNotes, importFlutter } from "../lib/studio/flutterImport";
import { withTheme } from "../lib/studio/flutterTheme";
import type { StudioConfig } from "../lib/studio/projectConfig";
import { example, lookup, search } from "../lib/studio/studioLookup";
import { applyTool, checkTool, idAt, isSourcePath, outline, rangeOfId, type ToolEdit, type ToolResult } from "../lib/studio/studioTools";
import { bridgeCall, handleMessage, type ToolAnswer, type ToolSpec } from "./consoleMcp";

// Each tool repeats these in its schema, with every step: kept to a few
// words (CLAUDE.md says what files and ids are; a wrong one is answered with why).
const file = { type: "string", description: "A source, like pages/home.duet." };
const node = { type: "string", description: "Outline id, like #12." };
const widget = { type: "string", description: 'Duet, like Text(child: "Hi").' };
const placement = { type: "string", enum: ["inside", "before", "after"] };

export const STUDIO_TOOLS: ToolSpec[] = [
  {
    name: "outline",
    description:
      "A source's widget tree, a line per widget: `#id Lline Name(its own arguments)`, nested by indent; `children: [3]` counts what's inside. Read this before a page's whole source. Ids are what the other tools take, and change after each edit.",
    inputSchema: { type: "object", properties: { file, node: { ...node, description: "Only this widget and what's inside it." } }, required: ["file"] },
  },
  {
    name: "insert",
    description: "Adds a widget inside, before or after another. Refused (nothing written) if it would break the project.",
    inputSchema: { type: "object", properties: { file, node, placement, widget, slot: { type: "string", description: "For inside: which slot (children, child, trigger…), when it has several." } }, required: ["file", "node", "placement", "widget"] },
  },
  {
    name: "replace",
    description: "Replaces a widget, and everything inside it, with another. Refused if it would break the project.",
    inputSchema: { type: "object", properties: { file, node, widget }, required: ["file", "node", "widget"] },
  },
  {
    name: "remove",
    description: "Removes a widget and what's inside it.",
    inputSchema: { type: "object", properties: { file, node }, required: ["file", "node"] },
  },
  {
    name: "move",
    description: "Moves a widget (with what's inside it) inside, before or after another in the same file.",
    inputSchema: { type: "object", properties: { file, node, to: { ...node, description: "The widget it goes inside, before or after." }, placement }, required: ["file", "node", "to", "placement"] },
  },
  {
    name: "set",
    description: 'Sets a widget\'s own arguments, each to Duet text (`"Hi"`, `Space.md`, `Color.primary`), or null to remove one. The rest stay as they are.',
    inputSchema: {
      type: "object",
      properties: { file, node, args: { type: "object", additionalProperties: { type: ["string", "null"] }, description: 'Like {"padding": "Space.lg", "color": null}.' } },
      required: ["file", "node", "args"],
    },
  },
  {
    name: "wrap",
    description: "Wraps a widget in a layout: Box, Column, Row, Stack, Wrap, Grid, SizedBox, Expanded, Flexible, Positioned, ScrollView, Scaffold, If, ForEach, Animate, Form or \"Tap area\". Set the wrapper's arguments after.",
    inputSchema: { type: "object", properties: { file, node, wrapper: { type: "string" } }, required: ["file", "node", "wrapper"] },
  },
  {
    name: "lookup",
    description:
      "Duet's reference for each name: a widget's or function's parameters (! required), a usage line and its rules; a group's widgets (Layout); a token family's names (Color, Icons); a data type's fields (Store); or a guide (page, routes, components, bindings). Look a widget up before its first use rather than guessing.",
    inputSchema: { type: "object", properties: { names: { type: "array", items: { type: "string" }, description: 'Like ["Image", "Color", "page"].' } }, required: ["names"] },
  },
  {
    name: "search",
    description: "Finds widgets and functions by words in their name or description, when you don't know the name: a line each.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Words, like `image carousel`." } }, required: ["query"] },
  },
  {
    name: "example",
    description: "A whole example component's source, by name; with no name, the list of examples.",
    inputSchema: { type: "object", properties: { name: { type: "string" } } },
  },
  {
    name: "check",
    description:
      "Studio's checker, writing nothing: the project's problems, or one file's; with node and widget, whether that widget would work in place of the widget there.",
    inputSchema: { type: "object", properties: { file: { ...file, description: "Only this source." }, node, widget } },
  },
  {
    name: "import_flutter",
    description:
      "Turns the Flutter app in flutter/ (flutter/lib/*.dart: GoRoute pages, widgets, State classes) into this project's pages and components, checked by Studio first. All or nothing: when anything can't be converted it writes nothing and lists each problem by file and line, to fix in flutter/ and call again. On success flutter/ is removed. mode add (default) adds its pages to the app's; replace makes them the app's only pages.",
    inputSchema: { type: "object", properties: { mode: { type: "string", enum: ["add", "replace"] } } },
  },
  {
    name: "selection",
    description: "What the person has selected in Studio right now: the file, line, widget (with its outline id) and editor. Studio must be open.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "select",
    description: "Selects a widget in Studio's editor (code, canvas and preview), to show the person what you mean or changed.",
    inputSchema: { type: "object", properties: { file, node }, required: ["file", "node"] },
  },
  {
    name: "open",
    description: "Opens a source in Studio's editor: a page, a component, the shell.",
    inputSchema: { type: "object", properties: { file }, required: ["file"] },
  },
];

/** Where a session writes the Flutter app import_flutter converts. */
export const FLUTTER_FOLDER = "flutter";

export interface ImportOutcome {
  ok: boolean;
  text: string;
  /** Files to write and paths to delete, on success. */
  write: WorkspaceFile[];
  remove: string[];
}

/**
 * import_flutter on the folder's files: the Flutter app in flutter/ as the
 * project's pages and components, merged with what's there (add) or in place
 * of its pages (replace), then Studio's checker over the result. Nothing is
 * written unless both the import and the checker are clean.
 */
export function importFlutterTool(files: WorkspaceFile[], mode: "add" | "replace" = "add"): ImportOutcome {
  const none = { write: [], remove: [] };
  const prefix = FLUTTER_FOLDER + "/";
  const dart = files.filter((file) => file.path.startsWith(prefix) && file.path.endsWith(".dart")).map((file) => ({ path: file.path.slice(prefix.length), content: file.content }));
  if (!dart.length) return { ok: false, text: `There's no Dart in ${prefix}: write the app as ${prefix}lib/main.dart, its pages and its widgets, then call import_flutter.`, ...none };
  const manifestFile = files.find((file) => file.path === "pages.json");
  if (!manifestFile) return { ok: false, text: "This project is one component (main.duet), not an app with pages: import_flutter makes an app's pages.", ...none };

  const configFile = files.find((file) => file.path === "config.json");
  let config: StudioConfig | undefined;
  try {
    config = configFile ? JSON.parse(configFile.content) : undefined;
  } catch {
    return { ok: false, text: "config.json isn't valid JSON: fix it first.", ...none };
  }
  const result = importFlutter(dart, { config });
  const notes = result.notes.map((note) => ({ ...note, path: prefix + note.path }));
  if (!result.ok)
    return { ok: false, text: `Nothing was written. Fix these in ${prefix} and call import_flutter again:\n${formatImportNotes(notes)}`, ...none };

  type Entry = { id: string; name: string; path: string; entry?: boolean };
  let current: Entry[] = [];
  try {
    current = JSON.parse(manifestFile.content);
  } catch {
    return { ok: false, text: "pages.json isn't valid JSON: fix it first.", ...none };
  }
  const imported: Entry[] = JSON.parse(result.files.find((file) => file.path === "pages.json")?.content ?? "[]");
  let manifest: Entry[];
  if (mode === "replace") manifest = imported;
  else {
    // Added pages keep the app's entry; one at a path the app has takes its place.
    const kept = current.filter((page) => !imported.some((next) => next.id === page.id || next.path === page.path));
    const replaced = current.filter((page) => !kept.includes(page));
    const entryId = current.find((page) => page.entry)?.id;
    manifest = [...kept, ...imported.map((page) => ({ ...page, entry: undefined }))].map(({ entry: _entry, ...page }) => page);
    const entry = manifest.find((page) => page.id === entryId) ?? manifest.find((page) => replaced.some((old) => old.entry && old.path === page.path)) ?? manifest.find((page) => imported.some((next) => next.entry && next.id === page.id));
    if (entry) (entry as Entry).entry = true;
  }
  const write: WorkspaceFile[] = [{ path: "pages.json", content: JSON.stringify(manifest, null, 2) + "\n" }, ...result.files.filter((file) => file.path !== "pages.json")];
  // The app's own colours and sizes, as the project's tokens.
  if (result.theme) write.push({ path: "config.json", content: JSON.stringify(withTheme(config, result.theme), null, 2) + "\n" });
  const remove = files
    .filter((file) => {
      const page = /^pages\/([^/]+)\.duet$/.exec(file.path);
      return (page && !manifest.some((entry) => entry.id === page[1])) || file.path.startsWith(prefix);
    })
    .map((file) => file.path);

  const merged = new Map(files.filter((file) => !remove.includes(file.path)).map((file) => [file.path, file.content]));
  for (const file of write) merged.set(file.path, file.content);
  const problems = checkWorkspace([...merged].map(([path, content]) => ({ path, content })));
  if (problems.length)
    return {
      ok: false,
      text: `Nothing was written: the converted project has problems Studio's checker found. This is the importer's mistake as much as yours; change the Flutter around it, or write these parts in Duet after importing the rest:\n${formatProblems(problems)}`,
      ...none,
    };
  const pages = result.files.filter((file) => file.path.startsWith("pages/")).map((file) => file.path);
  const components = result.files.filter((file) => file.path.startsWith("components/")).map((file) => file.path);
  const approximated = notes.length ? `\nApproximated (say so if one matters, and adjust it in Duet):\n${formatImportNotes(notes)}` : "";
  return {
    ok: true,
    text: `Imported ${pages.length} page${pages.length === 1 ? "" : "s"} (${pages.join(", ")})${components.length ? ` and ${components.length} component${components.length === 1 ? "" : "s"} (${components.join(", ")})` : ""}${result.theme ? ", and the app's colours and sizes into config.json" : ""}; ${prefix} is removed. From here, change them in Duet with the tools.${approximated}`,
    write,
    remove,
  };
}

/** The tools that need Studio itself (the editor), over its bridge: the rest work on the folder. */
export const LIVE_TOOLS = new Set(["selection", "select", "open"]);

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** One tool call on the folder's files: the answer, and the files it changed to write. */
export function runStudioTool(files: WorkspaceFile[], name: string, input: Record<string, unknown>): ToolResult {
  const path = text(input.file);
  if (name === "outline") return outline(files, path, input.node === undefined ? undefined : text(input.node));
  if (name === "lookup") return { ok: true, text: lookup(Array.isArray(input.names) ? input.names.map(text) : [text(input.names)]) };
  if (name === "search") return { ok: true, text: search(text(input.query)) };
  if (name === "example") return { ok: true, text: example(input.name === undefined ? undefined : text(input.name)) };
  if (name === "check") return checkTool(files, path || undefined, text(input.node) || undefined, text(input.widget) || undefined);
  const base = { node: text(input.node) };
  let edit: ToolEdit;
  const where = text(input.placement) as "inside" | "before" | "after";
  if ((name === "insert" || name === "move") && !["inside", "before", "after"].includes(where))
    return { ok: false, text: "placement is inside, before or after." };
  switch (name) {
    case "insert":
      edit = { tool: "insert", ...base, placement: where, widget: text(input.widget), slot: input.slot === undefined ? undefined : text(input.slot) };
      break;
    case "replace":
      edit = { tool: "replace", ...base, widget: text(input.widget) };
      break;
    case "remove":
      edit = { tool: "remove", ...base };
      break;
    case "move":
      edit = { tool: "move", ...base, to: text(input.to), placement: where };
      break;
    case "set": {
      const args = input.args && typeof input.args === "object" ? (input.args as Record<string, unknown>) : {};
      const entries = Object.entries(args).filter(([key, value]) => /^[A-Za-z_]\w*$/.test(key) && (value === null || typeof value === "string"));
      if (!entries.length) return { ok: false, text: 'args names each argument to set, like {"padding": "Space.lg"}.' };
      edit = { tool: "set", ...base, args: Object.fromEntries(entries) as Record<string, string | null> };
      break;
    }
    case "wrap":
      edit = { tool: "wrap", ...base, wrapper: text(input.wrapper) };
      break;
    default:
      return { ok: false, text: `No tool called ${name}.` };
  }
  return applyTool(files, path, edit);
}

/** A Dart project's one tool: Flutter's own checks. */
export const DART_TOOLS: ToolSpec[] = [
  {
    name: "analyze",
    description:
      "Runs flutter analyze on the project (after flutter pub get, offline from the packages already on this computer) and answers with what it found. Call it once you're done changing Dart, and fix the errors it reports.",
    inputSchema: { type: "object", properties: {} },
  },
];

/** The most of flutter's output an answer carries: its end, where the summary is. */
const MAX_ANALYZE_OUTPUT = 6000;

/** flutter pub get, then flutter analyze, in a Dart project's folder: what they said, and whether it's clean. */
export function analyzeDart(folder: string, flutter = process.env.UPSKALE_FLUTTER || "flutter"): ToolAnswer {
  // On Windows flutter is a .bat, which only cmd runs: its path quoted (it can
  // have spaces), the arguments fixed words of this function's own.
  const run = (args: string[]) =>
    process.platform === "win32"
      ? spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${flutter}" ${args.join(" ")}`], {
          cwd: folder,
          encoding: "utf8",
          timeout: 240_000,
          windowsHide: true,
          windowsVerbatimArguments: true,
        })
      : spawnSync(flutter, args, { cwd: folder, encoding: "utf8", timeout: 240_000 });
  const got = run(["pub", "get", "--offline"]);
  if (got.error) return { ok: false, content: `Flutter couldn't run here (${got.error.message}). Is it installed?` };
  if (got.status !== 0) {
    // Packages not on this computer yet: fetch them.
    const online = run(["pub", "get"]);
    if (online.status !== 0) return { ok: false, content: "flutter pub get failed:\n" + (online.stdout + online.stderr).slice(-MAX_ANALYZE_OUTPUT) };
  }
  const analyzed = run(["analyze", "--no-pub"]);
  const output = (analyzed.stdout + analyzed.stderr).trim();
  return { ok: analyzed.status === 0, content: output.length > MAX_ANALYZE_OUTPUT ? "…" + output.slice(-MAX_ANALYZE_OUTPUT) : output || "No issues found." };
}

/** What the editor answers `selection` with (claude-session's live tools). */
interface EditorSelection {
  file: string;
  line: number;
  offset: number;
  editor: string;
  widget?: string;
  within?: string[];
}

type Bridge = (name: string, input: unknown) => Promise<ToolAnswer>;

/**
 * A live tool: asked of the editor that has the project open, over Studio's
 * bridge. Ids go both ways as the outline numbers them, worked out here from
 * the folder (which the editor's draft matches: every save comes back to it).
 */
export async function runLiveTool(files: WorkspaceFile[], name: string, input: Record<string, unknown>, bridge: Bridge | undefined, project: string): Promise<ToolAnswer> {
  if (!bridge) return { ok: false, content: "Studio isn't open to this session: work from the files (outline, Read)." };
  if (name === "selection") {
    const answer = await bridge("selection", { project });
    if (!answer.ok) return answer;
    let selected: EditorSelection;
    try {
      selected = JSON.parse(answer.content);
    } catch {
      return { ok: false, content: "Studio answered with something unreadable." };
    }
    const id = idAt(files, selected.file, selected.offset);
    const where = selected.widget ? `${selected.widget}${id ? ` ${id}` : ""}${selected.within?.length ? `, inside ${selected.within.join(" › ")}` : ""}` : "no widget";
    return { ok: true, content: `${selected.file}:${selected.line}, ${where}, in ${selected.editor}.` };
  }
  const path = text(input.file);
  if (!isSourcePath(path)) return { ok: false, content: `${path} isn't one of the project's sources.` };
  if (name === "open") return bridge("open", { project, file: path });
  const range = rangeOfId(files, path, text(input.node));
  if (typeof range === "string") return { ok: false, content: range };
  const answer = await bridge("select", { project, file: path, from: range.from, to: range.to });
  return answer.ok ? { ok: true, content: `Selected ${range.name} ${text(input.node)} in ${path}.` } : answer;
}

export function runStudioMcp(folder: string, read: (folder: string) => WorkspaceFile[], env: NodeJS.ProcessEnv = process.env): void {
  // A Dart project (dartMode.ts) has Flutter's checks; a Duet one Studio's tools.
  const dart = existsSync(join(folder, "pubspec.yaml")) && existsSync(join(folder, "lib", "main.dart"));
  const bridge = env.UPSKALE_BRIDGE_PORT && env.UPSKALE_BRIDGE_TOKEN ? bridgeCall(Number(env.UPSKALE_BRIDGE_PORT), env.UPSKALE_BRIDGE_TOKEN) : undefined;
  const call = async (name: string, input: unknown): Promise<ToolAnswer> => {
    if (dart) return name === "analyze" ? analyzeDart(folder) : { ok: false, content: `No tool called ${name}.` };
    const files = read(folder);
    if (name === "import_flutter") {
      const mode = (input as { mode?: unknown } | undefined)?.mode === "replace" ? "replace" : "add";
      const outcome = importFlutterTool(files, mode);
      if (outcome.ok) {
        for (const file of outcome.write) {
          mkdirSync(dirname(join(folder, file.path)), { recursive: true });
          writeFileSync(join(folder, file.path), file.content);
        }
        for (const path of outcome.remove) if (path.startsWith(FLUTTER_FOLDER + "/") || isSourcePath(path)) unlinkSync(join(folder, path));
      }
      return { ok: outcome.ok, content: outcome.text };
    }
    if (LIVE_TOOLS.has(name)) return runLiveTool(files, name, (input ?? {}) as Record<string, unknown>, bridge, env.UPSKALE_PROJECT ?? "");
    const result = runStudioTool(files, name, (input ?? {}) as Record<string, unknown>);
    if (result.ok && result.files) {
      const before = new Map(files.map((f) => [f.path, f.content]));
      for (const changed of result.files)
        if (isSourcePath(changed.path) && before.get(changed.path) !== changed.content) writeFileSync(join(folder, changed.path), changed.content);
    }
    return { ok: result.ok, content: result.text };
  };
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    void handleMessage(message, dart ? DART_TOOLS : STUDIO_TOOLS, call).then((reply) => {
      if (reply) process.stdout.write(JSON.stringify(reply) + "\n");
    });
  });
}
