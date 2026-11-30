import { appFiles } from "../../../../lib/studio/appFiles";
import { type StudioProject, type StudioRevision, makeId } from "../../../../lib/studio/types";

export function revisionOf(project: StudioProject, label: string): StudioRevision {
  // A Dart project's files (up to 1.5 MB) aren't copied into each revision:
  // fifty of them wouldn't fit in a saved project. Its revisions say when it
  // was saved; the Duet kept before converting stays as it was.
  const { dartProject: _files, ...files } = appFiles(project);
  return {
    ...(project.language === "dart" ? files : appFiles(project)),
    id: makeId(),
    name: project.name,
    description: project.description,
    source: project.source,
    exampleId: project.exampleId,
    preview: { ...project.preview },
    label,
    createdAt: new Date().toISOString(),
  };
}
export function validateName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 60)
    throw new Error("Choose a name between 1 and 60 characters.");
  return trimmed;
}
