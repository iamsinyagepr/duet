import { createFileRoute } from "@tanstack/react-router";
import "../styles/studio.css";
import { StudioPanelWindow } from "../console/components/studio/panel-window/StudioPanelWindow";

/**
 * A project's output panel (Problems, Checks, Revisions, Run) in its own
 * window: no chrome, just the panel. What it shows comes from the editor
 * (src/lib/studio/panelChannel.ts).
 */
export const Route = createFileRoute("/studio-panel/$projectId")({
  component: StudioPanelWindow,
  // A detached window opens straight on its content.
  pendingComponent: () => null,
  pendingMs: 0,
  pendingMinMs: 0,
});
