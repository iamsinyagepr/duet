import { createFileRoute } from "@tanstack/react-router";
import "../styles/studio.css";
import { StudioPreviewWindow } from "../console/components/studio/preview-window/StudioPreviewWindow";

/**
 * A project's preview in its own window: just the device. Everything it
 * shows comes from the editor (src/lib/studio/previewChannel.ts).
 */
export const Route = createFileRoute("/studio-preview/$projectId")({
  component: StudioPreviewWindow,
  pendingComponent: () => null,
  pendingMs: 0,
  pendingMinMs: 0,
});
