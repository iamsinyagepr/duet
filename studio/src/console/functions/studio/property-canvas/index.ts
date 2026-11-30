import { storage } from "../../../../platform";
import type { Point } from "../../../../components/studio/PropertyCanvas";
import { ZOOM_KEY, ZOOMS } from "../../../constants/studio/property-canvas/index";

export function readPositions(key: string): Record<string, Point> {
  try {
    const saved = JSON.parse(storage.get(key) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}
export function readZoom(): number {
  try {
    const saved = Number(storage.get(ZOOM_KEY));
    return ZOOMS.includes(saved) ? saved : 1;
  } catch {
    return 1;
  }
}
