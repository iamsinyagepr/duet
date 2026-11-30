import { validSnapshot } from "./localRepository";
import { makeId, type StudioProject } from "./types";

/**
 * A Studio project as a file: `<name>.upskale.json`, for keeping a copy,
 * moving it to another computer or account, or sending it to someone.
 * Exported as it is, history and all; read back through the same checks a
 * saved snapshot gets, so a file can't put anything into Studio that Studio
 * wouldn't have saved itself.
 */
export const PROJECT_FILE_FORMAT = "upskale-studio-project";
export const PROJECT_FILE_EXTENSION = ".upskale.json";

interface ProjectFile {
  format: typeof PROJECT_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  project: StudioProject;
}

export function projectFileName(project: Pick<StudioProject, "name">): string {
  const base =
    project.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "project";
  return base + PROJECT_FILE_EXTENSION;
}

export function projectFileOf(project: StudioProject, now = new Date()): string {
  const file: ProjectFile = {
    format: PROJECT_FILE_FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    project,
  };
  return JSON.stringify(file, null, 2) + "\n";
}

/**
 * The project in a file, ready for `accountId`'s Studio, this account as its
 * owner. A file of a project the account has (its id in `existingIds`) keeps
 * that id: importing it updates the project, so an edited export syncs back
 * instead of making a second one. Any other file gets a new id and a name
 * that doesn't clash with one already there. Throws a message a person can
 * act on when the file isn't a Studio project.
 */
export function readProjectFile(
  text: string,
  accountId: string,
  existingNames: string[],
  newId: () => string = makeId,
  now = new Date(),
  existingIds: string[] = [],
): StudioProject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Studio project (it isn't JSON).");
  }
  const file = parsed as Partial<ProjectFile> | null;
  if (!file || file.format !== PROJECT_FILE_FORMAT) {
    throw new Error("That file isn't a Studio project.");
  }
  if (file.version !== 1) {
    throw new Error("That project was saved by a newer Studio. Update the app and try again.");
  }
  const fileId = (file.project as Partial<StudioProject> | undefined)?.id;
  const same = typeof fileId === "string" && existingIds.includes(fileId);
  const project: StudioProject = {
    ...(file.project as StudioProject),
    id: same ? fileId : newId(),
    accountId,
    updatedAt: now.toISOString(),
  };
  const taken = new Set(existingNames.map((name) => name.toLowerCase()));
  if (!same && typeof project.name === "string" && taken.has(project.name.toLowerCase())) {
    project.name = (project.name.slice(0, 49) + " (imported)").slice(0, 60);
  }
  if (Array.isArray(project.revisions)) project.revisions = project.revisions.slice(-50);
  if (!validSnapshot({ schemaVersion: 1, projects: [project], library: [] }, accountId)) {
    throw new Error("That project file is damaged or incomplete, so it wasn't imported.");
  }
  return project;
}
