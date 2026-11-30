import { type ReactNode } from "react";



export interface CanvasCard {
  id: string;
  /** Properties fill the left columns; states and options sit to their right. */
  kind: "property" | "state" | "option" | "condition" | "widget";
  label: string;
  /** Narrower than the other cards (a name pill). */
  width?: number;
  /**
   * Linked to nothing here (a state or option): kept off the canvas, in the
   * dock on its left, until it's added from there.
   */
  parked?: boolean;
  /** The card's content, given its drag handle to place in its header. */
  render: (handle: ReactNode) => ReactNode;
}

export interface CanvasLink {
  from: string;
  to: string;
  /**
   * writes: SetState/Toggle; reads: state.x / options.x in an expression;
   * calls: RunAction; drives: a property that changes with a state/option;
   * passes: a state/option handed to a shared widget's option (the tree).
   */
  kind: "writes" | "reads" | "calls" | "drives" | "passes" | "child" | "uses";
  /** Drawn for a widget nested out of view (dashed), to its nearest shown card. */
  nested?: boolean;
  /** In place of the kind's own label. */
  label?: string;
}

/** Where each card goes, when not the automatic property layout (the widget tree). */
export type CanvasLayout = (cards: CanvasCard[], size: (id: string) => { w: number; h: number }, cardWidth: number) => Record<string, { x: number; y: number }>;

export type Point = { x: number; y: number };

export { default } from "../../console/components/studio/property-canvas/PropertyCanvas";

export { readPositions, readZoom } from "../../console/functions/studio/property-canvas/index";
export { CARD_WIDTH, MIN_CARD_WIDTH, GAP, LINK_GAP, PAD, ORIGIN, ZOOMS, ZOOM_KEY, LABELS } from "../../console/constants/studio/property-canvas/index";
