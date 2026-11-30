import type { SourceAnalysis } from "./languageService";
import type { StudioProject } from "./types";

/**
 * Studio's output panel (Problems, Checks, Revisions, Run) in its own window,
 * fed by the editor: the same arrangement as the detached preview
 * (previewChannel.ts). One BroadcastChannel per project; the editor sends what
 * the panel shows whenever it changes, and the panel sends back what the
 * person did there (picked a problem, changed tab, put it back). The Run tab's
 * run is shared between windows by flutterRuns.ts itself.
 */

export type PanelTab = "problems" | "data" | "checks" | "revisions" | "run";

export interface DetachedPanelState {
  /** The project as it's being edited, unsaved changes included. */
  project: StudioProject;
  /** The open document's source: problems' line numbers count in it. */
  source: string;
  diagnostics: SourceAnalysis["diagnostics"];
  tab: PanelTab;
}

export type EditorToPanel =
  | { from: "editor"; type: "state"; state: DetachedPanelState }
  | { from: "editor"; type: "ping" }
  /** The project closed (or the panel was put back): the window closes. */
  | { from: "editor"; type: "closing" };

export type PanelToEditor =
  | { from: "panel"; type: "ready" }
  | { from: "panel"; type: "pong" }
  | { from: "panel"; type: "reveal"; from_: number; to: number }
  | { from: "panel"; type: "tab"; tab: PanelTab }
  /** Put back in the editor, or its window closed: the editor shows it again. */
  | { from: "panel"; type: "closed" };

/** The key of a project's panel window and channel. */
export const panelKey = (projectId: string) => "studio-panel-" + projectId;

/** The page a detached panel opens at. */
export const panelPath = (projectId: string) => "/studio-panel/" + encodeURIComponent(projectId);

export interface PanelChannel<Out, In> {
  post(message: Out): void;
  /** Messages from the other side only. Returns the unsubscribe. */
  listen(handler: (message: In) => void): () => void;
  close(): void;
}

function channel<Out extends { from: string }, In extends { from: string }>(projectId: string, side: Out["from"]): PanelChannel<Out, In> {
  const raw = new BroadcastChannel(panelKey(projectId));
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

export const editorPanelChannel = (projectId: string) => channel<EditorToPanel, PanelToEditor>(projectId, "editor");
export const panelWindowChannel = (projectId: string) => channel<PanelToEditor, EditorToPanel>(projectId, "panel");
