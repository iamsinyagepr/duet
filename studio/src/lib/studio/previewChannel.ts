import type { StudioConfig } from "./projectConfig";
import type { SourceSelection } from "./sourceTree";
import type { PreviewSettings, StudioPage } from "./types";

/**
 * Studio's preview in its own window (desktop: its own window and renderer
 * process; web: a popup), fed by the editor.
 *
 * One BroadcastChannel per project. The editor owns the project: it sends the
 * preview everything it needs to draw (`state`) on every change, unsaved edits
 * included, and the preview sends back what the person did in it (picked an
 * element, opened a component, changed the device, moved between pages).
 * Desktop windows share one WebView2 profile and origin, so the same channel
 * works between them as between browser tabs.
 */

/** Live storefront data's values (LiveData without its functions). */
export interface LiveSnapshot {
  connection: { base: string; id: string; token: string };
  mode: "fixtures" | "live";
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  apiError?: unknown;
  store?: unknown;
  menu?: unknown;
  cuisines?: unknown;
  deliveryOptions?: unknown;
  products: unknown[];
  stores: unknown[];
}

/** LiveData's functions, run by the editor when the preview calls them. */
export const LIVE_METHODS = [
  "setConnection",
  "connect",
  "disconnect",
  "selectStore",
  "searchStores",
  "searchAddresses",
  "resolveAddress",
  "storeCities",
] as const;
export type LiveMethod = (typeof LIVE_METHODS)[number];

/** Everything the preview window draws from. */
export interface DetachedPreviewState {
  projectName: string;
  /** The page being previewed (or the project's single source). */
  previewSource: string;
  /** The app shell, when the project has one that isn't a shared header. */
  shellSource?: string;
  componentSources?: Record<string, string>;
  /** lib.duet, with the project's packages' lets. */
  libSource?: string;
  config?: StudioConfig;
  settings: PreviewSettings;
  documentId: string;
  pageKey?: string;
  selectedSource?: SourceSelection;
  selectElements: boolean;
  componentVariants?: Record<string, string>;
  pages?: StudioPage[];
  currentPage?: Pick<StudioPage, "id" | "path">;
  routeParams?: Record<string, string>;
  live: LiveSnapshot | null;
}

export type EditorMessage =
  | { from: "editor"; type: "state"; state: DetachedPreviewState }
  | { from: "editor"; type: "ping" }
  /** The project closed (or the preview was docked): the window closes. */
  | { from: "editor"; type: "closing" }
  | { from: "editor"; type: "result"; id: number; ok: true; value: unknown }
  | { from: "editor"; type: "result"; id: number; ok: false; error: string };

export type PreviewMessage =
  | { from: "preview"; type: "ready" }
  | { from: "preview"; type: "pong" }
  | { from: "preview"; type: "select"; selection: SourceSelection }
  | { from: "preview"; type: "open-component"; origins: SourceSelection[] }
  | { from: "preview"; type: "navigate"; pageId: string; params?: Record<string, string> }
  | { from: "preview"; type: "settings"; patch: Partial<PreviewSettings> }
  | { from: "preview"; type: "inspect"; value: boolean }
  | { from: "preview"; type: "call"; id: number; method: LiveMethod; args: unknown[] }
  /** The person docked it or closed its window: the editor shows it again. */
  | { from: "preview"; type: "closed" };

/** The key of a project's preview window and channel. */
export const previewKey = (projectId: string) => "studio-preview-" + projectId;

/** The page a detached preview opens at. */
export const previewPath = (projectId: string) => "/studio-preview/" + encodeURIComponent(projectId);

/** How often the editor checks the window is still there, and how long silence means it was closed. */
export const PING_EVERY_MS = 2000;
export const GONE_AFTER_MS = 7000;

export interface PreviewChannel<Out, In> {
  post(message: Out): void;
  /** Messages from the other side only. Returns the unsubscribe. */
  listen(handler: (message: In) => void): () => void;
  close(): void;
}

function channel<Out extends { from: string }, In extends { from: string }>(
  projectId: string,
  side: Out["from"],
): PreviewChannel<Out, In> {
  const raw = new BroadcastChannel(previewKey(projectId));
  return {
    post: (message) => raw.postMessage(message),
    listen(handler) {
      const receive = (event: MessageEvent) => {
        const message = event.data as In | null;
        if (message && typeof message === "object" && message.from && message.from !== side) handler(message);
      };
      raw.addEventListener("message", receive);
      return () => raw.removeEventListener("message", receive);
    },
    close: () => raw.close(),
  };
}

export const editorChannel = (projectId: string) => channel<EditorMessage, PreviewMessage>(projectId, "editor");
export const previewChannel = (projectId: string) => channel<PreviewMessage, EditorMessage>(projectId, "preview");
