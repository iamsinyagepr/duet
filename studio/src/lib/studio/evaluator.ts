import { DEFAULT_LANGUAGE, translate, type DuetMessages } from "./duetMessages";
import { deviceForWidth } from "./devices";
import { isLibraryCall, libraryFunction } from "./duetFunctions";
import { searchRecords, filterRecords } from "./formRuntime";
import { matchesRoute, previewRoute, type PreviewRoute } from "./previewRoute";
import type { Expr } from "./parser";
export type Scope = Record<string, unknown>;
export interface EvaluationContext {
  width: number;
  steps: number;
  route?: PreviewRoute;
  /** The page is drawn dark (isDarkMode()). */
  dark?: boolean;
  /** The project's breakpoints (Config's), else 768 and 1024. */
  breakpoints?: { tablet: number; desktop: number };
  /** The project's messages, the language on screen and the project's own. */
  messages?: DuetMessages;
  language?: string;
  defaultLanguage?: string;
}
export function evaluate(
  expr: Expr | undefined,
  scope: Scope,
  context: EvaluationContext,
): unknown {
  if (!expr) return null;
  if (++context.steps > 30000)
    throw new Error("Preview evaluation limit exceeded.");
  const run = (node: Expr | undefined) => evaluate(node, scope, context);
  switch (expr.type) {
    case "literal":
      return expr.segments
        ? expr.segments
            .map((part) =>
              typeof part === "string" ? part : String(run(part) ?? ""),
            )
            .join("")
        : expr.value;
    case "ref": {
      if (/^[A-Z]/.test(expr.name)) return expr.name;
      let value: unknown = scope;
      for (const key of expr.name.split(".")) {
        if (
          !value ||
          typeof value !== "object" ||
          ["__proto__", "constructor", "prototype"].includes(key) ||
          !Object.hasOwn(value, key)
        )
          return null;
        value = (value as Record<string, unknown>)[key];
      }
      return value;
    }
    case "list":
      return expr.items.map(run);
    case "record": {
      const record: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(expr.entries)) record[key] = run(value);
      return record;
    }
    case "lambda":
      // A function of one item, run by a list function.
      return (value: unknown) => evaluate(expr.body, { ...scope, [expr.param]: value }, context);
    case "unary": {
      const value = run(expr.child);
      return expr.op === "!"
        ? !value
        : typeof value === "number"
          ? -value
          : null;
    }
    case "conditional":
      return run(run(expr.condition) ? expr.yes : expr.no);
    case "index": {
      const target = run(expr.target),
        index = run(expr.index);
      return Array.isArray(target) &&
        typeof index === "number" &&
        Number.isInteger(index)
        ? (target[index] ?? null)
        : target &&
            typeof target === "object" &&
            typeof index === "string" &&
            !["__proto__", "constructor", "prototype"].includes(index) &&
            Object.hasOwn(target, index)
          ? ((target as Scope)[index] ?? null)
          : null;
    }
    case "binary": {
      const left = run(expr.left);
      if (expr.op === "&&") return left ? run(expr.right) : left;
      if (expr.op === "||") return left || run(expr.right);
      if (expr.op === "??") return left ?? run(expr.right);
      const right = run(expr.right);
      if (expr.op === "==") return left === right;
      if (expr.op === "!=") return left !== right;
      if (left === null || right === null) return null;
      if (
        expr.op === "+" &&
        typeof left === "string" &&
        typeof right === "string"
      )
        return (left + right).slice(0, 8000);
      if (typeof left !== "number" || typeof right !== "number") {
        if (typeof left === "string" && typeof right === "string") {
          if (expr.op === "<") return left < right;
          if (expr.op === ">") return left > right;
          if (expr.op === "<=") return left <= right;
          if (expr.op === ">=") return left >= right;
        }
        return null;
      }
      switch (expr.op) {
        case "+":
          return left + right;
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return right ? left / right : null;
        case "%":
          return right ? left % right : null;
        case "<":
          return left < right;
        case "<=":
          return left <= right;
        case ">":
          return left > right;
        case ">=":
          return left >= right;
        default:
          return null;
      }
    }
    case "call": {
      const args = expr.positional.map(run),
        a = args[0],
        b = args[1],
        c = args[2];
      const number = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) ? value : 0;
      if (isLibraryCall(expr.name, args)) return libraryFunction(expr.name, args);
      if (expr.name === "t")
        return translate(context.messages, context.language ?? DEFAULT_LANGUAGE, context.defaultLanguage ?? DEFAULT_LANGUAGE, a, b);
      if (expr.name === "language") return context.language ?? context.defaultLanguage ?? DEFAULT_LANGUAGE;
      // A function of the page's own (a Let's x => …).
      const own = Object.hasOwn(scope, expr.name) ? scope[expr.name] : undefined;
      if (typeof own === "function") return (own as (value: unknown) => unknown)(a);
      switch (expr.name) {
        case "search":
          return searchRecords(Array.isArray(a) ? a : [], b, c);
        case "filter":
          return filterRecords(Array.isArray(a) ? a : [], b, c);
        case "isMobile":
          return deviceForWidth(context.width, context.breakpoints) === "mobile";
        case "isTablet":
          return deviceForWidth(context.width, context.breakpoints) === "tablet";
        case "isDesktop":
          return deviceForWidth(context.width, context.breakpoints) === "desktop";
        case "currentRoute":
          return (context.route ?? previewRoute()).path;
        case "isDarkMode":
          return !!context.dark;
        case "isCurrentRoute":
          return matchesRoute(context.route ?? previewRoute(), a);
        case "upper":
          return a == null ? null : String(a).toUpperCase();
        case "lower":
          return a == null ? null : String(a).toLowerCase();
        case "truncate":
          return a == null ? null : String(a).slice(0, Math.max(0, number(b)));
        case "length":
        case "count":
          return typeof a === "string" || Array.isArray(a) ? a.length : 0;
        case "join":
          return Array.isArray(a)
            ? a
                .map((value) =>
                  typeof value === "object" ? "" : String(value ?? ""),
                )
                .join(String(b ?? ""))
                .slice(0, 8000)
            : "";
        case "contains":
          return typeof a === "string"
            ? a.includes(String(b ?? ""))
            : Array.isArray(a)
              ? a.includes(b)
              : false;
        case "isEmpty":
          return a == null || a === "" || (Array.isArray(a) && !a.length);
        case "min":
          return Math.min(number(a), number(b));
        case "max":
          return Math.max(number(a), number(b));
        case "round":
          return Math.round(number(a));
        case "floor":
          return Math.floor(number(a));
        case "ceil":
          return Math.ceil(number(a));
        case "clamp":
          return Math.min(number(c), Math.max(number(b), number(a)));
        case "formatMoney":
          return typeof a === "number"
            ? new Intl.NumberFormat("en-ZA", {
                style: "currency",
                currency: String((scope.store as Scope)?.currency ?? "ZAR"),
              }).format(a / 100)
            : null;
        case "discountPercent":
          return typeof a === "number" &&
            typeof b === "number" &&
            b > a &&
            b > 0
            ? Math.round((1 - a / b) * 100)
            : 0;
        case "take":
          return Array.isArray(a)
            ? a.slice(0, Math.min(100, Math.max(0, number(b))))
            : [];
        case "first":
          return Array.isArray(a) ? (a[0] ?? null) : null;
        case "ratio": {
          const parts = String(a).split(":").map(Number);
          return parts.length === 2 &&
            parts.every((n) => Number.isFinite(n) && n > 0)
            ? parts[0] / parts[1]
            : null;
        }
        case "Responsive":
          return run(
            deviceForWidth(context.width, context.breakpoints) === "desktop"
              ? (expr.args.lg ?? expr.args.md ?? expr.args.base)
              : deviceForWidth(context.width, context.breakpoints) === "tablet"
                ? (expr.args.md ?? expr.args.base)
                : expr.args.base,
          );
        case "Insets":
        case "Border":
        case "BoxShadow":
        case "Corners":
        case "Span":
        case "Gradient":
        case "Asset":
          return Object.fromEntries(
            Object.entries(expr.args).map(([key, value]) => [key, run(value)]),
          );
        case "Route.order":
        case "Route.product":
        case "Route.category":
          return expr.name + ":" + String(run(expr.args.id) ?? "");
        default:
          return null;
      }
    }
  }
}
