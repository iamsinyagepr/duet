import { validCustomTokenName } from "../../../../lib/studio/projectConfig";
import type { InputValue } from "../../../../lib/studio/formRuntime";
import { evaluate } from "../../../../lib/studio/evaluator";
import type { SourceAnalysis } from "../../../../lib/studio/languageService";
import { shadowDepths, anchors, colors } from "../../../constants/studio/source-renderer/index";

export const key = (value: unknown) =>
  typeof value === "string" ? (value.split(".").at(-1) ?? "") : "";
export const bounded = (value: unknown, fallback = 0, max = 1200) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(0, value))
    : fallback;
export const boxShadow = (value: unknown) => {
  const depth = shadowDepths[String(value).split(".").at(-1) ?? ""];
  return depth ? `0 ${depth[0]}px ${depth[1]}px color-mix(in srgb, var(--fixture-ink) 14%, transparent)` : undefined;
};
export const textShadow = (value: unknown) => {
  const depth = shadowDepths[String(value).split(".").at(-1) ?? ""];
  return depth ? `0 ${depth[0] / 2}px ${depth[1] / 2}px color-mix(in srgb, var(--fixture-ink) 25%, transparent)` : undefined;
};
export const anchorSide = (name: string) => {
  const [x, y] = anchors[name] ?? ["center", "end"];
  return [y === "start" ? "top" : y === "end" ? "bottom" : "", x === "start" ? "left" : x === "end" ? "right" : ""]
    .filter(Boolean)
    .join(" ") || "bottom";
};
/** A Gradient as CSS: from, its via colours in order, then to; linear, radial or sweep. */
export const gradientCss = (gradient: Record<string, unknown>) => {
  const colors = [gradient.from, ...(Array.isArray(gradient.via) ? gradient.via : []), gradient.to].map((color) => tokenColor(color) ?? "transparent").join(", ");
  const style = key(gradient.style);
  if (style === "radial") return `radial-gradient(circle, ${colors})`;
  if (style === "sweep") return `conic-gradient(from 90deg, ${colors})`;
  return `linear-gradient(to ${anchorSide(key(gradient.end) || "bottom")}, ${colors})`;
};
export const tokenColor = (value: unknown) => {
  const name = key(value);
  return (
    colors[name] ??
    (validCustomTokenName(name) ? `var(--studio-color-${name})` : undefined)
  );
};
export function stateDefaults(definition: SourceAnalysis): Record<string, InputValue> {
  return Object.fromEntries(
    [...definition.states].map(([name, expr]) => [
      name,
      evaluate(expr, {}, { width: 375, steps: 0 }) as InputValue,
    ]),
  );
}
