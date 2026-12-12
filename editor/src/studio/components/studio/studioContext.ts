// Synced from Duet Studio (studio/src/components/studio/studioContext.ts). Edit it there, then npm run sync.
import { type StudioProject, type StorageMode, type ProjectType } from "../../lib/studio/types";
import type { FolderRef } from "../../platform/types";


export interface StudioContextValue {
  projects: StudioProject[];
  loading: boolean;
  mode: StorageMode;
  /** From a starter example, the blank website, or a store template (templates.ts). */
  createProject(exampleId: string, name: string, type?: ProjectType): Promise<StudioProject>;
  saveProject(draft: StudioProject, label?: string): Promise<StudioProject>;
  renameProject(id: string, name: string): Promise<void>;
  duplicateProject(id: string): Promise<StudioProject>;
  /** A project from a `.upskale.json` file (src/lib/studio/projectFile.ts), added as a new one. */
  importProject(fileText: string): Promise<StudioProject>;
  deleteProject(id: string): Promise<void>;
  restoreRevision(
    projectId: string,
    revisionId: string,
  ): Promise<StudioProject>;
  /**
   * Projects whose folder can't be used right now, by id: locked (a browser
   * must be allowed again after a reload: reconnectFolder, from a click) or
   * unreadable (the message says why). Saving skips their folder meanwhile.
   */
  folderTrouble: Record<string, { locked: boolean; message: string }>;
  /**
   * Opens a Duet project folder (duet.json and its sources): this one, or the
   * one the person chooses. The project, or null when none was chosen.
   */
  openFolder(folder?: FolderRef): Promise<StudioProject | null>;
  /** Writes a project into a folder of the person's choosing and keeps it there from then on. */
  saveToFolder(id: string): Promise<StudioProject | null>;
  /** Asks again for a folder a browser forgot, then reads it. */
  reconnectFolder(id: string): Promise<void>;
  /** Reads the project from its folder again, over what Studio has. */
  reloadFromFolder(id: string): Promise<StudioProject>;
  /** Stops keeping the project in its folder (the folder's files stay as they are). */
  unlinkFolder(id: string): Promise<void>;
}

export { useStudio } from "../../functions/studio/studio-context/index";
export { StudioContext } from "../../constants/studio/studio-context/index";
