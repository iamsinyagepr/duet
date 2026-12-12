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
/**
 * PickDate and PickTime in the preview: the browser's own picker (an input's
 * showPicker), from the value there is. What's chosen, or null when dismissed.
 */
export function pickNative(type: "date" | "time", current: unknown, min?: unknown, max?: unknown): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = type;
    input.value = typeof current === "string" ? current : "";
    if (typeof min === "string" && min) input.min = min.slice(0, 10);
    if (typeof max === "string" && max) input.max = max.slice(0, 10);
    Object.assign(input.style, { position: "fixed", bottom: "0", left: "50%", opacity: "0", width: "1px", height: "1px", pointerEvents: "none" });
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(value);
    };
    input.addEventListener("change", () => finish(input.value || null));
    input.addEventListener("cancel", () => finish(null));
    input.addEventListener("blur", () => window.setTimeout(() => finish(null), 300));
    document.body.append(input);
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  });
}

/** BoxShadow(...) values, one or a list, as CSS shadows (text ones have no spread). */
const customShadows = (value: unknown, text: boolean) => {
  const all = (Array.isArray(value) ? value : [value]).filter(
    (shadow): shadow is Record<string, unknown> => !!shadow && typeof shadow === "object",
  );
  if (!all.length) return undefined;
  const length = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0) + "px";
  return all
    .map((shadow) =>
      [length(shadow.x), length(shadow.y), length(Math.max(0, Number(shadow.blur) || 0)), !text && length(shadow.spread), tokenColor(shadow.color) ?? "rgba(0,0,0,0.2)"]
        .filter(Boolean)
        .join(" "),
    )
    .join(", ");
};
export const boxShadow = (value: unknown) => {
  if (value && typeof value === "object") return customShadows(value, false);
  const depth = shadowDepths[String(value).split(".").at(-1) ?? ""];
  return depth ? `0 ${depth[0]}px ${depth[1]}px color-mix(in srgb, var(--fixture-ink) 14%, transparent)` : undefined;
};
export const textShadow = (value: unknown) => {
  if (value && typeof value === "object") return customShadows(value, true);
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
