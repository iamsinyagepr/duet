/**
 * A project that lives in a folder (StudioProject.folder): the folder is the
 * source of truth. Opening reads it; every save writes only the files whose
 * text changed (and removes only Studio's own sources the project no longer
 * has); Studio's own store keeps the working copy and the revisions.
 *
 * What was last read or written is remembered per project, so a save knows
 * what's on disk without reading it again, and an edit made outside Studio
 * since (in another editor, by git) is found before it's written over.
 */
import type { FolderFile, FolderRef, ProjectFolders } from "../../platform/types";
import {
  folderChanges,
  folderSettings,
  isDuetFolder,
  projectFolderFiles,
  readProjectFolder,
  type FolderProject,
} from "./projectFolder";
import type { StudioProject } from "./types";

/** The folder's parts of a project: what its files say, which replace the stored copy's. */
const FOLDER_KEYS = [
  "name",
  "description",
  "source",
  "config",
  "pages",
  "shellSource",
  "libSource",
  "typesSource",
  "dataFiles",
  "messages",
  "defaultLanguage",
  "auth",
  "entryPageId",
  "componentSources",
  "packages",
] as const;

export function withFolder(project: StudioProject, folder: FolderProject): StudioProject {
  const next: StudioProject = { ...project };
  for (const key of FOLDER_KEYS) {
    const value = folder[key as keyof FolderProject];
    if (value === undefined) delete (next as unknown as Record<string, unknown>)[key];
    else (next as unknown as Record<string, unknown>)[key] = value;
  }
  return next;
}

export class FolderSync {
  /** What each project's folder held when last read or written: its files, by project id. */
  private known = new Map<string, FolderFile[]>();

  constructor(private folders: ProjectFolders) {}

  /** Reads a folder that should hold a Duet project: its project, or why it can't be opened. */
  async open(folder: FolderRef): Promise<{ project: FolderProject; files: FolderFile[] }> {
    const files = await this.folders.read(folder);
    if (!isDuetFolder(files))
      throw new Error(`${folder.name} has no duet.json: choose a Duet project's folder (duet new makes one), or save a project into an empty folder.`);
    return { project: readProjectFolder(files, folder.name), files };
  }

  /** Remembers what's on disk for a project, as just read. */
  remember(projectId: string, files: FolderFile[]) {
    this.known.set(projectId, files);
  }

  forget(projectId: string) {
    this.known.delete(projectId);
  }

  /** The project as its folder has it now. */
  async refresh(project: StudioProject): Promise<StudioProject> {
    if (!project.folder) return project;
    const { project: read, files } = await this.open(project.folder);
    this.known.set(project.id, files);
    return withFolder(project, read);
  }

  /**
   * Writes a project into its folder: only what changed. A file changed on
   * disk since Studio last read it is not written over: the save stops and
   * says which, so the person can reload from the folder (or keep theirs).
   */
  async write(project: StudioProject): Promise<void> {
    if (!project.folder) return;
    const disk = await this.folders.read(project.folder);
    const known = this.known.get(project.id);
    if (known) {
      const was = new Map(known.map((file) => [file.path, file.content.replace(/\r\n/g, "\n")]));
      const outside = disk.filter((file) => was.has(file.path) && was.get(file.path) !== file.content.replace(/\r\n/g, "\n"));
      if (outside.length)
        throw new Error(
          `${outside.map((file) => file.path).join(", ")} changed in the folder outside Studio. Reload the project from its folder before saving, so neither change is lost.`,
        );
    }
    const after = projectFolderFiles(project, folderSettings(disk));
    const { write, remove } = folderChanges(disk, after);
    if (write.length || remove.length) await this.folders.write(project.folder, write, remove);
    const removed = new Set(remove);
    const written = new Map(after.map((file) => [file.path, file]));
    this.known.set(project.id, [
      ...disk.filter((file) => !removed.has(file.path) && !written.has(file.path)),
      ...after,
    ]);
  }

  /** Writes a whole project into a folder that has none yet (an empty folder, or one without duet.json). */
  async create(project: StudioProject, folder: FolderRef): Promise<void> {
    const disk = await this.folders.read(folder);
    if (isDuetFolder(disk)) throw new Error(`${folder.name} already holds a Duet project: open it instead, or choose an empty folder.`);
    const files = projectFolderFiles(project);
    await this.folders.write(folder, files, []);
    this.known.set(project.id, files);
  }
}
