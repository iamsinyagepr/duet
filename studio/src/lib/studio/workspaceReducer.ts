import { dartProjectProblem } from "./dartComponents";
import { withImports } from "./migrateImports";
import { validStudioConfig, type StudioConfig } from "./projectConfig";
import { upsertProjectPage } from "./pages";
import { syncPage } from "./pageSource";
import { toBlockSource } from "./blockSource";

/** Components as they arrive (made, added, imported): in the block form (DUET.md). */
const inBlocks = (sources: Record<string, string>) =>
  Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, toBlockSource(source)]));
import { documentSource, SHELL_ID, COMPONENT_PREFIX } from "./appFiles";
import type { PreviewSettings, StudioProject, StudioPage } from "./types";
export interface WorkspaceState {
  draft: StudioProject;
  dirty: boolean;
  activePageId?: string;
  file: "source" | "metadata";
  explorer: "files" | "components" | "outline";
  mobilePanel: "editor" | "preview";
  navigatorOpen: boolean;
  drawer: "problems" | "data" | "checks" | "revisions" | "run" | null;
}
export type WorkspaceAction =
  | { type: "import-components"; name: string; sources: Record<string, string> }
  /** Add components without leaving the page being edited (the Visual picker). */
  | { type: "add-components"; sources: Record<string, string> }
  | { type: "config"; config: StudioConfig }
  /** Converts the project to Dart (dartMode.ts), for good: files is its Flutter project. */
  | { type: "convert-to-dart"; files: Record<string, string> }
  /** One file of a Dart project: its new text, or null to remove it. */
  | { type: "dart-file"; path: string; source: string | null }
  | { type: "source"; source: string; pageId?: string }
  | { type: "page"; pageId: string }
  | { type: "upsert-page"; page: StudioPage; editing: boolean; start: boolean }
  | { type: "component"; name: string; source: string }
  | { type: "unique-component"; draft: StudioProject; name: string }
  | { type: "metadata"; name: string; description: string }
  | { type: "preview"; patch: Partial<PreviewSettings> }
  | { type: "saved"; project: StudioProject; savedDraft: StudioProject }
  | { type: "replace"; project: StudioProject }
  /** The project as changed outside the editor (a Claude session: claudeWorkspace.ts), as an unsaved edit. */
  | { type: "external"; project: StudioProject }
  | { type: "file"; file: WorkspaceState["file"] }
  | { type: "explorer"; explorer: WorkspaceState["explorer"] }
  | { type: "panel"; panel: WorkspaceState["mobilePanel"] }
  | { type: "navigator"; open: boolean }
  | { type: "drawer"; drawer: WorkspaceState["drawer"] };
export function initialWorkspace(project: StudioProject): WorkspaceState {
  return {
    draft: project,
    activePageId: initialPreviewPage(project),
    dirty: false,
    file: "source",
    explorer: "files",
    mobilePanel: "editor",
    navigatorOpen: false,
    drawer: null,
  };
}
/** Start the storefront flow at location selection without rewriting authored entry routes. */
export function initialPreviewPage(project: StudioProject): string | undefined {
  return (
    project.pages?.find(
      (page) => page.id === "location" || page.path === "/select-location",
    )?.id ?? project.entryPageId
  );
}
export function workspaceReducer(
  state: WorkspaceState,
  action: WorkspaceAction,
): WorkspaceState {
  switch (action.type) {
    case "convert-to-dart": {
      // One way only: a Dart project stays one.
      if (state.draft.language === "dart" || dartProjectProblem(action.files)) return state;
      return { ...state, dirty: true, draft: { ...state.draft, language: "dart", dartProject: { ...action.files } } };
    }
    case "dart-file": {
      if (state.draft.language !== "dart") return state;
      const files = { ...state.draft.dartProject };
      if (action.source === null) delete files[action.path];
      else files[action.path] = action.source;
      if (dartProjectProblem(files)) return state;
      return { ...state, dirty: true, draft: { ...state.draft, dartProject: files } };
    }
    case "config":
      return validStudioConfig(action.config)
        ? {
            ...state,
            dirty: true,
            draft: { ...state.draft, config: structuredClone(action.config) },
          }
        : state;
    case "page":
      if (!state.draft.pages && action.pageId === "")
        return {
          ...state,
          activePageId: undefined,
          file: "source",
          navigatorOpen: false,
        };
      if (
        !(
          action.pageId.startsWith(COMPONENT_PREFIX) &&
          Object.hasOwn(
            state.draft.componentSources ?? {},
            action.pageId.slice(COMPONENT_PREFIX.length),
          )
        ) &&
        action.pageId !== SHELL_ID &&
        !state.draft.pages?.some((page) => page.id === action.pageId)
      )
        return state;
      return {
        ...state,
        activePageId: action.pageId,
        file: "source",
        navigatorOpen: false,
      };
    case "source": {
      const pageId = action.pageId ?? state.activePageId;
      const draft = { ...state.draft };
      if (pageId?.startsWith(COMPONENT_PREFIX))
        draft.componentSources = {
          ...draft.componentSources,
          [pageId.slice(COMPONENT_PREFIX.length)]: action.source,
        };
      else if (draft.pages && pageId === SHELL_ID) {
        draft.shellSource = action.source;
        if (draft.componentSources?.SharedHeader)
          draft.componentSources = {
            ...draft.componentSources,
            SharedHeader: action.source,
          };
      } else if (draft.pages) {
        if (!draft.pages.some((page) => page.id === pageId)) return state;
        // Its path, data and SEO are what its source says (pageSource.ts).
        draft.pages = draft.pages.map((page) =>
          page.id === pageId ? syncPage({ ...page, source: action.source }) : page,
        );
        draft.source = documentSource(draft, draft.entryPageId);
      } else draft.source = action.source;
      if (draft.pages && pageId === COMPONENT_PREFIX + "SharedHeader")
        draft.shellSource = action.source;
      return { ...state, dirty: true, draft };
    }
    case "upsert-page": {
      try {
        return {
          ...state,
          draft: withImports(
            upsertProjectPage(
              state.draft,
              action.page,
              action.editing,
              action.start,
            ),
          ),
          dirty: true,
          activePageId: action.page.id,
          explorer: "files",
          file: "source",
          navigatorOpen: false,
        };
      } catch {
        return state;
      }
    }
    case "unique-component":
      return {
        ...state,
        draft: action.draft,
        dirty: true,
        activePageId: COMPONENT_PREFIX + action.name,
        explorer: "components",
        file: "source",
        navigatorOpen: false,
      };
    case "add-components":
      return {
        ...state,
        dirty: true,
        draft: {
          ...state.draft,
          componentSources: { ...state.draft.componentSources, ...inBlocks(action.sources) },
        },
      };
    case "import-components":
      return {
        ...state,
        dirty: true,
        activePageId: COMPONENT_PREFIX + action.name,
        explorer: "components",
        file: "source",
        navigatorOpen: false,
        draft: {
          ...state.draft,
          componentSources: {
            ...state.draft.componentSources,
            ...inBlocks(action.sources),
          },
        },
      };
    case "component":
      return {
        ...state,
        dirty: true,
        activePageId: COMPONENT_PREFIX + action.name,
        explorer: "components",
        file: "source",
        navigatorOpen: false,
        draft: {
          ...state.draft,
          componentSources: {
            ...state.draft.componentSources,
            [action.name]: toBlockSource(action.source),
          },
        },
      };
    case "metadata":
      return {
        ...state,
        dirty: true,
        draft: {
          ...state.draft,
          name: action.name,
          description: action.description,
        },
      };
    case "preview":
      return {
        ...state,
        dirty: true,
        draft: {
          ...state.draft,
          preview: { ...state.draft.preview, ...action.patch },
        },
      };
    case "saved": {
      // A completed autosave must not replace edits made while it was saving.
      const unchanged = state.draft === action.savedDraft;
      return {
        ...state,
        dirty: !unchanged,
        draft: {
          ...(unchanged ? action.project : state.draft),
          revisions: action.project.revisions,
          updatedAt: action.project.updatedAt,
        },
      };
    }
    case "external":
      return {
        ...state,
        draft: withImports(action.project),
        dirty: true,
        // Stay on the page being looked at, unless Claude removed it.
        activePageId:
          !action.project.pages ||
          state.activePageId?.startsWith(COMPONENT_PREFIX) ||
          state.activePageId === SHELL_ID ||
          action.project.pages.some((page) => page.id === state.activePageId)
            ? state.activePageId
            : action.project.entryPageId,
      };
    case "replace":
      return {
        ...state,
        draft: action.project,
        dirty: false,
        activePageId:
          action.project.pages?.some(
            (page) => page.id === state.activePageId,
          ) ||
          (state.activePageId === SHELL_ID && !!action.project.pages) ||
          (state.activePageId?.startsWith(COMPONENT_PREFIX) &&
            !!action.project.componentSources?.[
              state.activePageId.slice(COMPONENT_PREFIX.length)
            ])
            ? state.activePageId
            : action.project.entryPageId,
      };
    case "file":
      return { ...state, file: action.file, navigatorOpen: false };
    case "explorer":
      return { ...state, explorer: action.explorer };
    case "panel":
      return { ...state, mobilePanel: action.panel };
    case "navigator":
      return { ...state, navigatorOpen: action.open };
    case "drawer":
      return { ...state, drawer: action.drawer };
  }
}
