import type { StudioProject } from "../../../../lib/studio/types";
import { platform } from "../../../../platform";
import { RunControls } from "./RunControls";

/** The editor toolbar's device, Run or Stop, and hot reload. Nothing on the web. */
export function EditorRunControls(props: { project: StudioProject; onOutput(): void }) {
  return platform().flutter ? <RunControls {...props} /> : null;
}
