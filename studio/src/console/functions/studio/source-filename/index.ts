import type { StudioProject } from "../../../../lib/studio/types";

export function sourceFilename(project: StudioProject) {
  return (
    (project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "component") + ".duet"
  );
}
