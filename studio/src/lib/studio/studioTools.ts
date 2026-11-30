/**
 * Studio's structural tools for Claude: a page's widget tree in a few lines
 * (outline), and changes made by place in that tree rather than as text
 * (insert, replace, remove, move, set, wrap). Most of a change to a page is a
 * puzzle of that kind, and done this way Claude reads the outline instead of
 * the whole source, and a change that would break the page is refused (with
 * why) before anything is written.
 *
 * Everything here works on the project's files as the session folder has
 * them; src/cli/studioMcp.ts serves it to Claude Code over MCP.
 */
import { checkWorkspace, formatProblems, type WorkspaceFile } from "./claudeWorkspace";
import { parseSource, type CallExpr } from "./parser";
import { componentReferences } from "./projectComponents";
import {
  callLocations,
  deleteNode,
  insertWidget,
  isWidget,
  removeArgument,
  replaceNode,
  setArguments,
  WRAPPERS,
  wrapNode,
  wrapperProblem,
  type EditContext,
  type InsertPlacement,
  type SourceEdit,
  type Wrapper,
} from "./sourceEdits";
import { moveSourceBlock } from "./sourceMoves";

/** One widget of a source, as the outline numbers it. */
interface Placed {
  id: string;
  node: CallExpr;
  depth: number;
  parent?: Placed;
}

/** A tool's answer: the files after (when it changed any) and what to tell Claude. */
export interface ToolResult {
  ok: boolean;
  text: string;
  files?: WorkspaceFile[];
}

/** The most of a source's outline sent at once. */
const MAX_OUTLINE_LINES = 400;
/** The most of one argument's text an outline line shows. */
const MAX_ARG_CHARS = 40;

/** A source's files: only the project's own sources, by their place in the folder. */
export function isSourcePath(path: string): boolean {
  return /^(main|shell)\.duet$|^(pages|components)\/[A-Za-z0-9_-]+\.duet$/.test(path);
}

function contextFor(files: WorkspaceFile[], path: string): EditContext {
  const sources: Record<string, string> = {};
  for (const file of files) {
    const match = /^components\/([^/]+)\.duet$/.exec(file.path);
    if (match) sources[match[1]] = file.content;
  }
  const current = /^components\/([^/]+)\.duet$/.exec(path)?.[1];
  return { components: componentReferences(sources), currentComponent: current };
}

/** Every widget of a source, in order, each numbered #1, #2… and with its depth among widgets. */
function placedWidgets(source: string, context: EditContext): Placed[] {
  const root = parseSource(source).root;
  if (!root) return [];
  const out: Placed[] = [];
  for (const location of callLocations(root)) {
    if (!isWidget(location.node, context)) continue;
    // The nearest widget it sits in (an action or value between doesn't count).
    let parent: Placed | undefined;
    for (let at = out.length - 1; at >= 0; at--)
      if (out[at].node.from <= location.node.from && location.node.to <= out[at].node.to) {
        parent = out[at];
        break;
      }
    const placed: Placed = { id: `#${out.length + 1}`, node: location.node, depth: parent ? parent.depth + 1 : 0, parent };
    out.push(placed);
  }
  return out;
}

function lineOf(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

/** A widget's line in the outline: its id, line, name and its own (non-widget) arguments, short. */
function describe(source: string, placed: Placed, context: EditContext): string {
  const args: string[] = [];
  for (const [key, value] of Object.entries(placed.node.args)) {
    if (value.type === "call" && isWidget(value, context)) continue;
    if (value.type === "list" && value.items.some((item) => item.type === "call" && isWidget(item, context))) {
      args.push(`${key}: [${value.items.length}]`);
      continue;
    }
    const text = source.slice(value.from, value.to).replace(/\s+/g, " ");
    args.push(`${key}: ${text.length > MAX_ARG_CHARS ? text.slice(0, MAX_ARG_CHARS - 1) + "…" : text}`);
  }
  return `${"  ".repeat(placed.depth)}${placed.id} L${lineOf(source, placed.node.from)} ${placed.node.name}(${args.join(", ")})`;
}

function render(source: string, widgets: Placed[], context: EditContext, under?: Placed): string {
  const shown = under
    ? widgets.filter((w) => w === under || (w.node.from >= under.node.from && w.node.to <= under.node.to))
    : widgets;
  const lines = shown.slice(0, MAX_OUTLINE_LINES).map((w) => describe(source, w, context));
  if (shown.length > MAX_OUTLINE_LINES) lines.push(`… ${shown.length - MAX_OUTLINE_LINES} more: outline a widget to see inside it.`);
  return lines.join("\n");
}

function fileOf(files: WorkspaceFile[], path: string): WorkspaceFile | string {
  if (!isSourcePath(path)) return `${path} isn't one of the project's sources (main.duet, shell.duet, pages/<id>.duet, components/<Name>.duet).`;
  return files.find((file) => file.path === path) ?? `There's no ${path}.`;
}

function widgetOf(widgets: Placed[], id: unknown): Placed | string {
  const wanted = typeof id === "string" && id.startsWith("#") ? id : `#${id}`;
  return widgets.find((w) => w.id === wanted) ?? `There's no widget ${wanted} in it: outline the file again (ids change after each edit).`;
}

/**
 * The widget tree of a source: a line per widget, `#id Lline Name(its own
 * arguments)`, indented by nesting; a widget's id is what the other tools
 * take. `node` limits it to one widget and what's inside it.
 */
export function outline(files: WorkspaceFile[], path: string, node?: string): ToolResult {
  const file = fileOf(files, path);
  if (typeof file === "string") return { ok: false, text: file };
  const parsed = parseSource(file.content);
  if (!parsed.root) return { ok: false, text: `${path} doesn't parse: ${parsed.diagnostics[0]?.message ?? "unreadable"}. Fix it with Read and Edit.` };
  const context = contextFor(files, path);
  const widgets = placedWidgets(file.content, context);
  const under = node === undefined ? undefined : widgetOf(widgets, node);
  if (typeof under === "string") return { ok: false, text: under };
  return { ok: true, text: render(file.content, widgets, context, under) || "(no widgets)" };
}

/** The most of an outline that goes with a message, unasked. */
export const MAX_FOCUS_OUTLINE_CHARS = 6000;

/**
 * The open file's outline, to send with a message so Claude needn't ask for
 * it: the whole file's when it's short enough, else the widget around the
 * cursor's line and what's inside it, the largest such that fits. "" when
 * the file doesn't parse (Claude reads it then).
 */
export function focusOutline(files: WorkspaceFile[], path: string, line: number, max = MAX_FOCUS_OUTLINE_CHARS): string {
  const whole = outline(files, path);
  if (!whole.ok) return "";
  if (whole.text.length <= max) return whole.text;
  const file = files.find((f) => f.path === path)!;
  const context = contextFor(files, path);
  const widgets = placedWidgets(file.content, context);
  // The cursor's offset: the first thing on its line (past the indent, so a
  // widget starting there counts as around it).
  let offset = 0;
  for (let at = 1; at < line && offset >= 0; at++) offset = file.content.indexOf("\n", offset) + 1 || -1;
  if (offset < 0) offset = 0;
  while (offset < file.content.length && (file.content[offset] === " " || file.content[offset] === "\t")) offset++;
  // From the innermost widget around the cursor outwards, keep the largest that fits.
  let around = [...widgets].reverse().find((w) => w.node.from <= offset && offset <= w.node.to);
  let best = "";
  while (around) {
    const text = render(file.content, widgets, context, around);
    if (text.length > max) break;
    best = text;
    around = around.parent;
  }
  return best ? `${best}\n… (part of ${path}: outline it for the rest)` : "";
}

/** A change to one widget of a source, checked before it's kept. */
export type ToolEdit =
  | { tool: "insert"; node: string; placement: InsertPlacement; widget: string; slot?: string }
  | { tool: "replace"; node: string; widget: string }
  | { tool: "remove"; node: string }
  | { tool: "move"; node: string; to: string; placement: InsertPlacement }
  | { tool: "set"; node: string; args: Record<string, string | null> }
  | { tool: "wrap"; node: string; wrapper: string };

/** Where an outline id is in a source (for selecting it in the editor), or why it can't be found. */
export function rangeOfId(files: WorkspaceFile[], path: string, id: string): { from: number; to: number; name: string } | string {
  const file = fileOf(files, path);
  if (typeof file === "string") return file;
  const widget = widgetOf(placedWidgets(file.content, contextFor(files, path)), id);
  if (typeof widget === "string") return widget;
  return { from: widget.node.from, to: widget.node.to, name: widget.node.name };
}

/** The outline id of the innermost widget around an offset: what the editor's selection is, in the tools' terms. */
export function idAt(files: WorkspaceFile[], path: string, offset: number): string | undefined {
  const file = files.find((f) => f.path === path);
  if (!file) return undefined;
  const widgets = placedWidgets(file.content, contextFor(files, path));
  return [...widgets].reverse().find((w) => w.node.from <= offset && offset <= w.node.to)?.id;
}

/**
 * Studio's checker without writing anything: the project's problems (or one
 * file's), or, given a widget and an id, whether putting that widget in
 * place of the one there would leave the project as it was.
 */
export function checkTool(files: WorkspaceFile[], path?: string, node?: string, widget?: string): ToolResult {
  if (path && node && widget) {
    const tried = applyTool(files, path, { tool: "replace", node, widget });
    return tried.ok ? { ok: true, text: "It would work there: nothing new for the checker. Nothing was written." } : tried;
  }
  if (path) {
    const file = fileOf(files, path);
    if (typeof file === "string") return { ok: false, text: file };
  }
  const problems = checkWorkspace(files).filter((problem) => !path || problem.path === path);
  return problems.length
    ? { ok: false, text: `${problems.length} problem${problems.length === 1 ? "" : "s"}:\n${formatProblems(problems)}` }
    : { ok: true, text: `No problems${path ? ` in ${path}` : ""}.` };
}

/**
 * Makes one change to `path`, then checks the whole project as Studio would.
 * A change that leaves new problems is refused and nothing is written; one
 * that keeps the project as it was answers with the files after and the
 * outline around what changed.
 */
export function applyTool(files: WorkspaceFile[], path: string, edit: ToolEdit): ToolResult {
  const file = fileOf(files, path);
  if (typeof file === "string") return { ok: false, text: file };
  const context = contextFor(files, path);
  const widgets = placedWidgets(file.content, context);
  if (!widgets.length) return { ok: false, text: `${path} doesn't parse, or has no widgets: fix it with Read and Edit.` };
  const target = widgetOf(widgets, edit.node);
  if (typeof target === "string") return { ok: false, text: target };
  const range = { from: target.node.from, to: target.node.to };
  let result: SourceEdit;
  try {
    switch (edit.tool) {
      case "insert":
        result = insertWidget(file.content, range, edit.placement, edit.widget, context, edit.slot);
        break;
      case "replace":
        result = replaceNode(file.content, range, edit.widget);
        break;
      case "remove":
        result = deleteNode(file.content, range, context);
        break;
      case "move": {
        const to = widgetOf(widgets, edit.to);
        if (typeof to === "string") return { ok: false, text: to };
        const moved = moveSourceBlock(
          file.content,
          { documentId: path, ...range },
          { documentId: path, from: to.node.from, to: to.node.to },
          edit.placement,
          context.components,
          context.currentComponent,
        );
        result = { source: moved.source, selection: moved.selection };
        break;
      }
      case "set": {
        const entries = Object.entries(edit.args);
        let source = file.content;
        const sets = entries.filter((entry): entry is [string, string] => entry[1] !== null);
        if (sets.length) source = setArguments(source, range, sets).source;
        for (const [key] of entries.filter(([, value]) => value === null)) {
          const again = placedWidgets(source, context).find((w) => w.id === target.id);
          if (!again) throw new Error("The widget moved while setting its arguments.");
          if (Object.hasOwn(again.node.args, key)) source = removeArgument(source, { from: again.node.from, to: again.node.to }, key).source;
        }
        result = { source, selection: { from: target.node.from, to: target.node.from } };
        break;
      }
      case "wrap": {
        if (!Object.hasOwn(WRAPPERS, edit.wrapper)) return { ok: false, text: `Wrap in one of: ${Object.keys(WRAPPERS).join(", ")}.` };
        const problem = wrapperProblem(edit.wrapper as Wrapper, target.parent?.node.name);
        if (problem) return { ok: false, text: `${edit.wrapper} can't wrap it here: ${problem}.` };
        result = wrapNode(file.content, range, edit.wrapper as Wrapper);
        break;
      }
    }
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : String(error) };
  }
  const next = files.map((f) => (f.path === path ? { ...f, content: result.source } : f));
  // Only what this change brought in counts: a problem already there isn't its fault.
  const known = new Set(checkWorkspace(files).map((p) => `${p.path}:${p.message}`));
  const added = checkWorkspace(next).filter((p) => !known.has(`${p.path}:${p.message}`));
  if (added.length) return { ok: false, text: `Not changed: it would break the project.\n${formatProblems(added)}` };
  // The outline around the change: the widget it landed in, else the whole file.
  const after = placedWidgets(result.source, context);
  const at = result.selection.from;
  const landed = [...after].reverse().find((w) => w.node.from <= at && at <= w.node.to);
  const around = landed?.parent ?? landed;
  return { ok: true, files: next, text: `Done. ${path} now (ids renumbered):\n${render(result.source, after, context, around)}` };
}
