// Synced from Duet Studio (studio/src/lib/studio/bestPractices.ts). Edit it there, then npm run sync.
// Best-practice hints: Duet that works, written a way the guide
// (duet/docs/best-practices.md) shows a better way to write. Warnings, never
// errors: a hint is a suggestion. The Go checker has the same rules
// (cdsl/hints.go), for duet check; change both.
//
//   viewport-math   a size worked out from the screen (viewport.width - 32):
//                   stretch, Expanded or maxWidth say it directly
//   spacers         SizedBox spacers between a Column's or Row's children,
//                   with no gap: gap spaces them all the same
//   hex-color       a colour written as a hex code: the theme's Color.x
//                   follows light and dark
import type { Expr } from "./parser";
import type { StudioDiagnostic } from "./languageService";

/** Where each hint is explained: a path in the guides, at its section. */
export const HINT_DOCS: Record<string, string> = {
  "viewport-math": "/docs/best-practices#say-how-it-lays-out-don-t-work-it-out",
  spacers: "/docs/best-practices#say-how-it-lays-out-don-t-work-it-out",
  "hex-color": "/docs/best-practices#use-the-theme-s-tokens",
};

const VIEWPORT = new Set(["viewport.width", "viewport.height"]);
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const MAX_HINTS = 20;
const OWN_HEX = new Set(["Color", "Seo", "Theme"]);

const usesViewport = (expr: Expr): boolean =>
  (expr.type === "ref" && VIEWPORT.has(expr.name)) || (expr.type === "binary" && (usesViewport(expr.left) || usesViewport(expr.right)));

/** A SizedBox that's only space: a width or a height, nothing in it. */
const isSpacer = (expr: Expr) =>
  expr.type === "call" && expr.name === "SizedBox" && !expr.args.child && Object.keys(expr.args).every((key) => key === "width" || key === "height");

/** The hints for a file's tree, in the order its source has them. */
export function bestPracticeHints(root: Expr): StudioDiagnostic[] {
  const hints: StudioDiagnostic[] = [];
  const hint = (code: string, message: string, at: Expr) => {
    if (hints.length < MAX_HINTS) hints.push({ code, severity: "warning", message, from: at.from, to: at.to });
  };
  const visit = (expr: Expr | undefined) => {
    if (!expr) return;
    switch (expr.type) {
      case "binary":
        // The outermost sum only: (viewport.width - 640) / 2 is one hint.
        if ((expr.op === "-" || expr.op === "+") && usesViewport(expr)) {
          hint(
            "viewport-math",
            "A size worked out from the screen: crossAxisAlignment: CrossAxisAlignment.stretch, Expanded, or maxWidth with alignment say it directly, and stay right on every screen.",
            expr,
          );
          return;
        }
        visit(expr.left);
        visit(expr.right);
        return;
      case "literal":
        if (typeof expr.value === "string" && HEX.test(expr.value))
          hint("hex-color", `${expr.value} is a hex code: a Color from the theme (Color.primary, or one of your own in Config → Colors) follows light and dark.`, expr);
        expr.segments?.forEach((segment) => typeof segment !== "string" && visit(segment));
        return;
      case "call": {
        // An option's own colour (Color(default: "#0f766e")) and the head's: hex is theirs to take.
        if (OWN_HEX.has(expr.name)) return;
        const children = expr.args.children;
        if ((expr.name === "Column" || expr.name === "Row") && !expr.args.gap && children?.type === "list") {
          const spacers = children.items.filter(isSpacer);
          if (spacers.length >= 2)
            hint("spacers", `SizedBox spacers between children: gap: on the ${expr.name} spaces them all the same (gap: Space.md).`, spacers[0]);
        }
        // In the order written: the args by where they are.
        [...Object.values(expr.args), ...expr.positional].sort((a, b) => a.from - b.from).forEach(visit);
        return;
      }
      case "list":
        expr.items.forEach(visit);
        return;
      case "unary":
        visit(expr.child);
        return;
      case "conditional":
        visit(expr.condition);
        visit(expr.yes);
        visit(expr.no);
        return;
      case "index":
        visit(expr.target);
        visit(expr.index);
        return;
      case "record":
        Object.values(expr.entries).forEach(visit);
        return;
      case "lambda":
        visit(expr.body);
        return;
    }
  };
  visit(root);
  return hints;
}
