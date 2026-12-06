import { ensureEditableComponentSources } from "../../../../lib/studio/componentMigration";
import { withImports } from "../../../../lib/studio/migrateImports";
import { ensurePlacedHeader } from "../../../../lib/studio/projectComponents";
import { ensureStorefrontFlow } from "../../../../lib/studio/storefrontTemplate";
import { appFiles, validAppFiles } from "../../../../lib/studio/appFiles";
import { type ReactNode, useMemo, useState, useRef, useEffect, useCallback } from "react";
import { getExample } from "../../../../lib/studio/exampleSources";
import { websiteFiles, blankWebsite, storeTemplate } from "../../../../lib/studio/templates";
import { LocalStudioRepository } from "../../../../lib/studio/localRepository";
import type { StudioRepository } from "../../../../lib/studio/repository";
import { platform } from "../../../../platform";
import { FolderSync, withFolder } from "../../../../lib/studio/folderSync";
import { readProjectFile } from "../../../../lib/studio/projectFile";
import { type StudioSnapshot, type StorageMode, type StudioExample, type StudioProject, makeId, defaultPreview, type ProjectType, sourceBytes, MAX_SOURCE_BYTES, type StudioRevision } from "../../../../lib/studio/types";
import { type StudioContextValue } from "../../../../components/studio/studioContext";
import { StudioContext } from "../../../../constants/studio/studio-context/index";
import { initial } from "../../../constants/studio/studio-provider/index";
import { validateName, revisionOf } from "../../../functions/studio/studio-provider/index";

export function StudioProvider({
  accountId,
  children,
}: {
  accountId: string;
  children: ReactNode;
}) {
  // Projects are this device's: the platform's own store (desktop: SQLite,
  // else this browser's IndexedDB) keeps every project and its revisions,
  // so editing never waits on anything. A project in a folder (a Duet
  // project, as the CLI keeps it) is also written there on every save, and
  // read from there when Studio opens: the folder is its source of truth.
  const repository = useMemo(
    (): StudioRepository => platform().studioRepository?.(accountId) ?? new LocalStudioRepository(accountId),
    [accountId],
  );
  const folders = useMemo(() => new FolderSync(platform().folders), []);
  /** Folders this browser must be allowed to use again (after a reload), and folders that couldn't be read: by project id. */
  const [folderTrouble, setFolderTrouble] = useState<Record<string, { locked: boolean; message: string }>>({});
  useEffect(() => repository.onModeChange?.(setMode), [repository]);
  const [snapshot, setSnapshot] = useState<StudioSnapshot>(initial);
  const latest = useRef(snapshot);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<StorageMode>("device");
  useEffect(() => {
    let cancelled = false;
    repository.load().then(async (data) => {
      if (cancelled) return;
      const trouble: Record<string, { locked: boolean; message: string }> = {};
      const projects = await Promise.all(
        data.projects.map(async (project) => {
          // A folder's project as the folder has it now (edited outside
          // Studio since, by git or another editor): its files as they are,
          // not migrated, so nothing in it changes until it's edited.
          if (project.folder) {
            if (!(await platform().folders.granted(project.folder))) {
              trouble[project.id] = { locked: true, message: `Allow Duet Studio to use ${project.folder.name} again.` };
              return project;
            }
            try {
              return await folders.refresh(project);
            } catch (error) {
              trouble[project.id] = { locked: false, message: error instanceof Error ? error.message : String(error) };
              return project;
            }
          }
          // A page's route, data and SEO live in its source now: an older
          // project's settings move there as it opens (pageSource.ts).
          return withImports(ensureEditableComponentSources(ensurePlacedHeader(ensureStorefrontFlow(project))));
        }),
      );
      if (cancelled) return;
      data = { ...data, projects };
      setFolderTrouble(trouble);
      latest.current = data;
      setSnapshot(data);
      setMode(repository.mode);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [repository]);
  const commit = useCallback(
    (change: (snapshot: StudioSnapshot) => StudioSnapshot) => {
      const next = change(latest.current);
      latest.current = next;
      setSnapshot(next);
      const operation = queue.current
        .then(() => repository.save(next))
        .then(() => setMode(repository.mode));
      queue.current = operation.catch(() => {});
      return operation;
    },
    [repository],
  );
  const createFromExample = useCallback(
    async (input: StudioExample, name: string, type = input.type) => {
      const example = websiteFiles(input, type);
      const now = new Date().toISOString();
      const project: StudioProject = {
        ...withImports(appFiles(example)),
        id: makeId(),
        accountId,
        name: validateName(name),
        description: example.description,
        exampleId: example.id,
        source: example.source,
        type: example.type,
        createdAt: now,
        updatedAt: now,
        preview: defaultPreview(example.variants[0]),
        revisions: [],
      };
      project.revisions = [revisionOf(project, "Created from " + example.name)];
      await commit((data) => ({
        ...data,
        projects: [project, ...data.projects],
      }));
      return project;
    },
    [accountId, commit],
  );
  const createProject = useCallback(
    (exampleId: string, name: string, type?: ProjectType) =>
      createFromExample(
        exampleId === blankWebsite.id ? blankWebsite : storeTemplate(exampleId)?.example ?? getExample(exampleId),
        name,
        type,
      ),
    [createFromExample],
  );
  const saveProject = useCallback(
    async (draft: StudioProject, label = "Autosaved") => {
      draft = withImports(
        ensureEditableComponentSources(
          ensurePlacedHeader(ensureStorefrontFlow(draft)),
        ),
      );
      // Projects saved before Studio needed no sign-in are this device's now.
      draft = { ...draft, accountId };
      if (sourceBytes(draft.source) > MAX_SOURCE_BYTES)
        throw new Error("Source is limited to 64 KB.");
      if (!validAppFiles(draft))
        throw new Error(
          "App files must have valid routes, unique page IDs and sources under 64 KB (512 KB total).",
        );
      const name = validateName(draft.name);
      const current = latest.current.projects.find(
        (project) => project.id === draft.id,
      );
      if (!current) throw new Error("This project has been removed.");
      // Converting to Dart is for good: a Dart project is never saved as Duet again.
      if (current.language === "dart" && draft.language !== "dart")
        throw new Error("This project is Dart now: it can't be turned back into Duet.");
      const project = {
        ...draft,
        name,
        updatedAt: new Date().toISOString(),
        revisions: [
          ...current.revisions,
          revisionOf({ ...draft, name }, label),
        ].slice(-50),
      };
      await commit((data) => ({
        ...data,
        projects: data.projects.map((p) => (p.id === project.id ? project : p)),
      }));
      // Its folder too, when it has one: only the files that changed.
      if (project.folder && !folderTrouble[project.id]) await folders.write(project);
      return project;
    },
    [accountId, commit, folders, folderTrouble],
  );
  /** Adds a project read from a folder (or refreshes the one already open from it). */
  const addFromFolder = useCallback(
    async (folder: { id: string; name: string }) => {
      const { project: read, files } = await folders.open(folder);
      const existing = latest.current.projects.find((p) => p.folder?.id === folder.id);
      const now = new Date().toISOString();
      const project: StudioProject = withFolder(
        existing ?? {
          id: makeId(),
          accountId,
          name: read.name,
          description: read.description,
          exampleId: "",
          source: "",
          type: "template",
          createdAt: now,
          updatedAt: now,
          preview: defaultPreview(),
          revisions: [],
          folder,
        },
        read,
      );
      project.updatedAt = now;
      if (!existing) project.revisions = [revisionOf(project, "Opened from " + folder.name)];
      folders.remember(project.id, files);
      await commit((data) => ({
        ...data,
        projects: existing ? data.projects.map((p) => (p.id === project.id ? project : p)) : [project, ...data.projects],
      }));
      setFolderTrouble(({ [project.id]: _gone, ...rest }) => rest);
      return project;
    },
    [accountId, commit, folders],
  );
  const value: StudioContextValue = {
    ...snapshot,
    loading,
    mode,
    folderTrouble,
    openFolder: async (given) => {
      const folder = given ?? (await platform().folders.pick());
      return folder ? addFromFolder(folder) : null;
    },
    saveToFolder: async (id) => {
      const project = latest.current.projects.find((p) => p.id === id);
      if (!project) throw new Error("Project not found.");
      if (project.language === "dart") throw new Error("A Dart project is a Flutter project now: export it from its workspace instead.");
      const folder = await platform().folders.pick();
      if (!folder) return null;
      await folders.create(project, folder);
      const linked = { ...project, folder, updatedAt: new Date().toISOString() };
      await commit((data) => ({ ...data, projects: data.projects.map((p) => (p.id === id ? linked : p)) }));
      return linked;
    },
    reconnectFolder: async (id) => {
      const project = latest.current.projects.find((p) => p.id === id);
      if (!project?.folder) return;
      if (!(await platform().folders.grant(project.folder))) throw new Error(`Duet Studio was not allowed to use ${project.folder.name}.`);
      await addFromFolder(project.folder);
    },
    reloadFromFolder: async (id) => {
      const project = latest.current.projects.find((p) => p.id === id);
      if (!project?.folder) throw new Error("This project is not in a folder.");
      return addFromFolder(project.folder);
    },
    unlinkFolder: async (id) => {
      folders.forget(id);
      setFolderTrouble(({ [id]: _gone, ...rest }) => rest);
      await commit((data) => ({
        ...data,
        projects: data.projects.map((p) => (p.id === id ? { ...p, folder: undefined } : p)),
      }));
    },
    createProject,
    saveProject,
    renameProject: async (id, name) => {
      const project = latest.current.projects.find((p) => p.id === id);
      if (project) await saveProject({ ...project, name }, "Renamed project");
    },
    importProject: async (text) => {
      const projects = latest.current.projects;
      const project = readProjectFile(
        text,
        accountId,
        projects.map((p) => p.name),
        undefined,
        undefined,
        projects.map((p) => p.id),
      );
      const current = projects.find((p) => p.id === project.id);
      if (current) {
        // The file of a project already here: it's updated (one project, by
        // its id), what it was kept in its history.
        const updated = {
          ...project,
          createdAt: current.createdAt,
          revisions: [...current.revisions, revisionOf(current, "Before importing its file")].slice(-50),
        };
        await commit((data) => ({ ...data, projects: data.projects.map((p) => (p.id === updated.id ? updated : p)) }));
        return updated;
      }
      await commit((data) => ({ ...data, projects: [project, ...data.projects] }));
      return project;
    },
    duplicateProject: async (id) => {
      const current = latest.current.projects.find((p) => p.id === id);
      if (!current) throw new Error("Project not found.");
      const now = new Date().toISOString();
      const project = {
        ...structuredClone(current),
        id: makeId(),
        name: (current.name + " copy").slice(0, 60),
        createdAt: now,
        updatedAt: now,
        revisions: [] as StudioRevision[],
      };
      project.revisions = [revisionOf(project, "Duplicated project")];
      await commit((data) => ({
        ...data,
        projects: [project, ...data.projects],
      }));
      return project;
    },
    deleteProject: (id) =>
      commit((data) => ({
        ...data,
        projects: data.projects.filter((project) => project.id !== id),
      })),
    restoreRevision: async (projectId, revisionId) => {
      const project = latest.current.projects.find((p) => p.id === projectId);
      const revision = project?.revisions.find((r) => r.id === revisionId);
      if (!project || !revision) throw new Error("Revision not found.");
      if (project.language === "dart") throw new Error("This project is Dart now: it can't be turned back into Duet.");
      return saveProject(
        {
          ...project,
          ...appFiles(revision),
          source: revision.source,
          name: revision.name,
          description: revision.description,
          exampleId: revision.exampleId,
          preview: { ...revision.preview },
        },
        "Restored: " + revision.label,
      );
    },
  };
  return (
    <StudioContext.Provider value={value}>{children}</StudioContext.Provider>
  );
}
