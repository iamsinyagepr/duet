// A Box's hover:, pressed: and focused: styles (Style(...)), as every
// renderer draws them: the Box rewritten so each value it overrides is a
// conditional on the Box's own state, read as #states.hovered,
// #states.pressed and #states.focused inside a wrapper that tracks them
// (StudioStates in the app, W.States on the website, SourceStates in the
// preview). The Go compilers have the same rewrite (cdsl/states.go).
import type { CallExpr, Expr } from "./parser";

/** The Box's states, as the wrapper names them; pressed wins, then hover, then focus. */
export const STATE_STYLES = ["pressed", "hover", "focused"] as const;
const STATE_KEY: Record<(typeof STATE_STYLES)[number], string> = { pressed: "pressed", hover: "hovered", focused: "focused" };

/** What a Style can change, and its value on a Box that doesn't say. */
export const STYLE_PROPERTIES: Record<string, string | number | null> = {
  background: null,
  border: null,
  shadow: null,
  radius: null,
  opacity: 1,
  scale: 1,
  rotate: 0,
  translateX: 0,
  translateY: 0,
};

/** The name the wrapper's states go by inside it: no source can write it. */
export const STATES_NAME = "#states";

/** Whether a Box has state styles. */
export function hasStateStyles(node: CallExpr): boolean {
  return node.name === "Box" && STATE_STYLES.some((state) => node.args[state]);
}

/** The Box with its state styles folded into its values (and gone as arguments). */
export function withStateStyles(node: CallExpr): CallExpr {
  const args: Record<string, Expr> = Object.create(null);
  for (const [key, value] of Object.entries(node.args)) if (!(STATE_STYLES as readonly string[]).includes(key)) args[key] = value;
  const at = { from: node.from, to: node.to };
  for (const property of Object.keys(STYLE_PROPERTIES)) {
    const layers = STATE_STYLES.flatMap((state) => {
      const style = node.args[state];
      const value = style?.type === "call" && style.name === "Style" ? style.args[property] : undefined;
      return value ? [{ state, value }] : [];
    });
    if (!layers.length) continue;
    const fallback = STYLE_PROPERTIES[property];
    let value: Expr = node.args[property] ?? { type: "literal", value: fallback, ...at };
    for (const { state, value: over } of [...layers].reverse())
      value = { type: "conditional", condition: { type: "ref", name: STATES_NAME + "." + STATE_KEY[state], ...at }, yes: over, no: value, ...at };
    args[property] = value;
  }
  return { ...node, args };
}
