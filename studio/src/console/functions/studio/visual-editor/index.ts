import { type Expr, parseSource, type CallExpr } from "../../../../lib/studio/parser";
import type { ReferenceEntry } from "../../../../lib/studio/registry";
import { type SourceEdit, addDeclaration } from "../../../../lib/studio/sourceEdits";
import { type StructureNode, structureOf, freeName, declaredNames, declarationSnippet } from "../../../../lib/studio/visualModel";
import { type CanvasLink, type CanvasLayout } from "../../../../components/studio/PropertyCanvas";
import { normalizeCondition } from "../../../../lib/studio/conditions";
import { announceDeclaration } from "../../../../lib/studio/canvasPins";
import type { VisualRange, GraphNode } from "../../../../components/studio/VisualEditor";

export const rangeOf = (expr: Expr): VisualRange => ({
  from: expr.from,
  to: expr.to,
  focusTo: expr.type === "call" ? expr.from + expr.name.length : expr.from + 1,
});
/** What an If tests, as written ("cart.length > 0"), shown beside it like a branch's "then". */
export const testOf = (expr: Expr, text: string) => {
  const condition = expr.type === "call" && expr.name === "If" ? expr.args.condition : undefined;
  return condition ? normalizeCondition(text.slice(condition.from, condition.to)) : undefined;
};
export const same = (a: Expr | undefined, b: Expr | undefined) => !!a && !!b && a.from === b.from && a.to === b.to;

export function findStructure(node: StructureNode | undefined, target: Expr): StructureNode | undefined {
  if (!node) return undefined;
  if (same(node.expr, target)) return node;
  for (const child of node.children) {
    const found = findStructure(child, target);
    if (found) return found;
  }
  return undefined;
}

/** The structure nodes from the top down to [target]. */
export function pathTo(node: StructureNode, target: Expr | undefined): StructureNode[] {
  if (!target) return [];
  if (same(node.expr, target)) return [node];
  for (const child of node.children) {
    const path = pathTo(child, target);
    if (path.length) return [node, ...path];
  }
  return [];
}

/**
 * The widget tree as canvas cards and links. Following the selection, it
 * shows the path from the top to the selected widget (siblings along it are
 * counted, not shown) and the selected widget's children; [showAll] shows
 * everything. A project component on the path, or selected, brings the top of
 * its own tree, linked "built from".
 */
export function widgetGraph(
  structure: StructureNode,
  selected: Expr | undefined,
  showAll: boolean,
  componentSources: Record<string, string>,
  context: { components: ReadonlyMap<string, ReferenceEntry>; currentComponent?: string },
): { nodes: GraphNode[]; links: CanvasLink[]; layout: CanvasLayout } {
  const path = pathTo(structure, selected);
  const onPath = new Set(path.map((node) => node.expr));
  const nodes: GraphNode[] = [];
  const links: CanvasLink[] = [];
  const children = new Map<string, string[]>();
  const idOf = (node: StructureNode, prefix = "w") => prefix + ":" + node.expr.from + ":" + node.expr.to;
  const attach = (parent: string, child: string, kind: CanvasLink["kind"]) => {
    links.push({ from: parent, to: child, kind });
    children.set(parent, [...(children.get(parent) ?? []), child]);
  };
  const definitionTree = (call: StructureNode, parentId: string) => {
    const expr = call.expr;
    if (expr.type !== "call" || !componentSources[expr.name] || expr.name === context.currentComponent) return;
    const root = parseSource(componentSources[expr.name]).root;
    const variants = root?.args.variants;
    const first = variants?.type === "list" ? variants.items.find((item) => item.type === "call") : undefined;
    const build = first?.type === "call" ? first.args.build : undefined;
    if (!build) return;
    const tree = structureOf(build, { ...context, currentComponent: expr.name });
    const prefix = "c-" + expr.name;
    const top = idOf(tree, prefix);
    nodes.push({ id: top, node: tree, hidden: 0, definition: expr.name, root: true });
    attach(parentId, top, "uses");
    for (const child of tree.children) {
      const id = idOf(child, prefix);
      nodes.push({ id, node: child, hidden: 0, definition: expr.name });
      attach(top, id, "child");
    }
  };
  const visit = (node: StructureNode, parentId?: string) => {
    const id = idOf(node);
    // Nothing in the tree selected (the component itself): the top is the focus.
    const isTarget = path.length ? same(node.expr, selected!) : node === structure;
    const shown = showAll || isTarget
      ? node.children
      : node.children.filter((child) => onPath.has(child.expr));
    nodes.push({ id, node, hidden: node.children.length - shown.length });
    if (parentId) attach(parentId, id, "child");
    for (const child of shown) {
      // The selected widget's children are shown, not their own subtrees.
      if (!showAll && isTarget) {
        const childId = idOf(child);
        nodes.push({ id: childId, node: child, hidden: 0 });
        attach(id, childId, "child");
      } else visit(child, id);
    }
    if (isTarget || (showAll && node.expr.type === "call" && componentSources[node.expr.name])) definitionTree(node, id);
  };
  visit(structure);

  // Top down, a row per level; a parent centred over its children. Narrow
  // canvases fit a deep path, and the children spread out beneath it.
  const roots = nodes.filter((entry) => !links.some((link) => link.to === entry.id)).map((entry) => entry.id);
  const layout: CanvasLayout = (_cards, size, cardWidth) => {
    const depthOf = new Map<string, number>();
    const walk = (id: string, depth: number) => {
      depthOf.set(id, depth);
      for (const kid of children.get(id) ?? []) walk(kid, depth + 1);
    };
    for (const root of roots) walk(root, 0);
    const rowHeight: number[] = [];
    for (const [id, depth] of depthOf) rowHeight[depth] = Math.max(rowHeight[depth] ?? 0, size(id).h);
    const rowTop = (depth: number) => 68 + rowHeight.slice(0, depth).reduce((sum, h) => sum + h + 48, 0);
    // Each subtree gets its own span of columns, its leaves side by side; a
    // parent sits centred over its first and last child, so branches never cross.
    const width = cardWidth;
    const step = width + 24;
    const placed: Record<string, { x: number; y: number }> = {};
    let cursor = 16;
    const place = (id: string) => {
      const depth = depthOf.get(id) ?? 0;
      const kids = children.get(id) ?? [];
      if (!kids.length) {
        placed[id] = { x: cursor, y: rowTop(depth) };
        cursor += step;
        return;
      }
      for (const kid of kids) place(kid);
      const first = placed[kids[0]].x;
      const last = placed[kids[kids.length - 1]].x;
      placed[id] = { x: (first + last) / 2, y: rowTop(depth) };
    };
    for (const root of roots) {
      place(root);
      cursor += step / 2;
    }
    return placed;
  };
  return { nodes, links, layout };
}

/** Add a state or option declaration with a free name. */
export function newDeclaration(source: string, root: CallExpr, list: "states" | "options", type: string, document?: string): SourceEdit {
  const base = list === "states" ? "value" : type === "ActionOption" ? "onTap" : "option";
  const name = freeName(base, declaredNames(root, list));
  const edit = addDeclaration(source, list, declarationSnippet(type, name));
  // Just added, so the canvas shows it rather than parking it in the dock.
  if (document !== undefined) announceDeclaration(document, list, name);
  return edit;
}

/** Which same-named call this is in the document, so a card layout follows it. */
export function ordinalOf(root: CallExpr, node: CallExpr): number {
  let count = 0;
  (function walk(expr: Expr) {
    if (expr.type === "call") {
      if (expr.name === node.name && expr.from < node.from) count++;
      for (const child of Object.values(expr.args)) walk(child);
      expr.positional.forEach(walk);
    } else if (expr.type === "list") expr.items.forEach(walk);
  })(root);
  return count;
}
