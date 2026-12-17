// Synced from Duet Studio (studio/src/lib/studio/resizeUnit.ts). Edit it there, then npm run sync.
/**
 * What a resize writes (Studio's preview and duet code's editor, from a
 * widget's handles): pixels (width: 240), or a share of the screen
 * (width: viewport.width * 0.6), which keeps its share on every device. The
 * choice is the person's, kept in this browser for both.
 */
import { useEffect, useState } from "react";
import type { Expr } from "./parser";

export type ResizeUnit = "px" | "screen";

const KEY = "duet-resize-unit";
const EVENT = "duet-resize-unit";

export const RESIZE_UNIT_LABEL: Record<ResizeUnit, string> = { px: "px", screen: "% screen" };

export function resizeUnit(): ResizeUnit {
  try {
    return localStorage.getItem(KEY) === "screen" ? "screen" : "px";
  } catch {
    return "px";
  }
}

export function setResizeUnit(unit: ResizeUnit) {
  try {
    localStorage.setItem(KEY, unit);
  } catch {
    /* not kept: this session only */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: unit }));
}

/** The unit, and a way to change it: every resize control in the window follows. */
export function useResizeUnit(): [ResizeUnit, (unit: ResizeUnit) => void] {
  const [unit, setUnit] = useState<ResizeUnit>(resizeUnit);
  useEffect(() => {
    const changed = () => setUnit(resizeUnit());
    window.addEventListener(EVENT, changed);
    window.addEventListener("storage", changed);
    return () => {
      window.removeEventListener(EVENT, changed);
      window.removeEventListener("storage", changed);
    };
  }, []);
  return [unit, setResizeUnit];
}

/** The screen's size, as viewport.width and viewport.height read it. */
export interface ScreenSize {
  width: number;
  height: number;
}

/** A share of the screen, as written: two decimals at most, never 0. */
function share(px: number, of: number): number {
  return Math.max(0.01, Math.round((px / Math.max(1, of)) * 100) / 100);
}

/** A size to write: pixels, or the screen's share (viewport.width * 0.6). */
export function sizeText(key: "width" | "height", px: number, unit: ResizeUnit, screen: ScreenSize): string {
  if (unit === "px") return String(Math.round(px));
  const of = key === "width" ? screen.width : screen.height;
  const k = share(px, of);
  return k === 1 ? `viewport.${key}` : `viewport.${key} * ${k}`;
}

/** A size as it's shown while it's dragged: 240, or 60% of the screen's width. */
export function sizeLabel(key: "width" | "height", px: number, unit: ResizeUnit, screen: ScreenSize): string {
  if (unit === "px") return String(Math.round(px));
  return `${Math.round(share(px, key === "width" ? screen.width : screen.height) * 100)}%`;
}

/**
 * Whether a size is the screen's share, as a resize writes it
 * (viewport.width, viewport.width * 0.6, 0.6 * viewport.width): one a
 * resize may write over, as it may a number.
 */
export function isScreenSize(expr: Expr | undefined): boolean {
  if (!expr) return false;
  const viewportRef = (e: Expr) => e.type === "ref" && /^viewport\.(width|height)$/.test(e.name);
  const number = (e: Expr) => e.type === "literal" && typeof e.value === "number";
  if (viewportRef(expr)) return true;
  return expr.type === "binary" && expr.op === "*" && ((viewportRef(expr.left) && number(expr.right)) || (number(expr.left) && viewportRef(expr.right)));
}
