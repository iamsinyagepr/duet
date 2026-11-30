import type { CanvasLink } from "../../../../components/studio/PropertyCanvas";

export const CARD_WIDTH = 248;
export const MIN_CARD_WIDTH = 184;
export const GAP = 16;
export const LINK_GAP = 44;
export const PAD = 16;
/**
 * The canvas is "infinite": the cards' origin sits this far inside the
 * scrollable area, so there is room to scroll and pan in every direction.
 */
export const ORIGIN = 3000;
export const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
export const ZOOM_KEY = "upskale.studio.canvas-zoom";
export const LABELS: Record<CanvasLink["kind"], string> = { writes: "sets", reads: "reads", calls: "calls", drives: "drives", passes: "passes", child: "", uses: "built from" };
