import { useSyncExternalStore } from "react";
import type { PreviewDataEntry } from "./previewImports";

/**
 * What the preview's data is, for the editor's Data panel: each of the page's
 * own Data (previewImports.ts) as it ran, and where the built-ins (store,
 * products, the cart…) come from. The preview publishes it; the panel reads
 * it. In this window only: a preview in a window of its own isn't seen here.
 */
export interface PreviewDataStatus {
  /** The page it's about. */
  pageId?: string;
  /** Where the built-ins come from: a live API (its address), or samples. */
  builtIns: { source: "live" | "sample"; base?: string };
  entries: PreviewDataEntry[];
}

let current: PreviewDataStatus = { builtIns: { source: "sample" }, entries: [] };
const listeners = new Set<() => void>();

export function publishPreviewData(next: PreviewDataStatus) {
  // Only a real change: the preview publishes on every render.
  if (JSON.stringify(next, (key, value) => (key === "value" ? undefined : value)) === JSON.stringify(current, (key, value) => (key === "value" ? undefined : value))) return;
  current = next;
  for (const listener of listeners) listener();
}

export function usePreviewData(): PreviewDataStatus {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
