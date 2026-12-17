// Synced from Duet Studio (studio/src/lib/studio/viewportLock.ts). Edit it there, then npm run sync.
// Edits locked to one screen size: with the viewport lock on, a property set
// on a phone changes it on phones only, and tablets and desktops keep what
// they had. It's written as Duet already says it, Responsive(base:, md:,
// lg:), each step what that size shows, and no longer than it needs to be:
//
//   padding: 16        locked to Tablet, set to 24  →  Responsive(base: 16, md: 24, lg: 16)
//   padding: 16        locked to Mobile, set to 8   →  Responsive(base: 8, md: 16)
//   Responsive(base: 8, md: 16), Mobile set to 16   →  16
//
// A value worked out by an expression (a binding, a condition) can't be split
// by size: it's set as asked, everywhere, and says so.
import { parseExpressions, type Expr } from "./parser";

/** A Responsive step: base (phones), md (tablets, 768px up), lg (desktops, 1024px up). */
export type ViewportStep = "base" | "md" | "lg";

export const VIEWPORT_STEP_LABEL: Record<ViewportStep, string> = { base: "Mobile", md: "Tablet", lg: "Desktop" };

/** The step a width shows: the project's breakpoints, else 768 and 1024. */
export function viewportStepFor(width: number, breakpoints: { tablet: number; desktop: number } = { tablet: 768, desktop: 1024 }): ViewportStep {
  return width >= breakpoints.desktop ? "lg" : width >= breakpoints.tablet ? "md" : "base";
}

const STEPS: ViewportStep[] = ["base", "md", "lg"];

/** Each step's value as written, from what the property has now: a Responsive's, else the one value on all three. */
function stepsOf(source: string, expr: Expr | undefined, fallback: string): Record<ViewportStep, string> | undefined {
  const text = (node: Expr) => source.slice(node.from, node.to);
  if (!expr) return { base: fallback, md: fallback, lg: fallback };
  if (expr.type === "call" && expr.name === "Responsive") {
    const base = expr.args.base ? text(expr.args.base) : fallback;
    const md = expr.args.md ? text(expr.args.md) : base;
    const lg = expr.args.lg ? text(expr.args.lg) : md;
    return { base, md, lg };
  }
  const one = text(expr);
  return { base: one, md: one, lg: one };
}

/** Three steps' values, as short as Duet can say them. */
function written(steps: Record<ViewportStep, string>): string {
  if (steps.base === steps.md && steps.md === steps.lg) return steps.base;
  const parts = [`base: ${steps.base}`];
  if (steps.md !== steps.base) parts.push(`md: ${steps.md}`);
  if (steps.lg !== steps.md) parts.push(`lg: ${steps.lg}`);
  return `Responsive(${parts.join(", ")})`;
}

/** Whether text reads as one value (no binding or call that works it out from data). */
function isPlainValue(text: string): boolean {
  try {
    const { items, diagnostics } = parseExpressions(text);
    return items.length === 1 && !diagnostics.some((d) => d.severity === "error") && plain(items[0]);
  } catch {
    return false;
  }
}
function plain(expr: Expr): boolean {
  switch (expr.type) {
    case "literal":
      // Not a string that reads data: "${store.name}".
      return !expr.segments?.some((part) => typeof part !== "string");
    case "ref":
      // A token (Space.md, Color.primary), not a binding (store.name).
      return /^[A-Z]/.test(expr.name);
    case "unary":
      return plain(expr.child);
    case "call":
      return expr.name !== "Responsive" && Object.values(expr.args).every(plain) && expr.positional.every(plain);
    case "list":
      return expr.items.every(plain);
    default:
      return false;
  }
}

/**
 * A property's new value with edits locked to one step: what to write in
 * its place. undefined when it can't be split by size (the value written, or
 * the new one, is worked out), for the caller to set it as asked.
 */
export function lockedValue(source: string, current: Expr | undefined, step: ViewportStep, next: string, fallback: string): string | undefined {
  if (current && !(current.type === "call" && current.name === "Responsive") && !plain(current)) return undefined;
  if (current?.type === "call" && current.name === "Responsive" && !Object.values(current.args).every((arg) => plain(arg as Expr))) return undefined;
  if (!isPlainValue(next)) return undefined;
  const steps = stepsOf(source, current, fallback);
  if (!steps) return undefined;
  steps[step] = next;
  return written(steps);
}

/**
 * Entries to write on a call, locked to a step: each value set becomes its
 * Responsive; one removed is removed everywhere (a size can't go without it
 * alone). The names that couldn't be locked, as the second.
 */
export function lockEntries(
  source: string,
  args: Record<string, Expr>,
  entries: [string, string | null][],
  step: ViewportStep,
  fallback: (name: string) => string,
): { entries: [string, string | null][]; unlocked: string[] } {
  const unlocked: string[] = [];
  const out = entries.map(([name, value]): [string, string | null] => {
    if (value === null) return [name, null];
    const locked = lockedValue(source, args[name], step, value, fallback(name));
    if (locked === undefined) {
      unlocked.push(name);
      return [name, value];
    }
    return [name, locked];
  });
  return { entries: out, unlocked };
}

export { STEPS as VIEWPORT_STEPS };

/** What a property shows at one step: a Responsive's value there (inheriting down), else the value itself. */
export function stepExpr(expr: Expr | undefined, step: ViewportStep): Expr | undefined {
  if (expr?.type !== "call" || expr.name !== "Responsive") return expr;
  const { base, md, lg } = expr.args;
  return step === "lg" ? (lg ?? md ?? base) : step === "md" ? (md ?? base) : base;
}
