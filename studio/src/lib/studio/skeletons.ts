import { literalValue, type CallExpr, type Expr } from "./parser";
import type { SourceAnalysis } from "./languageService";
import { constructorRegistry } from "./registry";

/**
 * Loading skeletons the Dart compiler generates for lists of remote data.
 *
 * A ForEach over the storefront's stores, menu or orders is empty while the
 * request is in flight, so a page opened from navigation showed its empty
 * state ("No stores found") or nothing until the answer landed, and then
 * jumped. When the page has no skeleton of its own, the compiler draws the
 * list's item in outline instead: the same boxes, rows and gaps, with a
 * shimmering bar where each text goes and a block for each image or
 * button, so nothing moves when the data arrives (as tiptap-frontend's
 * hand-made skeletons do).
 *
 * The outline is built from the item's own source as a widget tree of
 * layout widgets and two placeholders the compiler knows
 * (SKELETON_TEXT, SKELETON_BLOCK); anything that reads the item is
 * dropped, since there is no item yet.
 */

/** Which storefront request fills a binding (the runtime's studioLoading). */
const LOADED_BY: Record<string, "stores" | "menu" | "orders"> = {
  stores: "stores",
  menu: "menu",
  products: "menu",
  categories: "menu",
  category: "menu",
  cuisines: "menu",
  cuisinesPage: "menu",
  orders: "orders",
};

export const SKELETON_TEXT = "__SkeletonText";
export const SKELETON_BLOCK = "__SkeletonBlock";

/** How many outlined items a loading list shows. */
export const SKELETON_COUNT = 4;

/**
 * The request a ForEach's items come from, or null for local data (the
 * cart, a form's options, an item's own lists). Loop aliases are local.
 */
export function loadingSource(
  items: Expr | undefined,
  aliases: ReadonlyMap<string, string>,
): "stores" | "menu" | "orders" | null {
  let found: "stores" | "menu" | "orders" | null = null;
  const visit = (node: Expr | undefined) => {
    if (!node || found) return;
    switch (node.type) {
      case "ref": {
        const head = node.name.split(".")[0];
        if (!aliases.has(head) && Object.hasOwn(LOADED_BY, head))
          found = LOADED_BY[head];
        return;
      }
      case "list":
        return node.items.forEach(visit);
      case "call":
        Object.values(node.args).forEach(visit);
        return node.positional.forEach(visit);
      case "conditional":
        visit(node.condition);
        visit(node.yes);
        return visit(node.no);
      case "binary":
        visit(node.left);
        return visit(node.right);
      case "unary":
        return visit(node.child);
      case "index":
        return visit(node.target);
      case "literal":
        return node.segments?.forEach((part) => typeof part !== "string" && visit(part));
    }
  };
  visit(items);
  return found;
}

/**
 * Whether a document already draws its own loading state: a widget or
 * component named like a skeleton or shimmer anywhere in it. Then the
 * compiler leaves its lists alone.
 */
export function hasOwnSkeleton(analysis: SourceAnalysis): boolean {
  let found = false;
  const visit = (node: Expr | undefined) => {
    if (!node || found) return;
    if (node.type === "call") {
      if (/skeleton|shimmer/i.test(node.name)) found = true;
      Object.values(node.args).forEach(visit);
      node.positional.forEach(visit);
    } else if (node.type === "list") node.items.forEach(visit);
    else if (node.type === "conditional") {
      visit(node.yes);
      visit(node.no);
    }
  };
  visit(analysis.root);
  for (const part of analysis.parts.values()) visit(part);
  return found;
}

/** Widgets kept as they are in the outline, with their children outlined. */
const LAYOUT = new Set([
  "Box",
  "Column",
  "Row",
  "Flex",
  "Wrap",
  "Grid",
  "Stack",
  "Positioned",
  "Expanded",
  "Flexible",
  "SizedBox",
  "ScrollView",
  "Spacer",
  "Divider",
  "Empty",
]);
const BUTTONS = new Set(["Button", "SubmitButton", "ResetButton", "TriggerButton"]);
const FIELDS = new Set(["TextField", "SearchField", "SelectField", "Checkbox"]);
/** Expressions an outline may keep: they don't read the missing item. */
const CONSTANT_CALLS = new Set(["Insets", "Border", "BoxShadow", "Corners", "Gradient", "Responsive"]);

interface Context {
  /** A project component's analysis, to outline what it draws. */
  component: (name: string) => SourceAnalysis | undefined;
  /** The parts Use() can name, of the document being outlined. */
  parts: ReadonlyMap<string, Expr>;
  /** Inside another component, whose options aren't this widget's. */
  foreign: boolean;
  depth: number;
}

/**
 * A ForEach item's outline, or null when there is nothing to draw (an item
 * that is only a nested list, say).
 */
export function skeletonOf(
  child: Expr | undefined,
  analysis: SourceAnalysis,
  component: Context["component"],
): CallExpr | null {
  return outline(child, { component, parts: analysis.parts, foreign: false, depth: 0 });
}

function call(source: Expr, name: string, args: Record<string, Expr | undefined>): CallExpr {
  const kept: Record<string, Expr> = {};
  for (const [key, value] of Object.entries(args)) if (value) kept[key] = value;
  return { type: "call", name, args: kept, positional: [], from: source.from, to: source.to };
}
const num = (source: Expr, value: number): Expr => ({
  type: "literal",
  value,
  from: source.from,
  to: source.to,
});

/** An expression without the item in it, or undefined. */
function constant(node: Expr | undefined, context: Context): Expr | undefined {
  if (!node) return undefined;
  switch (node.type) {
    case "literal":
      return node.segments ? undefined : node;
    case "ref": {
      const head = node.name.split(".")[0];
      if (/^[A-Z]/.test(head)) return node;
      return head === "options" && !context.foreign ? node : undefined;
    }
    case "list":
      return node.items.every((item) => constant(item, context)) ? node : undefined;
    case "conditional":
      // A selected / unselected look: the outline takes the resting one.
      return constant(node.no, context) ?? constant(node.yes, context);
    case "call":
      return CONSTANT_CALLS.has(node.name) &&
        Object.values(node.args).every((value) => constant(value, context)) &&
        node.positional.every((value) => constant(value, context))
        ? node
        : undefined;
    default:
      return undefined;
  }
}

function outline(node: Expr | undefined, context: Context): CallExpr | null {
  if (!node || node.type !== "call" || context.depth > 40) return null;
  const a = node.args;
  const keep = (name: string) => constant(a[name], context);
  const deeper = { ...context, depth: context.depth + 1 };

  if (LAYOUT.has(node.name)) {
    const parameters = constructorRegistry.get(node.name)?.parameters ?? {};
    const args: Record<string, Expr | undefined> = {};
    for (const [key, value] of Object.entries(a)) {
      if (key === "child") args.child = outline(value, deeper) ?? undefined;
      else if (key === "children") {
        if (value.type !== "list") continue;
        const items = value.items
          .map((item) => outline(item, deeper))
          .filter((item): item is CallExpr => !!item);
        args.children = { type: "list", items, from: value.from, to: value.to };
      } else if (!(parameters[key] ?? "").includes("Action") && key !== "id")
        args[key] = constant(value, context);
    }
    // Expanded and friends need their child; a grid needs its columns.
    if (["Expanded", "Flexible", "Positioned"].includes(node.name) && !args.child)
      args.child = call(node, "Empty", {});
    if (node.name === "Grid" && !args.cols && !args.minItemWidth) args.cols = num(node, 2);
    if (node.name === "Box" && !args.child && !args.height && !args.aspectRatio)
      args.height = num(node, 48);
    return call(node, node.name, args);
  }
  switch (node.name) {
    case "Text": {
      const literal = literalValue(a.child);
      const heavy =
        a.weight?.type === "ref" && /bold|semibold|w[6-9]00/.test(a.weight.name);
      // Literal text keeps roughly its length; bound text a title's or a
      // detail line's.
      const factor =
        typeof literal === "string"
          ?Math.min(0.95, Math.max(0.2, literal.length / 36))
          : heavy
            ? 0.7
            : 0.45;
      const lines = Number(literalValue(a.maxLines) ?? 1) > 1 ? 2 : 1;
      return call(node, SKELETON_TEXT, {
        size: keep("size"),
        factor: num(node, Math.round(factor * 100) / 100),
        lines: num(node, lines),
        align: a.align?.type === "ref" ? a.align : undefined,
      });
    }
    case "Image":
      return call(node, SKELETON_BLOCK, {
        width: keep("width"),
        height: keep("height"),
        aspectRatio: keep("aspectRatio") ?? (a.height ? undefined : num(node, 1.5)),
        radius: keep("radius"),
      });
    case "Icon": {
      const size = keep("size") ?? num(node, 24);
      return call(node, SKELETON_BLOCK, { width: size, height: size, radius: num(node, 6) });
    }
    case "Badge":
      return call(node, SKELETON_BLOCK, { width: num(node, 64), height: num(node, 22), radius: num(node, 999) });
    case "Animate":
      return outline(a.child, deeper);
    case "If":
      return outline(a.then ?? a.else, deeper);
    case "ForEach":
      // A list inside the item (tags, choices) has no length yet.
      return null;
    case "Use": {
      const part = context.parts.get(String(literalValue(a.part)));
      return outline(part, deeper);
    }
  }
  if (BUTTONS.has(node.name)) {
    const full = literalValue(a.fullWidth) === true;
    return call(node, SKELETON_BLOCK, {
      width: full ? undefined : num(node, 96),
      height: num(node, 40),
      radius: num(node, 10),
    });
  }
  if (FIELDS.has(node.name))
    return call(node, SKELETON_BLOCK, { height: num(node, 48), radius: num(node, 10) });
  // A project component: outline what it draws, its first look.
  const component = context.component(node.name);
  const build = component?.variants[0]?.args.build;
  if (component && build && context.depth < 30)
    return outline(build, { ...deeper, parts: component.parts, foreign: true });
  // Anything else (a platform widget): a block of its rough height.
  return call(node, SKELETON_BLOCK, { height: num(node, 56), radius: num(node, 10) });
}
