import type { Expr } from "./parser";
import type { Scope } from "./evaluator";

const callback = Symbol("Duet callback");
export interface ActionCallback {
  readonly [callback]: true;
  readonly expression: Expr;
  readonly scope: Scope;
}
export function isActionCallback(value: unknown): value is ActionCallback {
  return !!value && typeof value === "object" && callback in value;
}
/** Actions are source expressions with their owner's scope, never JavaScript functions. */
export function captureAction(
  expression: Expr | undefined,
  scope: Scope,
  resolve: (expression: Expr, scope: Scope) => unknown,
): ActionCallback | null {
  if (!expression) return null;
  if (expression.type === "ref") {
    const forwarded = resolve(expression, scope);
    return isActionCallback(forwarded) ? forwarded : null;
  }
  if (expression.type !== "call" && expression.type !== "conditional")
    return null;
  return { [callback]: true, expression, scope };
}
