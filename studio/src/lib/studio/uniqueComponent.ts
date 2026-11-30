import { expandLegacyComponentSource } from "./componentMigration";
import {
  COMPONENT_PREFIX,
  SHELL_ID,
  documentSource,
  validAppFiles,
} from "./appFiles";
import { componentSource, editableWidgets } from "./componentSources";
import {
  childrenOf,
  lex,
  parseSource,
  type CallExpr,
  type Expr,
} from "./parser";
import { validateComponentName } from "./projectComponents";
import { MAX_SOURCE_BYTES, sourceBytes, type StudioProject } from "./types";

/** Find the smallest editable component call surrounding the source cursor. */
export function uniqueComponentAt(
  source: string,
  position: number,
  sources: Record<string, string> = {},
  currentComponent?: string,
): CallExpr | undefined {
  const { root, diagnostics } = parseSource(source);
  if (!root || diagnostics.length) return;
  let found: CallExpr | undefined;
  function visit(node: Expr) {
    if (position < node.from || position > node.to) return;
    if (
      node.type === "call" &&
      !(
        node.name === currentComponent && editableWidgets.includes(node.name)
      ) &&
      (Object.hasOwn(sources, node.name) || editableWidgets.includes(node.name))
    )
      found = node;
    childrenOf(node).forEach(visit);
  }
  visit(root);
  return found;
}

/** A component file is copied only when its declaration name is selected explicitly. */
export function componentDeclarationSelected(
  source: string,
  position: number,
): boolean {
  const root = parseSource(source).root;
  return (
    !!root && position >= root.from && position <= root.from + root.name.length
  );
}

/** Copy a definition and detach only one call, leaving all other uses untouched. */
export function makeUniqueComponent(
  project: StudioProject,
  pageId: string | undefined,
  position: number,
): { project: StudioProject; name: string } {
  const source = documentSource(project, pageId);
  const active = pageId?.startsWith(COMPONENT_PREFIX)
    ? pageId.slice(COMPONENT_PREFIX.length)
    : undefined;
  const call = uniqueComponentAt(
    source,
    position,
    project.componentSources,
    active,
  );
  const original =
    call?.name ??
    (componentDeclarationSelected(source, position) ? active : undefined);
  if (!original)
    throw new Error("Select an editable component call in the source first.");
  if (Object.keys(project.componentSources ?? {}).length >= 20)
    throw new Error("This project can have up to 20 components.");
  const base = original.slice(0, 50) + "Unique";
  let name = base,
    suffix = 2;
  while (validateComponentName(name, project.componentSources))
    name = base + suffix++;
  const definition = project.componentSources?.[original]
    ? expandLegacyComponentSource(project.componentSources[original])
    : componentSource(original);
  const parsed = parseSource(definition);
  if (!parsed.root || parsed.diagnostics.length)
    throw new Error("Fix the component's syntax before making it unique.");
  const changes: { from: number; to: number; text: string }[] = [];
  const missing: string[] = [];
  for (const [key, value] of [
    ["name", name],
    ["id", "custom/" + name.toLowerCase()],
  ]) {
    const argument = parsed.root.args[key];
    if (argument) changes.push({ ...argument, text: JSON.stringify(value) });
    else missing.push(key + ": " + JSON.stringify(value));
  }
  if (missing.length) {
    const from = lex(definition).find(
      (token) => token.from > parsed.root!.from && token.text === "(",
    )!.to;
    changes.push({ from, to: from, text: missing.join(", ") + ", " });
  }
  let copy = definition;
  for (const change of changes.sort((a, b) => b.from - a.from))
    copy = copy.slice(0, change.from) + change.text + copy.slice(change.to);
  const next = {
    ...project,
    componentSources: { ...project.componentSources, [name]: copy },
  };
  if (call) {
    const updated =
      source.slice(0, call.from) +
      name +
      source.slice(call.from + call.name.length);
    if (pageId?.startsWith(COMPONENT_PREFIX)) {
      next.componentSources[pageId.slice(COMPONENT_PREFIX.length)] = updated;
      if (pageId === COMPONENT_PREFIX + "SharedHeader" && next.pages)
        next.shellSource = updated;
    } else if (pageId === SHELL_ID) {
      next.shellSource = updated;
      if (next.componentSources.SharedHeader)
        next.componentSources.SharedHeader = updated;
    } else if (next.pages) {
      if (!next.pages.some((page) => page.id === pageId))
        throw new Error("Select a page before making its component unique.");
      next.pages = next.pages.map((page) =>
        page.id === pageId ? { ...page, source: updated } : page,
      );
      next.source = documentSource(next, next.entryPageId);
    } else next.source = updated;
  }
  if (sourceBytes(next.source) > MAX_SOURCE_BYTES || !validAppFiles(next))
    throw new Error("This copy would exceed the project's source limits.");
  return { project: next, name };
}
