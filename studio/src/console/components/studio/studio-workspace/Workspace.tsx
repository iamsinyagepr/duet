import { PreviewMessagesContext } from "../../../constants/studio/preview-messages/index";
import { OPEN_DOCS, type DocsPlace } from "../../../../lib/studio/docsMarkdown";
import { MdKeyboardDoubleArrowRight, MdAccountTree } from "react-icons/md";
import { ClaudeFloat } from "../claude-float/ClaudeFloat";
import { previewAddress } from "../../../../lib/studio/previewRoute";
import { TourPlayer } from "../../how-to/TourPlayer";
import type { StudioTour } from "../../how-to/studioTours";
import { StudioSearch } from "../studio-search/StudioSearch";
import "../../how-to/how-to.css";
import { setHoverPages } from "../../../../lib/studio/editorHover";
import { importScope } from "../../../../lib/studio/pageData";
import { usePageMenu } from "../../../functions/page-menu/index";
import { useNavigate } from "@tanstack/react-router";
import { useMemberships } from "../../../../connect";
import { studioReleaseBusiness } from "../../../functions/shell/index";
import CodeContextMenu, { type CodeMenuRequest } from "../../../../components/studio/CodeContextMenu";
import ChecksDropdown from "../../../../components/studio/ChecksDropdown";
import type { CodeCommand } from "../../../../components/studio/CdslEditor";
import { createPortal } from "react-dom";
import { useReducer, useState, useEffect, useRef, useMemo, useDeferredValue, useCallback, useLayoutEffect, type CSSProperties } from "react";
import { MdChevronLeft, MdVisibility, MdCode, MdSettings, MdMenuBook, MdSave, MdInfoOutline, MdFormatAlignLeft, MdRemove, MdAdd, MdCenterFocusStrong, MdUnfoldLess, MdUnfoldMore, MdLightMode, MdDarkMode, MdOpenInNew, MdExpandMore, MdExpandLess, MdDragIndicator, MdChevronRight, MdAltRoute, MdDataObject, MdTravelExplore, MdViewSidebar } from "react-icons/md";
import { SiClaude } from "react-icons/si";
import { DartView } from "../dart-view/DartView";

/** The file tree's Convert to Dart entry (the Project group). */
const CONVERT_ID = "\u0000convert-to-dart";
import { dartProjectFrom } from "../../../../lib/studio/dartMode";
import { documentSource, COMPONENT_PREFIX, SHELL_ID, validAppFiles } from "../../../../lib/studio/appFiles";
import { builtProject, conflictAt } from "../../../../lib/studio/packages";
import { editableWidgets, componentSource } from "../../../../lib/studio/componentSources";
import { componentStarters, libraryComponentTemplates, type ComponentTemplate, suggestedTemplateName, instantiateComponentTemplate } from "../../../../lib/studio/componentTemplates";
import { getExample } from "../../../../lib/studio/exampleSources";
import { analyzeComponents, analyzeLib } from "../../../../lib/studio/languageService";
import { newPageSource, upsertProjectPage } from "../../../../lib/studio/pages";
import { sourcePreviewAdapter } from "../../../../lib/studio/previewAdapter";
import { componentReferences, placeComponent } from "../../../../lib/studio/projectComponents";
import { setActiveProjectConfig, defaultStudioConfig } from "../../../../lib/studio/projectConfig";
import { applyProjectTypes } from "../../../../lib/studio/projectTypes";
import { setPreviewDataFiles } from "../../../../lib/studio/previewImports";
import { enterTransition, type PageTransition } from "../../../../lib/studio/pageTransitions";
import type { SourceEditRequest } from "../../../../lib/studio/sourceMoves";
import { sourceTree, sourceTreeAt, treePath, type SourceSelection, type SourceTreeNode } from "../../../../lib/studio/sourceTree";
import { focusLabel, type StudioFocus } from "../../../../lib/studio/claudeWorkspace";
import { type StudioProject, sourceBytes, storageLabel } from "../../../../lib/studio/types";
import { makeUniqueComponent, uniqueComponentAt } from "../../../../lib/studio/uniqueComponent";
import { editingVariantAt } from "../../../../lib/studio/variants";
import { workspaceReducer, initialWorkspace, initialPreviewPage } from "../../../../lib/studio/workspaceReducer";
import { GaugeIcon } from "../../../../components/icons";
import CdslEditor, { type SourceRange } from "../../../../components/studio/CdslEditor";
import { pageFieldRange, withPageField, type PageField } from "../../../../lib/studio/pageSource";
import VisualEditor from "../../../../components/studio/VisualEditor";
import { PlaceComponentDialog } from "../../../../components/studio/ComponentDialogs";
import ComponentTemplateDrawer from "../../../../components/studio/ComponentTemplateDrawer";
import ConfigDialog from "../../../../components/studio/ConfigDialog";
import { LivePreviewDataProvider, LivePreviewButton } from "../../../../components/studio/LivePreviewData";
import { StudioLiveConnection } from "../live-preview-data/StudioLiveConnection";
import type { MobileWorkspaceAction } from "../../../../components/studio/MobileWorkspaceMenu";
import PageDialog from "../../../../components/studio/PageDialog";
import { PreviewPane } from "../../../../components/studio/PreviewPane";
import DetachedPreviewBridge from "../../../../components/studio/DetachedPreviewBridge";
import StudioDocumentList from "../../../../components/studio/StudioDocumentList";
import { previewKey, previewPath } from "../../../../lib/studio/previewChannel";
import PreviewToolbar from "../../../../components/studio/PreviewToolbar";
import ProblemsPanel from "../../../../components/studio/ProblemsPanel";
import { EditorRunControls, FlutterRunOutput } from "../../../../components/studio/FlutterRunPanel";
import { DetachedPanelBridge } from "../../../../components/studio/DetachedPanel";
import { type DetachedPanelState, panelKey, panelPath } from "../../../../lib/studio/panelChannel";
import { useFlutterRun, useFlutterTarget, liveReload } from "../../../../lib/studio/flutterRuns";
import { browserBuild } from "../../../functions/studio/use-flutter-build/index";
import { sourceFilename } from "../../../functions/studio/source-filename/index";
import DocumentSwitcher, { type SwitcherDocument } from "../../../../components/studio/DocumentSwitcher";
import ReleaseReviewDialog from "../../../../components/studio/ReleaseReviewDialog";
import { StudioRelease } from "../release-review-dialog/StudioRelease";
import { LocalBuildCard } from "../release-review-dialog/LocalBuildCard";
import { useLocalBuild } from "../../../functions/studio/local-build/index";
import { StorefrontPreviewProvider } from "../../../../components/studio/StorefrontPreview";
import { useStudioMedia, useStudioTheme } from "../../../functions/studio/studio-hooks/index";
import { StudioDocsPopup } from "../../../../components/studio/StudioDocs";
import { useStudio } from "../../../../functions/studio/studio-context/index";
import ShortcutsDrawer from "../../../../components/studio/ShortcutsDrawer";
import { TitleBarHelp } from "../../desktop-title-bar/TitleBarHelp";
import { locateCall, insertWidget, deleteNode } from "../../../../lib/studio/sourceEdits";
import { wiringFor, declareStates } from "../../../../lib/studio/autoWire";
import { emitStudioCommand, useStudioCommand } from "../../../functions/studio/studio-commands/index";
import { useTitleBarSlot } from "../../../functions/desktop-title-bar/index";
import { shortcutCommand } from "../../../../lib/studio/shortcuts";
import { useClaudeMode } from "../../../functions/studio/claude-session/index";
import { ClaudePanel } from "../claude-panel/ClaudePanel";
import { InspectProperties } from "../inspect-properties/InspectProperties";
import { NoticeSettings } from "../inspect-properties/NoticeSettings";
import { RunMenu } from "../flutter-run-panel/RunMenu";
import { LiveDataToggle } from "../live-preview-data/BusinessLiveData";
import { parseSource } from "../../../../lib/studio/parser";
import WorkspaceNavigation from "../../../../components/studio/WorkspaceNavigation";
import { storage, platform } from "../../../../platform";
import { METADATA_ID, PREVIEW_FOLDED_KEY, PREVIEW_FLOAT_KEY, CODE_ZOOM_KEY, CODE_ZOOMS, WORKSPACE_VIEWS } from "../../../constants/studio/studio-workspace/index";
import type { FloatRect } from "../../../../components/studio/StudioWorkspace";

/** Whether the Code view's file tree is folded away (a per-device convenience). */
const TREE_COLLAPSED_KEY = "upskale.studio.tree-collapsed";
/** The stage's sidebar tab (a per-device convenience). */
const SIDE_TAB_KEY = "upskale.studio.side-tab";

export function Workspace({ project }: { project: StudioProject }) {
  const studio = useStudio();
  // The connected business's, if one is (Settings): releases go to it.
  const memberships = useMemberships();
  // An account without a developer workspace releases to its business's
  // storefront builds. Every account gets the whole editor.
  const releaseBusiness = studioReleaseBusiness(memberships);
  const localBuild = useLocalBuild();
  const navigate = useNavigate();
  const phone = useStudioMedia("(max-width: 639px)");
  const [state, dispatch] = useReducer(
    workspaceReducer,
    project,
    (draft: StudioProject) => ({
      ...initialWorkspace(draft),
      mobilePanel: phone ? ("preview" as const) : ("editor" as const),
    }),
  );
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  // Config, Docs and release replace the editor body as views of
  // their own — never a modal over it.
  const [panel, setPanel] = useState<
    "config" | "docs" | "dart" | "release" | null
  >(null);
  const view = panel ?? "editor";
  const closePanel = () => setPanel(null);
  // Project details live inside Config now. Anything that still asks for the
  // metadata file (the navigator's "Project metadata" row, the phone header)
  // opens Config, and the editor stays on the source underneath it.
  useEffect(() => {
    if (state.file !== "metadata") return;
    dispatch({ type: "file", file: "source" });
    setPanel("config");
  }, [state.file]);
  const [docsSearch, setDocsSearch] = useState("");
  // A guide Docs opens at (a hint's "Why?"), with the search above.
  const [docsGuide, setDocsGuide] = useState("");
  // Docs asked for from inside the editors (a hover card's Docs, a hint's Why?).
  useEffect(() => {
    const open = (event: Event) => {
      const place = (event as CustomEvent<DocsPlace>).detail ?? {};
      setDocsSearch(place.search ?? "");
      setDocsGuide(place.guide ?? "");
      setPanel("docs");
    };
    window.addEventListener(OPEN_DOCS, open);
    return () => window.removeEventListener(OPEN_DOCS, open);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A guide from Ctrl+K, played over the editor.
  const [playingTour, setPlayingTour] = useState<StudioTour | null>(null);
  const [pageDialog, setPageDialog] = useState<{ id?: string }>();
  const [previewParams, setPreviewParams] = useState<Record<string, string>>(
    {},
  );
  const [createComponent, setCreateComponent] = useState(false);
  const [placingComponent, setPlacingComponent] = useState<string>();
  const [editingComponentVariants, setEditingComponentVariants] = useState<
    Record<string, string>
  >({});
  const [selectElements, setSelectElements] = useState(false);
  const [formatRequest, setFormatRequest] = useState(0);
  const [sourceEdit, setSourceEdit] = useState<SourceEditRequest>();
  const sourceEditNonce = useRef(0);
  // The editor is the Duet source: Studio's Canvas and Tree views are gone,
  // so it stays in code ("visual" is never set again).
  const [editorMode, setEditorModeState] = useState<"visual" | "code">("code");
  // The desktop title bar: the editor's views under View (their shortcuts
  // run the same commands), another project under File.
  const canvasMode = "canvas" as "canvas" | "tree";
  usePageMenu({
    View: [
      { label: "Code", keys: "Ctrl+3", checked: editorMode === "code", onSelect: () => emitStudioCommand("code") },
    ],
    // Any number of projects, for everyone: start another, or switch.
    File: [
      { label: "New project", onSelect: () => void navigate({ to: "/new" }) },
      {
        label: "Open project",
        items: studio.projects.map((item) => ({
          label: item.name,
          checked: item.id === project.id,
          onSelect: () => void navigate({ to: "/projects/$projectId", params: { projectId: item.id } }),
        })),
      },
    ],
  });
  const [historyRequest, setHistoryRequest] = useState<{ kind: "undo" | "redo"; nonce: number }>();
  // What the code editor's history can undo and redo (the Visual editor shares it).
  const [historyDepth, setHistoryDepth] = useState({ undo: 0, redo: 0 });
  const [visualMenu, setVisualMenu] = useState<{ from: number; to: number; x: number; y: number; nonce: number }>();
  const mobileActionTrigger = useRef<HTMLButtonElement>(null);
  const [mobileLiveData, setMobileLiveData] = useState(false);
  useEffect(() => {
    if (phone) dispatch({ type: "panel", panel: "preview" });
    else {
      setMobileLiveData(false);
    }
  }, [phone]);
  const [editorCollapsed, setEditorCollapsed] = useState(false);
  const collapseEditorButton = useRef<HTMLButtonElement>(null);
  const expandEditorButton = useRef<HTMLButtonElement>(null);
  const wideWorkspace = useStudioMedia("(min-width: 1200px)");
  // The stage: the content area is the preview, its controls in its header;
  // the files, the Duet editor and Claude are the sidebar's tabs.
  const stage = !phone && wideWorkspace;
  // The sidebar's tab: the files, the Duet editor (it's wider), or Claude.
  const [sideTab, setSideTabState] = useState<"files" | "editor" | "claude">(() => {
    try {
      const saved = storage.get(SIDE_TAB_KEY);
      return saved === "editor" || saved === "claude" ? saved : "files";
    } catch {
      return "files";
    }
  });
  const setSideTab = (tab: "files" | "editor" | "claude") => {
    setSideTabState(tab);
    try {
      storage.set(SIDE_TAB_KEY, tab);
    } catch {
      // A convenience only.
    }
  };
  const desktopNavigation = useStudioMedia("(min-width: 1024px)");
  function collapseEditor() {
    if (wideWorkspace) setEditorCollapsed(true);
    else dispatch({ type: "panel", panel: "preview" });
    window.requestAnimationFrame(() => expandEditorButton.current?.focus());
  }
  function expandEditor() {
    setEditorCollapsed(false);
    dispatch({ type: "panel", panel: "editor" });
    window.requestAnimationFrame(() => collapseEditorButton.current?.focus());
  }
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [reveal, setReveal] = useState<SourceRange>();
  // The wide window's sidebar (the files, the Duet editor, Claude): each
  // tab's width as dragged by its edge, kept from one visit to the next.
  const [sideWidths, setSideWidths] = useState<Record<string, number>>(() => {
    try {
      const saved = JSON.parse(storage.get("upskale.studio.side-widths") ?? "{}");
      return saved && typeof saved === "object" ? saved : {};
    } catch {
      return {};
    }
  });
  const sideDrag = useRef(false);
  const [previewWidth, setPreviewWidth] = useState(() => {
    try {
      return Math.min(
        48,
        Math.max(
          28,
          Number(storage.get("upskale.studio.preview-width")) || 36,
        ),
      );
    } catch {
      return 36;
    }
  });
  const theme = useStudioTheme();
  const body = useRef<HTMLDivElement>(null),
    dragging = useRef(false),
    savingRef = useRef(false);
  const latest = useRef(state);
  latest.current = state;
  const example = getExample(state.draft.exampleId);
  const source = documentSource(state.draft, state.activePageId);
  const activeComponent = state.activePageId?.startsWith(COMPONENT_PREFIX)
    ? state.activePageId.slice(COMPONENT_PREFIX.length)
    : undefined;
  const cursorOffset =
    source
      .split("\n")
      .slice(0, cursor.line - 1)
      .reduce((offset, line) => offset + line.length + 1, 0) +
    cursor.column -
    1;
  const onMakeUnique = (offset = cursorOffset) => {
    try {
      const result = makeUniqueComponent(
        latest.current.draft,
        latest.current.activePageId,
        offset,
      );
      dispatch({
        type: "unique-component",
        draft: result.project,
        name: result.name,
      });
      setReveal(undefined);
      setCursor({ line: 1, column: 1 });
      setError("");
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : "Component could not be made unique.",
      );
    }
  };
  const filename = activeComponent
    ? activeComponent + ".duet"
    : state.activePageId === SHELL_ID
      ? "SharedHeader.duet"
      : state.draft.pages
        ? state.activePageId + ".duet"
        : sourceFilename(state.draft);
  const switcherDocuments = useMemo((): SwitcherDocument[] => {
    const draft = state.draft;
    const own = Object.keys(draft.componentSources ?? {});
    return [
      ...(draft.pages ?? [{ id: "", name: sourceFilename(draft), path: "" }]).map((page) => ({
        id: page.id,
        label: page.name,
        kind: "page" as const,
        detail: page.path || undefined,
      })),
      ...own.map((name) => ({ id: COMPONENT_PREFIX + name, label: name, kind: "component" as const })),
      ...(!own.includes("SharedHeader") && draft.shellSource
        ? [{ id: SHELL_ID, label: "SharedHeader", kind: "component" as const }]
        : []),
      ...(phone ? [] : editableWidgets.filter((name) => !own.includes(name))).map((name) => ({
        id: name,
        label: name,
        kind: "builtin" as const,
      })),
      { id: METADATA_ID, label: "Project metadata", kind: "metadata" as const },
      ...(phone ? [] : [{ id: CONVERT_ID, label: "Convert to Dart", kind: "metadata" as const, detail: "one way" }]),
    ];
  }, [state.draft, phone]);
  const projectFiles = switcherDocuments;
  /** The page/component switcher: a file name (status bar) or an icon (tree header). */
  const documentSwitcher = (variant: "label" | "icon" | "input") => (
    <DocumentSwitcher
      variant={variant}
      label={state.file === "source" ? filename : "Project metadata"}
      activeId={state.file === "source" ? (state.activePageId ?? "") : METADATA_ID}
      documents={switcherDocuments}
      readOnly={phone}
      canAddPage={(state.draft.pages?.length ?? 1) < 20}
      onOpen={openDocument}
      onEditPage={state.draft.pages ? (id) => setPageDialog({ id }) : undefined}
      onPlace={state.draft.pages ? setPlacingComponent : undefined}
      // A one-file project too: its first page added, its source becomes "main".
      onAddPage={() => setPageDialog({})}
      onCreateComponent={() => setCreateComponent(true)}
    />
  );
  function openDocument(document: SwitcherDocument) {
    if (document.id === CONVERT_ID) {
      setPanel("dart");
      return;
    }
    if (document.kind === "metadata") {
      dispatch({ type: "file", file: "metadata" });
    } else {
      if (document.kind === "builtin") openComponent(document.label);
      else selectPage(document.id);
      dispatch({ type: "file", file: "source" });
    }
    setEditorCollapsed(false);
    dispatch({ type: "panel", panel: "editor" });
  }
  // The project with the Duet packages it uses (packages/): their
  // components and types beside its own, for everything that reads the
  // project as it builds. The draft keeps them apart, so no edit lands in one.
  const packaged = useMemo(
    () =>
      builtProject({
        componentSources: state.draft.componentSources,
        typesSource: state.draft.typesSource,
        libSource: state.draft.libSource,
        packages: state.draft.packages,
      }),
    [state.draft.componentSources, state.draft.typesSource, state.draft.libSource, state.draft.packages],
  );
  const allComponents = packaged.project.componentSources;
  const packageComponent = (name: string) => state.draft.packages?.find((pkg) => Object.hasOwn(pkg.componentSources, name));
  // A name the project and a package both give: said, and its file opened
  // in the code at the name, to be renamed there. Once for each new one.
  const shownConflict = useRef("");
  useEffect(() => {
    const first = packaged.conflicts[0];
    const key = first ? first.documentId + ":" + first.message : "";
    if (key === shownConflict.current) return;
    shownConflict.current = key;
    if (!first) return;
    setError(first.message + (packaged.conflicts.length > 1 ? ` (and ${packaged.conflicts.length - 1} more)` : ""));
    if (!first.documentId.startsWith(COMPONENT_PREFIX) || !Object.hasOwn(state.draft.componentSources ?? {}, first.documentId.slice(COMPONENT_PREFIX.length))) return;
    const source = documentSource(state.draft, first.documentId);
    const at = conflictAt(source, first.find);
    setEditorMode("code");
    selectSourceNode({ documentId: first.documentId, from: at.from, to: at.to, focusTo: at.to });
  }, [packaged.conflicts]); // eslint-disable-line react-hooks/exhaustive-deps
  const componentRegistry = useMemo(() => {
    // The language service reads this project's custom tokens (Config) from
    // here. Set before any analysis below runs, and keyed on config so a new
    // registry identity re-lints the editor when a token is added or removed.
    setActiveProjectConfig(state.draft.config);
    // And its own types (types.duet, then its packages'), read wherever the API's are.
    applyProjectTypes(packaged.project.typesSource);
    setPreviewDataFiles(state.draft.dataFiles);
    return componentReferences(allComponents);
  }, [allComponents, state.draft.config, packaged.project.typesSource, state.draft.dataFiles]);
  // A Navigate's info card shows the search params of the page it opens.
  useEffect(() => setHoverPages(state.draft.pages), [state.draft.pages]);
  useEffect(
    () => () => {
      setActiveProjectConfig(undefined);
      applyProjectTypes(undefined);
    },
    [],
  );
  const [previewPageId, setPreviewPageId] = useState(() =>
    initialPreviewPage(project),
  );
  const previewPage = state.draft.pages?.find(
    (page) =>
      page.id ===
      (state.activePageId === SHELL_ID ||
      state.activePageId?.startsWith(COMPONENT_PREFIX)
        ? previewPageId
        : state.activePageId),
  );
  /** The page the preview shows, for the transition a Navigate plays. */
  const shownPage = useRef<string | undefined>(undefined);
  shownPage.current = previewPage?.id;
  // lib.duet, with its packages' lets: in scope in every page and component,
  // in the preview as in a build.
  const sharedLib = useMemo(() => analyzeLib(packaged.project.libSource), [packaged.project.libSource]);
  const shellAnalysis = useMemo(
    () =>
      state.draft.shellSource && !state.draft.componentSources?.SharedHeader
        ? sourcePreviewAdapter.analyze(state.draft.shellSource, componentRegistry, undefined, {}, sharedLib)
        : undefined,
    [state.draft.shellSource, componentRegistry, sharedLib],
  );
  // A page's imports (its Data settings) are names its Duet may read.
  const previewDataScope = useMemo(() => importScope(previewPage?.data), [previewPage?.data]);
  const editingPage = state.draft.pages?.find((page) => page.id === state.activePageId);
  const editingDataScope = useMemo(() => importScope(editingPage?.data), [editingPage?.data]);
  const pageAnalysis = useMemo(
    () =>
      sourcePreviewAdapter.analyze(
        previewPage?.source ?? state.draft.source,
        componentRegistry,
        undefined,
        previewDataScope,
        sharedLib,
      ),
    [previewPage?.source, state.draft.source, componentRegistry, previewDataScope, sharedLib],
  );
  const pageSources = useMemo(
    () => Object.fromEntries((state.draft.pages ?? []).map((page) => [page.id, page.source])),
    [state.draft.pages],
  );
  const componentAnalysis = useMemo(() => analyzeComponents(allComponents, sharedLib), [allComponents, sharedLib]);
  const deferredSource = useDeferredValue(source);
  const analysis = useMemo(
    () =>
      activeComponent
        ? componentAnalysis[activeComponent]
        : sourcePreviewAdapter.analyze(deferredSource, componentRegistry, undefined, editingDataScope, sharedLib),
    [deferredSource, componentRegistry, activeComponent, componentAnalysis, editingDataScope, sharedLib],
  );
  function previewEditedVariant(
    document: string,
    documentId: string,
    position: number,
  ) {
    const variant = editingVariantAt(document, position);
    if (!variant) return;
    if (documentId.startsWith(COMPONENT_PREFIX)) {
      const name = documentId.slice(COMPONENT_PREFIX.length);
      setEditingComponentVariants((current) =>
        current[name] === variant.id
          ? current
          : { ...current, [name]: variant.id },
      );
      return;
    }
    if (state.draft.preview.variant !== variant.id)
      dispatch({ type: "preview", patch: { variant: variant.id, values: {} } });
  }
  useEffect(() => {
    previewEditedVariant(source, state.activePageId ?? "", cursorOffset);
  }, [source, state.activePageId, cursorOffset]);
  // Running on a device (desktop): Run in the editor's headers, and the
  // editor's changes reaching the running app. Each change is compiled here
  // (the same compiler as the preview's checks, in milliseconds) and, when
  // it builds and differs from what the app has, written and hot reloaded.
  const runControls = (
    <EditorRunControls project={state.draft} onOutput={() => showPanel("run")} />
  );
  const flutterRun = useFlutterRun(project.id);
  const [flutterTarget] = useFlutterTarget(project.id);
  useEffect(() => {
    if (flutterRun.phase !== "ready" || flutterTarget.live === false) return;
    const timer = window.setTimeout(() => {
      try {
        const build = browserBuild(state.draft, flutterRun.instance?.url);
        if (build.success)
          void liveReload(
            project.id,
            build.files.map((file) => ({ path: file.path, source: file.source })),
          ).catch(() => {
            // The run's log says why; the next change tries again.
          });
      } catch {
        // A source the compiler can't take yet: the next change tries again.
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [state.draft, flutterRun.phase, flutterRun.instance?.url, flutterTarget.live, project.id]);
  const componentVariants =
    activeComponent && editingComponentVariants[activeComponent]
      ? { [activeComponent]: editingComponentVariants[activeComponent] }
      : undefined;
  const currentTree = useMemo(
    () =>
      sourceTree(
        source,
        state.activePageId ?? "",
        Object.keys(allComponents ?? {}),
      ),
    [source, state.activePageId, allComponents],
  );
  const selectedNode =
    state.file === "source"
      ? sourceTreeAt(currentTree, cursorOffset)
      : undefined;
  // Ctrl+right-click in the preview (here or detached): the shared component it came from.
  function openComponentFromPreview(origins: SourceSelection[]) {
    const names = Object.keys(allComponents ?? {});
    const open = (name: string) => {
      const pkg = packageComponent(name);
      if (pkg) return setError(`${name} is the package ${pkg.name}'s: change it in its own project, then run duet install here.`);
      openComponent(name);
    };
    for (const origin of origins) {
      if (origin.documentId.startsWith(COMPONENT_PREFIX))
        return open(origin.documentId.slice(COMPONENT_PREFIX.length));
      const call = locateCall(documentSource(state.draft, origin.documentId || undefined), origin)?.node;
      if (call && names.includes(call.name)) return open(call.name);
    }
    setError("That isn't part of a shared component.");
  }
  // An element picked in the preview (here or detached): its node in the source.
  function selectFromPreview(selection: SourceSelection) {
    setInspected(true);
    setInspectedNotice(false);
    const document = documentSource(state.draft, selection.documentId || undefined);
    const nodes = sourceTree(document, selection.documentId, Object.keys(allComponents ?? {}));
    selectSourceNode(sourceTreeAt(nodes, selection.from) ?? selection, true);
  }
  // Picked in the preview with Inspect on: its properties as a form in the
  // Files tab, until closed or Inspect is turned off.
  const [inspected, setInspected] = useState(false);
  // The action message's toast picked while inspecting: its settings instead.
  const [inspectedNotice, setInspectedNotice] = useState(false);
  const inspectPagePaths = useMemo(
    () => state.draft.pages?.map((item) => item.path).filter((path) => !path.includes("$")) ?? [],
    [state.draft.pages],
  );
  useEffect(() => {
    if (!selectElements) {
      setInspected(false);
      setInspectedNotice(false);
    }
  }, [selectElements]);
  const inspectedCall = useMemo(() => {
    if (!inspected || !selectElements || !selectedNode || (selectedNode.kind !== "widget" && selectedNode.kind !== "section")) return undefined;
    try {
      const node = locateCall(source, { from: selectedNode.from, to: selectedNode.to })?.node;
      return node && { node, root: parseSource(source).root ?? undefined };
    } catch {
      return undefined;
    }
  }, [inspected, selectElements, selectedNode?.kind, selectedNode?.from, selectedNode?.to, source]); // eslint-disable-line react-hooks/exhaustive-deps
  const sourceSelection: SourceSelection | undefined = selectedNode && {
    documentId: selectedNode.documentId,
    from: selectedNode.from,
    to: selectedNode.to,
  };
  // The preview in its own window (DetachedPreview), fed from here.
  const [previewDetached, setPreviewDetached] = useState(false);
  // On desktop the preview's window is a browser-like one (DetachedPreview),
  // opened with the button like anywhere else, and as wide as a desktop's.
  const desktopPreview = platform().kind === "desktop";
  const detachedState = useMemo(
    () => ({
      projectName: state.draft.name,
      previewSource: previewPage?.source ?? state.draft.source,
      shellSource:
        state.draft.shellSource && !state.draft.componentSources?.SharedHeader ? state.draft.shellSource : undefined,
      componentSources: allComponents,
      libSource: packaged.project.libSource,
      config: state.draft.config,
      settings: state.draft.preview,
      documentId: previewPage?.id ?? "",
      pageKey: previewPage?.id,
      selectedSource: sourceSelection,
      selectElements,
      componentVariants,
      pages: state.draft.pages,
      currentPage: previewPage,
      routeParams: previewParams,
    }),
    // sourceSelection and componentVariants are rebuilt each render; what's in them is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      state.draft.name,
      previewPage,
      state.draft.source,
      state.draft.shellSource,
      allComponents,
      packaged.project.libSource,
      state.draft.config,
      state.draft.preview,
      state.draft.pages,
      sourceSelection?.documentId,
      sourceSelection?.from,
      sourceSelection?.to,
      selectElements,
      JSON.stringify(componentVariants),
      previewParams,
    ],
  );
  // The output panel (Problems, Checks, Revisions, Run): a column at the
  // editor's right, or its own window (DetachedPanel.tsx), sharing the
  // project and the run either way.
  const [panelDetached, setPanelDetached] = useState(false);
  const panelState = useMemo<DetachedPanelState>(
    () => ({ project: state.draft, source, diagnostics: analysis.diagnostics, tab: state.drawer ?? "problems" }),
    [state.draft, source, analysis.diagnostics, state.drawer],
  );
  const openPanelWindow = () =>
    platform().openWindow(panelKey(project.id), panelPath(project.id), {
      title: state.draft.name + " · Output",
      width: 560,
      height: 760,
    });
  async function detachPanel() {
    try {
      await openPanelWindow();
      if (!state.drawer) dispatch({ type: "drawer", drawer: "problems" });
      setPanelDetached(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The panel's window couldn't open.");
    }
  }
  /** Show a tab: in the editor's column, or (detached) in its window, brought forward. */
  function showPanel(tab: NonNullable<typeof state.drawer>) {
    dispatch({ type: "drawer", drawer: tab });
    if (panelDetached) void openPanelWindow().catch(() => {});
  }
  async function detachPreview() {
    try {
      const device = state.draft.preview.device;
      await platform().openWindow(previewKey(project.id), previewPath(project.id), {
        title: state.draft.name + " · Preview",
        width: desktopPreview || device === "desktop" ? 1280 : device === "mobile" ? 460 : 900,
        height: desktopPreview ? 860 : device === "mobile" ? 900 : 860,
      });
      setPreviewDetached(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The preview window couldn't open.");
    }
  }
  /** The page's preview: in its column, or (Claude open) where the code was. */
  const previewPane = (frameless: boolean) => (
    <PreviewMessagesContext.Provider value={{ messages: state.draft.messages, language: state.draft.defaultLanguage }}>
    <PreviewPane
      documentId={previewPage?.id ?? ""}
      pageData={previewPage?.data}
      selectedSource={sourceSelection}
      selectElements={selectElements}
      onOpenComponentAt={openComponentFromPreview}
      onSelectSource={selectFromPreview}
      onSourceMenu={phone ? undefined : openPreviewMenu}
      gestures={
        phone
          ? undefined
          : {
              // The open document's widgets: Inspect edits the open file.
              sourceOf: (documentId) =>
                documentId === (latest.current.activePageId ?? "")
                  ? documentSource(latest.current.draft, documentId || undefined)
                  : undefined,
              components: componentRegistry,
              currentComponent: () => activeComponent,
              onEdit: (_documentId, edit) => applyVisualEdit(edit),
              onNotice: setError,
            }
      }
      onSelectNotice={() => {
        setInspectedNotice(true);
        showSide("files");
      }}
      analysis={pageAnalysis}
      shellAnalysis={shellAnalysis}
      settings={state.draft.preview}
      pageKey={previewPage?.id}
      transition={pageTransition}
      components={componentAnalysis}
      componentVariants={componentVariants}
      config={state.draft.config}
      frameless={frameless}
      onSettingsChange={(patch) => dispatch({ type: "preview", patch })}
      address={previewAddress(previewPage, previewParams)}
    />
    </PreviewMessagesContext.Provider>
  );
  const editorHighlight = selectedNode && {
    from: selectedNode.from,
    to: selectedNode.focusTo || selectedNode.from + 1,
  };
  const problems = analysis.diagnostics.filter(
    (issue) => issue.severity === "error",
  );
  const onSource = useCallback(
    (source: string) => {
      dispatch({ type: "source", source, pageId: state.activePageId });
      setError("");
    },
    [state.activePageId],
  );
  /**
   * A page's route, data or SEO, in its source (pageSource.ts): the editor
   * goes to the field, adding one to start from when the page has none.
   */
  function jumpToPageField(field: PageField) {
    const page = latest.current.draft.pages?.find((item) => item.id === state.activePageId);
    if (!page) return;
    const source = withPageField(page, field);
    if (source !== page.source) dispatch({ type: "source", source, pageId: page.id });
    const range = pageFieldRange(source, field);
    if (range) setReveal({ ...range, nonce: Date.now() });
    setEditorCollapsed(false);
    dispatch({ type: "panel", panel: "editor" });
  }
  const selectPage = useCallback(
    (pageId: string, params?: Record<string, string>) => {
      dispatch({ type: "page", pageId });
      dispatch({
        type: "explorer",
        explorer:
          pageId.startsWith(COMPONENT_PREFIX) || pageId === SHELL_ID
            ? "components"
            : "files",
      });
      if (pageId !== SHELL_ID && !pageId.startsWith(COMPONENT_PREFIX)) {
        setPreviewPageId(pageId);
        setPreviewParams(params ?? {});
      }
      setReveal(undefined);
      setCursor({ line: 1, column: 1 });
    },
    [],
  );
  // A Navigate from inside the preview plays the page's transition there,
  // as the app would; choosing a page in the editor just shows it.
  const [pageTransition, setPageTransition] = useState<{ kind: PageTransition; id: number }>();
  const navigatePreview = useCallback(
    (pageId: string, params?: Record<string, string>) => {
      const { draft } = latest.current;
      const to = draft.pages?.find((page) => page.id === pageId);
      if (to && pageId !== shownPage.current) {
        const from = draft.pages?.find((page) => page.id === shownPage.current);
        setPageTransition({
          kind: enterTransition(draft.config?.pageTransition, from, to),
          id: Date.now(),
        });
      }
      // Remembered for GoBack: where the preview was before.
      if (shownPage.current && pageId !== shownPage.current)
        previewTrail.current = [...previewTrail.current.slice(-49), { pageId: shownPage.current, params: previewParamsRef.current }];
      selectPage(pageId, params);
    },
    [selectPage],
  );
  // GoBack in the preview: the page it showed before, as the app goes back.
  const previewTrail = useRef<{ pageId: string; params: Record<string, string> }[]>([]);
  const previewParamsRef = useRef<Record<string, string>>({});
  previewParamsRef.current = previewParams;
  const backPreview = useCallback(() => {
    const last = previewTrail.current.at(-1);
    if (!last) return;
    previewTrail.current = previewTrail.current.slice(0, -1);
    selectPage(last.pageId, last.params);
  }, [selectPage]);
  function selectSourceNode(
    node: SourceSelection & { focusTo?: number },
    showTree = false,
  ) {
    const document = documentSource(state.draft, node.documentId || undefined);
    if (node.documentId !== (state.activePageId ?? ""))
      selectPage(node.documentId);
    dispatch({ type: "file", file: "source" });
    if (showTree)
      dispatch({
        type: "explorer",
        explorer:
          node.documentId.startsWith(COMPONENT_PREFIX) ||
          node.documentId === SHELL_ID
            ? "components"
            : "files",
      });
    previewEditedVariant(document, node.documentId, node.from);
    const before = document.slice(0, node.from).split("\n");
    setCursor({
      line: before.length,
      column: before[before.length - 1].length + 1,
    });
    setReveal({
      from: node.from,
      to: node.focusTo ?? Math.min(node.to, node.from + 1),
      nonce: Date.now(),
      focus: false,
    });
    setEditorCollapsed(false);
    dispatch({ type: "panel", panel: "editor" });
  }
  // The preview floats over the editor: dragged by its header, resized from
  // its corner, folded to its header, or opened in its own window.
  // Folded to its header, the floating preview leaves the canvas free.
  const [previewFolded, setPreviewFoldedState] = useState(() => {
    try {
      return storage.get(PREVIEW_FOLDED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const setPreviewFolded = (folded: boolean) => {
    setPreviewFoldedState(folded);
    try {
      storage.set(PREVIEW_FOLDED_KEY, String(folded));
    } catch {
      // Convenience only.
    }
  };
  // On a wide workspace the preview is a device of its own, floating over
  // the editor where it's dragged to: never a column of the layout.
  const floatingPreview = !phone && wideWorkspace;
  // The project's files, always on the left of the code editor.
  const codeExplorer = !phone && wideWorkspace && editorMode === "code";
  // The file tree folds away to a tab on the edge, and stays so.
  const [treeCollapsed, setTreeCollapsed] = useState(() => {
    try {
      return storage.get(TREE_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const collapseTree = (collapsed: boolean) => {
    setTreeCollapsed(collapsed);
    try {
      storage.set(TREE_COLLAPSED_KEY, String(collapsed));
    } catch {
      // A convenience only.
    }
  };
  const showTree = (codeExplorer || stage) && !treeCollapsed;
  // In its own window: the floating preview folds to its header and stays
  // folded; a docked one (and Code's column) lists the project's files instead.
  // Away: in its own window.
  const previewAway = previewDetached;
  const previewFoldedNow = previewFolded || (previewAway && floatingPreview);
  const [floatRect, setFloatRect] = useState<FloatRect | undefined>(() => {
    try {
      const saved = JSON.parse(storage.get(PREVIEW_FLOAT_KEY) ?? "null");
      return saved && ["x", "y", "w", "h"].every((key) => typeof saved[key] === "number") ? saved : undefined;
    } catch {
      return undefined;
    }
  });
  /** The workspace's area a floating preview may use: left of the file tree. */
  const floatBounds = () => {
    const rect = body.current?.getBoundingClientRect();
    if (!rect) return undefined;
    const tree = body.current?.querySelector<HTMLElement>(":scope > .studio-explorer-column")?.offsetWidth ?? 0;
    return { width: rect.width - tree, height: rect.height };
  };
  /** Keep the window inside the workspace, and remember where it is. */
  const placeFloat = (rect: FloatRect, remember = true) => {
    const bounds = floatBounds();
    const maxW = bounds ? bounds.width - 16 : rect.w;
    const maxH = bounds ? bounds.height - 16 : rect.h;
    const w = Math.round(Math.max(300, Math.min(maxW, rect.w)));
    const h = Math.round(Math.max(360, Math.min(maxH, rect.h)));
    const next = {
      w,
      h,
      x: Math.round(Math.max(8, Math.min((bounds?.width ?? w + 16) - w - 8, rect.x))),
      y: Math.round(Math.max(8, Math.min((bounds?.height ?? h + 16) - h - 8, rect.y))),
    };
    setFloatRect(next);
    if (remember)
      try {
        storage.set(PREVIEW_FLOAT_KEY, JSON.stringify(next));
      } catch {
        // Convenience only.
      }
  };
  // First float: on the right, below the file tab, as tall as fits.
  useLayoutEffect(() => {
    if (!floatingPreview || !body.current) return;
    const bounds = floatBounds()!;
    if (!floatRect) placeFloat({ w: 340, h: Math.min(700, bounds.height - 72), x: bounds.width - 356, y: 64 }, false);
    else placeFloat(floatRect, false);
  }, [floatingPreview]);
  const floatDrag = useRef<{ mode: "move" | "resize"; start: { x: number; y: number }; origin: FloatRect }>();
  const floatPointer = {
    onPointerMove(event: React.PointerEvent) {
      const drag = floatDrag.current;
      if (!drag) return;
      const dx = event.clientX - drag.start.x;
      const dy = event.clientY - drag.start.y;
      placeFloat(
        drag.mode === "move"
          ? { ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy }
          : { ...drag.origin, w: drag.origin.w + dx, h: drag.origin.h + dy },
        false,
      );
    },
    onPointerUp(event: React.PointerEvent) {
      if (!floatDrag.current) return;
      floatDrag.current = undefined;
      (event.currentTarget as Element).releasePointerCapture?.(event.pointerId);
      if (floatRect) placeFloat(floatRect);
    },
  };
  const startFloatDrag = (mode: "move" | "resize", event: React.PointerEvent) => {
    if (!floatRect || event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    floatDrag.current = { mode, start: { x: event.clientX, y: event.clientY }, origin: floatRect };
  };

  // Canvas and Tree edit the parsed source, so leaving Code with errors would
  // show (and save over) a document they can't read. Checked against the
  // source as it is now, not the deferred analysis that may lag a keystroke.
  const codeErrorCount = () =>
    (activeComponent
      ? componentAnalysis[activeComponent]
      : sourcePreviewAdapter.analyze(source, componentRegistry, undefined, editingDataScope, sharedLib)
    ).diagnostics.filter((issue) => issue.severity === "error").length;
  function setEditorMode(mode: "visual" | "code") {
    if (mode === "visual" && editorMode === "code" && codeErrorCount() > 0) {
      setError("Fix the errors in the code before switching to Canvas or Tree.");
      return;
    }
    setEditorModeState(mode);
    try {
      storage.set("upskale.studio.editor-mode", mode);
    } catch {
      // Remembering the mode is a convenience only.
    }
    // Code view opens where the Visual selection was.
    if (mode === "code" && selectedNode)
      setReveal({
        from: selectedNode.from,
        to: selectedNode.focusTo || selectedNode.from + 1,
        nonce: Date.now(),
      });
  }
  /** Apply a Visual edit through the Code editor, so it joins its undo history. */
  const [codeMenu, setCodeMenu] = useState<CodeMenuRequest>();
  // The same menu, opened on an element of the preview while inspecting.
  const [previewMenu, setPreviewMenu] = useState<{ request: CodeMenuRequest; documentId: string; only?: "add" }>();
  function openPreviewMenu(selection: SourceSelection, x: number, y: number, only?: "add") {
    // Its document open in the editor, the element selected: edits go there.
    selectFromPreview(selection);
    const document = documentSource(state.draft, selection.documentId || undefined);
    const text = () => document.slice(selection.from, selection.to);
    const insertAfter = (snippet: string) =>
      applyVisualEdit(insertWidget(document, { from: selection.from, to: selection.to }, "after", snippet, { components: componentRegistry, currentComponent: activeComponent }));
    setPreviewMenu({
      documentId: selection.documentId,
      only,
      request: {
        x,
        y,
        offset: selection.from,
        from: selection.from,
        to: selection.to,
        actions: {
          copy: () => void navigator.clipboard?.writeText(text()),
          cut: () => {
            void navigator.clipboard?.writeText(text());
            try {
              applyVisualEdit(deleteNode(document, { from: selection.from, to: selection.to }, { components: componentRegistry, currentComponent: activeComponent }));
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : "That couldn't be cut.");
            }
          },
          paste: () =>
            void navigator.clipboard
              ?.readText()
              .then((snippet) => snippet.trim() && insertAfter(snippet.trim()))
              .catch((problem) => setError(problem instanceof Error ? problem.message : "That couldn't be pasted.")),
          selectAll: () => selectFromPreview(selection),
        },
      },
    });
  }
  // Where the cursor is, the source's size, and collapsing the editor.
  const editorStatus = (
    <>
      <span>
        Ln {cursor.line}, Col {cursor.column}
      </span>
      <span>{(sourceBytes(source) / 1024).toFixed(1)} / 64 KB</span>
      {!phone && (
        <button
          ref={collapseEditorButton}
          type="button"
          className="studio-icon-button"
          aria-label="Collapse editor"
          title="Collapse editor"
          aria-controls="studio-source-editor"
          aria-expanded={true}
          onClick={collapseEditor}
        >
          <MdChevronLeft />
        </button>
      )}
    </>
  );
  // The local checks: a pill like the canvas's page checklist, its problems in a dropdown.
  const checksPill = (align: "left" | "right") => (
    <ChecksDropdown
      problems={problems}
      source={source}
      align={align}
      onReveal={(range) => setReveal({ ...range, nonce: Date.now() })}
      onOpenPanel={() => dispatch({ type: "drawer", drawer: "problems" })}
    />
  );
  // The code navigator: text size (remembered), and commands for the editor.
  const [codeZoom, setCodeZoomState] = useState(() => {
    try {
      const saved = Number(storage.get(CODE_ZOOM_KEY));
      return CODE_ZOOMS.includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  });
  const setCodeZoom = (next: number) => {
    setCodeZoomState(next);
    try {
      storage.set(CODE_ZOOM_KEY, String(next));
    } catch {
      // Convenience only.
    }
  };
  const stepCodeZoom = (direction: 1 | -1) =>
    setCodeZoom(CODE_ZOOMS[Math.max(0, Math.min(CODE_ZOOMS.length - 1, CODE_ZOOMS.indexOf(codeZoom) + direction))]);
  const [codeCommand, setCodeCommand] = useState<CodeCommand>();
  const codeHost = useRef<HTMLDivElement>(null);
  // Ctrl/Cmd + wheel over the code changes its text size, as on the canvas.
  useEffect(() => {
    const element = codeHost.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setCodeZoomState((current) => {
        const next = CODE_ZOOMS[Math.max(0, Math.min(CODE_ZOOMS.length - 1, CODE_ZOOMS.indexOf(current) + (event.deltaY < 0 ? 1 : -1)))];
        try {
          storage.set(CODE_ZOOM_KEY, String(next));
        } catch {
          // Convenience only.
        }
        return next;
      });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [state.file]);
  function applyVisualEdit(edit: { source: string; selection: { from: number; to: number } }) {
    const documentId = latest.current.activePageId ?? "";
    setSourceEdit({
      ...edit,
      documentId,
      before: documentSource(latest.current.draft, documentId || undefined),
      nonce: ++sourceEditNonce.current,
    });
    setError("");
  }
  const pickerTemplates = useMemo(
    () => [
      ...componentStarters.filter((template) => !template.blank),
      ...libraryComponentTemplates(studio.projects, [], state.draft).filter(
        (template) => !template.id.startsWith("component:" + state.draft.id + ":"),
      ),
    ],
    [studio.projects, state.draft],
  );
  /** Import a template's components for the picker; returns the new name. */
  function importTemplate(template: ComponentTemplate): string {
    const draft = latest.current.draft;
    const name = suggestedTemplateName(template.title, draft.componentSources);
    const imported = instantiateComponentTemplate(template, name, template.description, draft.componentSources);
    const allComponents = { ...draft.componentSources, ...imported };
    const problem = Object.keys(imported)
      .flatMap((key) => analyzeComponents(allComponents)[key].diagnostics)
      .find((issue) => issue.severity === "error");
    if (problem) throw new Error(problem.message);
    if (!validAppFiles({ ...draft, componentSources: allComponents }))
      throw new Error("This component would exceed the project's source limits.");
    dispatch({ type: "add-components", sources: imported });
    return name;
  }
  const openComponent = useCallback(
    (name: string) => {
      const draft = latest.current.draft;
      if (Object.hasOwn(draft.componentSources ?? {}, name)) {
        selectPage(COMPONENT_PREFIX + name);
        dispatch({ type: "explorer", explorer: "components" });
      } else if (!phone && editableWidgets.includes(name)) {
        try {
          const component = componentSource(name);
          if (
            !validAppFiles({
              ...draft,
              componentSources: {
                ...draft.componentSources,
                [name]: component,
              },
            })
          )
            throw new Error(
              "This component would exceed the project's source limits.",
            );
          dispatch({ type: "component", name, source: component });
          setReveal(undefined);
        } catch (problem) {
          setError(
            problem instanceof Error
              ? problem.message
              : "Component could not be opened.",
          );
        }
      } else {
        setDocsSearch(name);
        setPanel("docs");
      }
    },
    [phone, selectPage],
  );
  const onLimit = useCallback(
    () => setError("Source is limited to 64 KB. This edit was not inserted."),
    [],
  );
  const saveDraft = useCallback(
    async (label = "Saved draft") => {
      if (savingRef.current) return;
      const draft = latest.current.draft;
      savingRef.current = true;
      setSaving(true);
      setError("");
      try {
        const saved = await studio.saveProject(draft, label);
        dispatch({ type: "saved", project: saved, savedDraft: draft });
        return saved;
      } catch (error) {
        setError(
          error instanceof Error ? error.message : "Draft could not be saved.",
        );
        throw error;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [studio.saveProject],
  );
  // Claude mode (desktop only): a conversation beside the editor, where the
  // person's Claude Code edits this project and its saves arrive as unsaved
  // edits. Closing it saves Claude's work as one revision.
  const latestDraft = useCallback(() => latest.current.draft, []);
  // What the person is looking at: the open file, the cursor (the selection
  // in Canvas and Tree) and the widgets it's in. Claude starts there.
  const focusRef = useRef<StudioFocus>(undefined);
  focusRef.current = {
    documentId: state.activePageId,
    editor: editorMode === "code" ? "code" : canvasMode,
    line: cursor.line,
    widget: selectedNode?.kind === "widget" ? selectedNode.label : undefined,
    within: selectedNode ? widgetsAround(currentTree, selectedNode.id) : undefined,
    variant: state.draft.preview.variant,
    device: state.draft.preview.device,
  };
  const claudeFocus = useCallback(() => focusRef.current, []);
  // The live tools (Claude asks to select or open something): the editor's own
  // selection, as a click in the tree or the preview makes it.
  const selectRef = useRef(selectSourceNode);
  selectRef.current = selectSourceNode;
  const claudeLive = useMemo(
    () => ({ select: (selection: SourceSelection) => selectRef.current(selection, true), open: (documentId: string) => selectPage(documentId) }),
    [selectPage],
  );
  const claudeMode = useClaudeMode(project.id, project.name, latestDraft, dispatch, saveDraft, claudeFocus, claudeLive);
  const [claudeOpen, setClaudeOpen] = useState(false);
  // "Prompt at…" in the code and preview menus: about the place right-clicked,
  // with the same note a message from the panel has. Desktop, with Claude.
  const promptAtFor = (documentId: string, source: string) => {
    const promptAt = claudeMode.available ? claudeMode.promptAt : undefined;
    if (!promptAt) return undefined;
    const focusAt = (at: { offset: number; widget?: string }): StudioFocus => ({
      documentId: documentId || undefined,
      editor: "code",
      line: source.slice(0, at.offset).split("\n").length,
      widget: at.widget,
    });
    return {
      label: (at: { offset: number; widget?: string }) => focusLabel(state.draft, focusAt(at)),
      send: async (text: string, at: { offset: number; widget?: string }) => {
        const who = await promptAt(text, focusAt(at));
        // Claude here answers in the panel: show it.
        if (who === "claude") setClaudeOpen(true);
        return who;
      },
    };
  };
  // Claude open: the preview takes the code's place (and the floating one
  // goes); without its frame it fills the whole area, the file tree too.
  const claudeView = claudeOpen && !phone && !stage;
  const claudeFill = false;
  useEffect(() => {
    if (stage && sideTab === "claude" && !claudeOpen) setClaudeOpen(true);
  }, [stage, sideTab, claudeOpen]);
  // Claude opened from elsewhere (the navigation): its tab of the sidebar.
  useEffect(() => {
    if (stage && claudeOpen) showSide("claude");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claudeOpen]);
  const closeClaude = useCallback(() => {
    setSideTabState((current) => (current === "claude" ? "files" : current));
    setClaudeOpen(false);
    void claudeMode.end();
  }, [claudeMode.end]);
  // In the editor's own header (code and visual), beside Format and Run.
  const claudeButton = !phone && (
    <button
      type="button"
      className="studio-format-button"
      aria-pressed={claudeOpen}
      title={claudeOpen ? "Close Claude" : "Ask Claude to change this project"}
      onClick={() => (claudeOpen ? closeClaude() : setClaudeOpen(true))}
    >
      <SiClaude className="text-claude" aria-hidden="true" /> Claude
    </button>
  );
  /** The preview with its toolbar: the stage's content area, and Claude view's. */
  const previewStage = (
    <div className="studio-claude-preview">
      {/* Its page, its modes (screen size, device frame, browser) and its windows. */}
      <PreviewToolbar
        settings={state.draft.preview}
        inspect={selectElements}
        onInspectChange={setSelectElements}
        onChange={(patch) => dispatch({ type: "preview", patch })}
        leading={documentSwitcher("input")}
      >
        {!phone && (
          <>
            {/* Run on a device (the desktop app's), one dropdown: its output is the Flutter terminal. */}
            <RunMenu project={state.draft} onOutput={() => showPanel("run")} />
            {/* The preview on the business's own stores and menu, or the sandbox's. */}
            <LiveDataToggle business={releaseBusiness} />
            <button
              type="button"
              className="studio-icon-button"
              aria-label="Open the preview window"
              title={previewDetached ? "Bring the preview window forward" : "Open the preview in its own window"}
              onClick={() => void detachPreview()}
            >
              <MdOpenInNew aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-icon-button"
              aria-label="Open the output panel window"
              title={panelDetached ? "Bring the output panel forward" : "Open the output panel (problems, data, logs) in its own window"}
              onClick={() => void (panelDetached ? openPanelWindow().catch(() => {}) : detachPanel())}
            >
              <MdViewSidebar aria-hidden="true" />
            </button>
          </>
        )}
      </PreviewToolbar>
      {previewPane(false)}
    </div>
  );
  /** A tab of the sidebar, shown (the sidebar too, when it was hidden). */
  function showSide(tab: "files" | "editor" | "claude") {
    setSideTab(tab);
    if (tab === "claude") setClaudeOpen(true);
    collapseTree(false);
  }
  // Ctrl+K: the Duet reference and Studio's guides (the files are the tree's,
  // and the switcher's, Ctrl+P). A reference opens its docs; a guide plays.
  const appSearch = (
    <StudioSearch
      onOpenReference={(name) => {
        setDocsSearch(name);
        setPanel("docs");
      }}
      onPlayGuide={setPlayingTour}
    />
  );
  // On desktop the views, Claude and Run sit in the window's title bar, not
  // in each editor's header. The views run the same commands as View's menu.
  const titleBarSlot = useTitleBarSlot();
  const inTitleBar = !!titleBarSlot && !phone;
  const titleBarControls =
    titleBarSlot &&
    inTitleBar &&
    createPortal(
      <>
        {!claudeView && appSearch}
        {!stage && claudeButton}
        {!stage && runControls}
        <TitleBarHelp keys="?" onOpen={() => setShortcutsOpen(true)} />
      </>,
      titleBarSlot,
    );
  // Keyboard shortcuts (lib/studio/shortcuts.ts): read here, done by whichever
  // part of the Studio owns the work, through studioCommands.
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // An open dialog keeps its own keys.
      if (document.querySelector("dialog[open]")) return;
      const element = event.target instanceof Element ? event.target : null;
      const code = !!element?.closest(".cm-editor");
      const typing = !code && !!element?.closest("input, textarea, select, [contenteditable='true']");
      const command = shortcutCommand(event, { typing, code });
      if (!command) return;
      event.preventDefault();
      emitStudioCommand(command);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  useStudioCommand(["undo", "redo", "fold", "inspect", "device", "canvas", "tree", "code", "save", "help"], (command) => {
    switch (command) {
      case "undo":
      case "redo":
        if (phone) return;
        if (command === "redo" ? historyDepth.redo : historyDepth.undo)
          setHistoryRequest({ kind: command, nonce: Date.now() });
        return;
      case "fold":
        return setPreviewFolded(!previewFolded);
      case "inspect":
        return setSelectElements((current) => !current);
      case "device": {
        const order = ["mobile", "tablet", "desktop"] as const;
        const at = order.indexOf(state.draft.preview.device as (typeof order)[number]);
        return dispatch({ type: "preview", patch: { device: order[(at + 1) % order.length] } });
      }
      // Canvas and Tree are gone: their shortcuts open the code.
      case "canvas":
      case "tree":
      case "code":
        if (state.file !== "source") dispatch({ type: "file", file: "source" });
        return setEditorMode("code");
      case "save":
        return void saveDraft().catch(() => {});
      case "help":
        return setShortcutsOpen(true);
    }
  });
  useEffect(() => {
    if (!state.dirty) return;
    const timer = window.setTimeout(() => {
      void saveDraft("Autosaved").catch(() => {});
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [state.dirty, state.draft, saveDraft]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (latest.current.dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (latest.current.dirty)
        void studio
          .saveProject(latest.current.draft, "Saved on leaving")
          .catch(() => {});
    };
  }, [studio.saveProject]);
  useEffect(() => {
    try {
      storage.set(
        "upskale.studio.preview-width",
        String(previewWidth),
      );
    } catch {
      /* Working preference only. */
    }
  }, [previewWidth]);
  const mobileActions: MobileWorkspaceAction[] = [
    {
      label: "Preview",
      icon: <MdVisibility />,
      checked: state.mobilePanel === "preview",
      onSelect: () => {
        closePanel();
        dispatch({ type: "panel", panel: "preview" });
      },
    },
    {
      label: "Source",
      icon: <MdCode />,
      checked: state.mobilePanel === "editor" && state.file === "source",
      onSelect: () => {
        setPanel(null);
        dispatch({ type: "file", file: "source" });
        dispatch({ type: "panel", panel: "editor" });
      },
    },
    {
      label: "Config",
      icon: <MdSettings />,
      onSelect: () => setPanel("config"),
    },
    { label: "Docs", icon: <MdMenuBook />, onSelect: () => setPanel("docs") },
    {
      label: "Claude",
      icon: <SiClaude className="text-claude" />,
      checked: claudeOpen,
      onSelect: () => (claudeOpen ? closeClaude() : setClaudeOpen(true)),
    },
    {
      label: "Save draft",
      icon: <MdSave />,
      disabled: saving || phone,
      onSelect: () => void saveDraft().catch(() => {}),
    },
    {
      label: "Review release",
      icon: <MdInfoOutline />,
      disabled: phone,
      onSelect: () => setPanel("release"),
    },
  ];
  return (
    <>
      <div className="relative flex min-h-0 flex-1">
        <LivePreviewDataProvider>
          {/* Enterprise and Business: the preview starts on the business's own data. */}
          <StudioLiveConnection />
          <StorefrontPreviewProvider
            navigate={navigatePreview}
            back={backPreview}
            currentPage={previewPage}
            pages={state.draft.pages}
            routeParams={previewParams}
            enabled={!!state.draft.pages}
          >
            {previewDetached && (
              <DetachedPreviewBridge
                projectId={project.id}
                state={detachedState}
                onSelect={selectFromPreview}
                onOpenComponent={openComponentFromPreview}
                onNavigate={navigatePreview}
                onSettings={(patch) => dispatch({ type: "preview", patch })}
                onInspect={setSelectElements}
                onClosed={() => setPreviewDetached(false)}
              />
            )}
            <WorkspaceNavigation
              actions={(phone
                ? mobileActions
                : [
                    ...(desktopNavigation
                      ? [
                          {
                            label: "Editor",
                            icon: <GaugeIcon />,
                            checked: true,
                            onSelect: () => {
                              setPanel(null);
                              dispatch({ type: "file", file: "source" });
                              dispatch({ type: "panel", panel: "editor" });
                              dispatch({ type: "navigator", open: true });
                              setEditorCollapsed(false);
                            },
                          },
                        ]
                      : []),
                    ...mobileActions.filter(
                      (action) =>
                        ![
                          ...(desktopNavigation
                            ? ["Preview", "Source", "Navigator"]
                            : []),
                        ].includes(action.label),
                    ),
                  ]
              ).map((action) => {
                // Navigation items that are views of the workspace body; the
                // rest (save, export, preview settings) act without switching.
                const target = WORKSPACE_VIEWS[action.label];
                return {
                  ...action,
                  checked:
                    view === "editor" && !target
                      ? action.checked
                      : target === view,
                  onSelect: action.onSelect,
                };
              })}
              status={
                saving
                  ? "Saving..."
                  : state.dirty
                    ? "Unsaved changes"
                    : storageLabel(studio.mode)
              }
              pending={saving || state.dirty}
              triggerRef={mobileActionTrigger}
            />
            {/* Kept mounted while another view is showing, so the editor's
                cursor, scroll and preview state survive the round trip. */}
            <div
              className={view === "editor" ? "studio-workspace" : "hidden"}
              aria-hidden={view !== "editor" || undefined}
            >
              {phone && (
                <header className="flex min-h-14 shrink-0 items-center border-b border-hairline bg-surface py-2 pr-4 pl-14 sm:hidden">
                  <button
                    type="button"
                    className="min-w-0 text-left"
                    onClick={() => dispatch({ type: "file", file: "metadata" })}
                  >
                    <strong className="block truncate text-sm font-semibold">
                      {state.draft.name}
                    </strong>
                    <span className="text-[10px] text-steel">Local draft</span>
                  </button>
                </header>
              )}
              <div
                ref={body}
                className={`studio-workspace-body ${codeExplorer ? "studio-code-explorer" : "studio-no-explorer"}${floatingPreview ? " studio-preview-floating" : ""} studio-show-${state.mobilePanel}${wideWorkspace && editorCollapsed ? " studio-editor-collapsed" : ""}${claudeView ? " studio-claude-view" : ""}${claudeFill ? " studio-claude-fill" : ""}${(codeExplorer || stage) && treeCollapsed ? " studio-tree-collapsed" : ""}${stage ? " studio-stage studio-side-" + sideTab : ""}`}
                style={
                  {
                    "--studio-preview-width": `${previewWidth}%`,
                    ...(stage && sideWidths[sideTab] ? { "--studio-side-width": sideWidths[sideTab] + "px" } : {}),
                  } as CSSProperties
                }
              >
                {stage && <div className="studio-stage-preview">{previewStage}</div>}
                {stage && !treeCollapsed && (
                  <div
                    className="studio-side-resizer"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize the sidebar"
                    title="Drag to resize · double-click for its usual width"
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.preventDefault();
                      sideDrag.current = true;
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      if (!sideDrag.current || !body.current) return;
                      const rect = body.current.getBoundingClientRect();
                      const width = Math.round(Math.max(260, Math.min(rect.width - 320, rect.right - event.clientX)));
                      setSideWidths((widths) => ({ ...widths, [sideTab]: width }));
                    }}
                    onPointerUp={() => {
                      if (!sideDrag.current) return;
                      sideDrag.current = false;
                      setSideWidths((widths) => {
                        storage.set("upskale.studio.side-widths", JSON.stringify(widths));
                        return widths;
                      });
                    }}
                    onDoubleClick={() =>
                      setSideWidths((widths) => {
                        const next = { ...widths };
                        delete next[sideTab];
                        storage.set("upskale.studio.side-widths", JSON.stringify(next));
                        return next;
                      })
                    }
                  />
                )}
                {stage && !treeCollapsed && (
                  // The sidebar's tabs: the files, the Duet editor (wider), Claude.
                  <div className="studio-side-tabs" role="tablist" aria-label="Sidebar">
                    {(
                      [
                        ["files", "Files", <MdAccountTree key="icon" aria-hidden="true" />],
                        ["editor", "Duet editor", <MdCode key="icon" aria-hidden="true" />],
                        ["claude", "Claude", <SiClaude key="icon" className="text-claude" aria-hidden="true" />],
                      ] as const
                    ).map(([tab, label, icon]) => (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={sideTab === tab}
                        className={"studio-side-tab" + (sideTab === tab ? " is-active" : "")}
                        aria-label={label}
                        title={label}
                        onClick={() => showSide(tab)}
                      >
                        {/* Each tab its icon, one size; the open one is coloured. */}
                        {icon}
                      </button>
                    ))}
                    <span className="studio-side-spacer" />
                    <button
                      type="button"
                      className="studio-icon-button studio-side-collapse"
                      aria-label="Hide the sidebar"
                      title="Hide the sidebar: see the whole preview"
                      onClick={() => collapseTree(true)}
                    >
                      <MdKeyboardDoubleArrowRight aria-hidden="true" />
                    </button>
                  </div>
                )}
                {(codeExplorer || stage) && treeCollapsed && (
                  <button
                    type="button"
                    className="studio-tree-reopen"
                    aria-label={stage ? "Show the sidebar" : "Show the file tree"}
                    title={stage ? "Show the sidebar: files, the Duet editor, Claude" : "Show the file tree"}
                    onClick={() => collapseTree(false)}
                  >
                    <MdChevronLeft aria-hidden="true" />
                    <span>Files</span>
                  </button>
                )}
                {showTree && !(stage && sideTab === "editor") && (
                  <aside className={"studio-explorer-column" + (stage ? " is-side-" + sideTab : "")}>
                    {stage && sideTab === "claude" && claudeOpen ? (
                      <ClaudePanel
                        mode={claudeMode}
                        onClose={closeClaude}
                        focus={focusLabel(state.draft, focusRef.current)}
                        changes={localBuild ? <LocalBuildCard build={localBuild} /> : undefined}
                        changeCount={localBuild?.lines.length ?? 0}
                      />
                    ) : stage && sideTab === "files" && inspectedNotice && selectElements ? (
                      <NoticeSettings
                        config={state.draft.config}
                        readOnly={phone}
                        onChange={(notice) => {
                          const config = { ...(state.draft.config ?? defaultStudioConfig()), notice };
                          if (!notice) delete config.notice;
                          dispatch({ type: "config", config });
                        }}
                        onClose={() => setInspectedNotice(false)}
                      />
                    ) : stage && sideTab === "files" && inspectedCall ? (
                      <InspectProperties
                        node={inspectedCall.node}
                        root={inspectedCall.root}
                        source={source}
                        documentLabel={
                          activeComponent ??
                          state.draft.pages?.find((item) => item.id === state.activePageId)?.name ??
                          "Page"
                        }
                        components={componentRegistry}
                        currentComponent={activeComponent}
                        config={state.draft.config}
                        diagnostics={analysis.diagnostics}
                        pagePaths={inspectPagePaths}
                        readOnly={phone}
                        onEdit={applyVisualEdit}
                        onError={setError}
                        onShowCode={() => showSide("editor")}
                        onClose={() => setInspected(false)}
                        onSelect={(range) => selectSourceNode({ documentId: state.activePageId ?? "", ...range })}
                        onAddChild={(x, y) =>
                          openPreviewMenu(
                            { documentId: state.activePageId ?? "", from: inspectedCall.node.from, to: inspectedCall.node.to },
                            x,
                            y,
                            "add",
                          )
                        }
                      />
                    ) : (
                    <StudioDocumentList
                      documents={projectFiles}
                      activeId={state.file === "source" ? (state.activePageId ?? "") : METADATA_ID}
                      onOpen={openDocument}
                      onBringBack={previewDetached ? () => setPreviewDetached(false) : undefined}
                      canAddPage={(state.draft.pages?.length ?? 1) < 20}
                      onAddPage={() => setPageDialog({})}
                      onCreateComponent={() => setCreateComponent(true)}
                      onCollapse={stage ? undefined : () => collapseTree(true)}
                      bare={stage}
                    />
                    )}
                  </aside>
                )}
                <div
                  className={
                    "studio-editor-pane" +
                    (claudeView ? " is-claude-preview" : "") +
                    (stage ? " is-side" + (treeCollapsed || sideTab !== "editor" ? " is-side-hidden" : "") : "")
                  }
                  id="studio-source-editor"
                >
                  {/* Claude open: the preview where the code was (the code stays,
                      hidden, as it was); frameless, it fills the whole area. */}
                  {claudeView && previewStage}
                  {state.file === "source" ? (
                    <>
                      {/* <div className="studio-editor-note">
                        <MdInfoOutline />
                        {problems.length
                          ? `${problems.length} source ${problems.length === 1 ? "problem" : "problems"}`
                          : "Duet checks enabled. Ctrl+click a component to edit."}
                      </div> */}
                      {editorMode === "visual" && (
                        <VisualEditor
                          key={"visual:" + (state.activePageId ?? "source")}
                          source={source}
                          documentId={state.activePageId ?? ""}
                          cursor={cursorOffset}
                          components={componentRegistry}
                          currentComponent={activeComponent}
                          config={state.draft.config}
                          diagnostics={analysis.diagnostics}
                          readOnly={phone}
                          templates={pickerTemplates}
                          switcher={documentSwitcher("icon")}
                          run={inTitleBar ? undefined : stage ? appSearch : <>{appSearch}{claudeButton}{runControls}</>}
                          viewInTitleBar={inTitleBar}
                          page={state.draft.pages?.find((item) => item.id === state.activePageId)}
                          componentSources={allComponents}
                          pageSources={pageSources}
                          onPromptAt={promptAtFor(state.activePageId ?? "", source)}
                          onOpenComponentAt={(name, range) =>
                            selectSourceNode({ documentId: COMPONENT_PREFIX + name, from: range.from, to: range.to, focusTo: range.focusTo }, true)
                          }
                          checks={checksPill("left")}
                          status={editorStatus}
                          onEditDocument={(document, next) =>
                            dispatch({
                              type: "source",
                              source: next,
                              pageId: state.draft.componentSources?.[document] !== undefined ? COMPONENT_PREFIX + document : document,
                            })
                          }
                          pagePaths={state.draft.pages?.map((item) => item.path).filter((path) => !path.includes("$"))}
                          onSelect={(range) =>
                            setReveal({
                              from: range.from,
                              to: range.focusTo,
                              nonce: Date.now(),
                              focus: false,
                            })
                          }
                          onEdit={applyVisualEdit}
                          onUndo={() =>
                            setHistoryRequest({ kind: "undo", nonce: Date.now() })
                          }
                          onRedo={() =>
                            setHistoryRequest({ kind: "redo", nonce: Date.now() })
                          }
                          canUndo={historyDepth.undo > 0}
                          canRedo={historyDepth.redo > 0}
                          onViewCode={(range) => {
                            setEditorModeState("code");
                            try {
                              storage.set("upskale.studio.editor-mode", "code");
                            } catch {
                              // Convenience only.
                            }
                            setReveal({
                              from: range.from,
                              to: range.focusTo,
                              nonce: Date.now(),
                            });
                          }}
                          onOpenComponent={openComponent}
                          canMakeUnique={(offset) =>
                            !!uniqueComponentAt(
                              source,
                              offset,
                              state.draft.componentSources,
                              activeComponent,
                            )
                          }
                          onMakeUnique={(offset) => onMakeUnique(offset)}
                          onImportTemplate={importTemplate}
                          onError={setError}
                          menuRequest={visualMenu}
                          onMenuHandled={() => setVisualMenu(undefined)}
                        />
                      )}
                      {/* Kept mounted in Visual mode: Visual edits are applied
                          here, so both modes share one undo history. */}
                      <div
                        ref={codeHost}
                        className={
                          editorMode === "visual"
                            ? "studio-code-hidden"
                            : "studio-code-host"
                        }
                        aria-hidden={editorMode === "visual" || undefined}
                      >
                      {editorMode === "code" && (
                        // A text editor's tab: the open file (the files themselves
                        // are the explorer on the left; without it, the switcher).
                        <div className="studio-code-header" role="toolbar" aria-label="Code editor">
                          {codeExplorer ? (
                            // The open file, as the switcher (Ctrl+P: the pages and
                            // components); the Duet reference and the guides are the app bar's search.
                            <span className="studio-code-tab" title={filename}>
                              {documentSwitcher("label")}
                              {state.dirty && <i className="studio-dirty" aria-label="Unsaved changes" />}
                            </span>
                          ) : (
                            <>
                              {documentSwitcher("label")}
                              {state.dirty && <i className="studio-dirty" aria-label="Unsaved changes" />}
                            </>
                          )}
                          {/* The open page's route, data and SEO: to their fields in its source. */}
                          {codeExplorer && !phone && state.draft.pages?.some((page) => page.id === state.activePageId) && (
                            <span className="studio-code-page-settings-group" role="group" aria-label="Page settings">
                              {(
                                [
                                  ["route", "Route", MdAltRoute, "Go to the page's route: route: Route(path: …)"],
                                  ["data", "Data", MdDataObject, "Go to what the page fetches: usingServer(…) and usingClient(…)"],
                                  ["seo", "SEO", MdTravelExplore, "Go to the page's head: seo: Seo(…)"],
                                ] as const
                              ).map(([section, label, Icon, title]) => (
                                <button
                                  key={section}
                                  type="button"
                                  className="studio-code-page-settings"
                                  title={title}
                                  onClick={() => jumpToPageField(section)}
                                >
                                  <Icon aria-hidden="true" /> {label}
                                </button>
                              ))}
                            </span>
                          )}
                          <span className="studio-visual-spacer" />
                          {!inTitleBar && appSearch}
                          {!inTitleBar && !stage && claudeButton}
                          {!inTitleBar && !stage && runControls}
                        </div>
                      )}
                      <CdslEditor
                        key={state.activePageId ?? "source"}
                        value={source}
                        onChange={onSource}
                        onHistory={setHistoryDepth}
                        onCursor={(position, userSelected) => {
                          setCursor(position);
                          if (userSelected && state.explorer !== "outline") {
                            const target =
                              activeComponent || state.activePageId === SHELL_ID
                                ? "components"
                                : "files";
                            if (state.explorer !== target)
                              dispatch({ type: "explorer", explorer: target });
                          }
                        }}
                        onLimit={onLimit}
                        readOnly={phone}
                        theme={theme}
                        reveal={reveal}
                        highlight={editorHighlight}
                        formatRequest={formatRequest}
                        editRequest={
                          sourceEdit?.documentId === (state.activePageId ?? "")
                            ? sourceEdit
                            : undefined
                        }
                        onEditHandled={(nonce) =>
                          setSourceEdit((pending) =>
                            pending?.nonce === nonce ? undefined : pending,
                          )
                        }
                        historyRequest={historyRequest}
                        onFormatError={setError}
                        components={componentRegistry}
                        componentName={activeComponent}
                        dataScope={activeComponent ? undefined : editingDataScope}
                        onOpenComponent={openComponent}
                        onContextMenu={phone ? undefined : setCodeMenu}
                        zoom={codeZoom}
                        command={codeCommand}
                      />
                      {editorMode === "code" && (
                        // A text editor's status bar: Format, text size, folding, checks; the cursor on the right.
                        <footer className="studio-code-bar">
                        {!phone && (
                          <button
                            type="button"
                            className="studio-format-button"
                            aria-label="Format source"
                            title="Format source (Shift+Alt+F)"
                            onClick={() => setFormatRequest((request) => request + 1)}
                          >
                            <MdFormatAlignLeft aria-hidden="true" /> Format
                          </button>
                        )}
                        <div className="studio-code-navigator" role="group" aria-label="Code navigator">
                          <button type="button" className="studio-icon-button" aria-label="Smaller text" title="Smaller text (Ctrl+wheel)" disabled={codeZoom === CODE_ZOOMS[0]} onClick={() => stepCodeZoom(-1)}>
                            <MdRemove aria-hidden="true" />
                          </button>
                          <button type="button" className="studio-canvas-zoom-value" aria-label="Reset text size" title="Reset to 100%" onClick={() => setCodeZoom(1)}>
                            {Math.round(codeZoom * 100)}%
                          </button>
                          <button type="button" className="studio-icon-button" aria-label="Larger text" title="Larger text (Ctrl+wheel)" disabled={codeZoom === CODE_ZOOMS[CODE_ZOOMS.length - 1]} onClick={() => stepCodeZoom(1)}>
                            <MdAdd aria-hidden="true" />
                          </button>
                          <button type="button" className="studio-icon-button" aria-label="Back to the cursor" title="Back to the cursor" onClick={() => setCodeCommand({ kind: "cursor", nonce: Date.now() })}>
                            <MdCenterFocusStrong aria-hidden="true" />
                          </button>
                          <button type="button" className="studio-icon-button" aria-label="Fold all" title="Fold every block" onClick={() => setCodeCommand({ kind: "foldAll", nonce: Date.now() })}>
                            <MdUnfoldLess aria-hidden="true" />
                          </button>
                          <button type="button" className="studio-icon-button" aria-label="Unfold all" title="Unfold every block" onClick={() => setCodeCommand({ kind: "unfoldAll", nonce: Date.now() })}>
                            <MdUnfoldMore aria-hidden="true" />
                          </button>
                          {/* The local checks, as the canvas shows its page checklist. */}
                          {checksPill("left")}
                        </div>
                        <div className="studio-code-status" role="group" aria-label="Editor status">
                          {editorStatus}
                        </div>
                        </footer>
                      )}

                      </div>
                      {codeMenu && editorMode !== "visual" && (
                        <CodeContextMenu
                          request={codeMenu}
                          source={source}
                          documentId={state.activePageId ?? ""}
                          components={componentRegistry}
                          currentComponent={activeComponent}
                          componentSources={allComponents}
                          pageSources={pageSources}
                          templates={pickerTemplates}
                          onImportTemplate={importTemplate}
                          readOnly={phone}
                          onEdit={applyVisualEdit}
                          onError={setError}
                          config={state.draft.config}
                          onClose={() => setCodeMenu(undefined)}
                          onPromptAt={promptAtFor(state.activePageId ?? "", source)}
                          onOpenDocs={(name) => {
                            setDocsSearch(name);
                            setPanel("docs");
                          }}
                        />
                      )}
                    </>
                  ) : null}
                  {error && (
                    <p
                      className="studio-error studio-editor-error"
                      role="alert"
                    >
                      {error}
                    </p>
                  )}
                  {state.drawer && !panelDetached && (
                    <ProblemsPanel
                      tab={state.drawer}
                      page={previewPage}
                      project={{ ...state.draft, source }}
                      analysis={analysis}
                      onReveal={setReveal}
                      onTab={(drawer) => dispatch({ type: "drawer", drawer })}
                      onClose={() => dispatch({ type: "drawer", drawer: null })}
                      onDetach={phone ? undefined : () => void detachPanel()}
                      run={platform().flutter ? <FlutterRunOutput project={state.draft} /> : undefined}
                    />
                  )}
                  {panelDetached && (
                    <DetachedPanelBridge
                      projectId={project.id}
                      state={panelState}
                      onReveal={setReveal}
                      onTab={(drawer) => dispatch({ type: "drawer", drawer })}
                      onClosed={() => setPanelDetached(false)}
                    />
                  )}
                  {/* Editing source, everything here floats over the editor instead: the
                      file and view in its header, the checks beside its zoom or text
                      controls, and these bottom right. The bar stays for the metadata. */}
                  {state.file !== "source" && (
                    <footer className="studio-editor-status">
                      {documentSwitcher("label")}
                      {state.dirty && <i className="studio-dirty" aria-label="Unsaved changes" />}
                      {checksPill("right")}
                      {editorStatus}
                    </footer>
                  )}
                </div>
                <div
                  className="studio-panel-resizer studio-editor-resizer"
                  role="separator"
                  aria-label="Resize editor and preview"
                  aria-orientation="vertical"
                  aria-valuemin={28}
                  aria-valuemax={48}
                  aria-valuenow={Math.round(previewWidth)}
                  tabIndex={0}
                  onPointerDown={(event) => {
                    dragging.current = true;
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => {
                    if (!dragging.current || !body.current) return;
                    const rect = body.current.getBoundingClientRect();
                    setPreviewWidth(
                      Math.max(
                        28,
                        Math.min(
                          48,
                          ((rect.right - event.clientX) / rect.width) * 100,
                        ),
                      ),
                    );
                  }}
                  onPointerUp={(event) => {
                    dragging.current = false;
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }}
                  onPointerCancel={() => {
                    dragging.current = false;
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "ArrowLeft" ||
                      event.key === "ArrowRight"
                    ) {
                      event.preventDefault();
                      setPreviewWidth((width) =>
                        Math.max(
                          28,
                          Math.min(
                            48,
                            width + (event.key === "ArrowLeft" ? 2 : -2),
                          ),
                        ),
                      );
                    }
                  }}
                />
                <div
                  className={"studio-preview-pane" + (floatingPreview ? " is-floating" + (previewFoldedNow ? " is-folded" : "") : "")}
                  role={floatingPreview ? "dialog" : undefined}
                  aria-label={floatingPreview ? "Preview" : undefined}
                  style={
                    floatingPreview && floatRect
                      ? previewFoldedNow
                        ? // Folded, it waits at the bottom of the canvas, above its row of controls.
                          // (keeping its right edge where the open window's was).
                          { right: Math.max(8, (body.current?.clientWidth ?? 0) - floatRect.x - floatRect.w), bottom: 44 }
                        : { left: floatRect.x, top: floatRect.y, width: floatRect.w, height: floatRect.h }
                      : undefined
                  }
                  {...(floatingPreview ? floatPointer : {})}
                >
                  {!phone && (
                    <div
                      className="studio-preview-float-bar"
                      onPointerDown={(event) => {
                        // The header's empty space moves the window; its controls stay controls.
                        if (!floatingPreview || (event.target as Element).closest("button, select, input, a, [role=switch]")) return;
                        startFloatDrag("move", event);
                      }}
                    >
                    <PreviewToolbar
                      settings={state.draft.preview}
                      inspect={selectElements}
                      onInspectChange={setSelectElements}
                      onChange={(patch) => dispatch({ type: "preview", patch })}
                      compact={
                        floatingPreview
                          ? {
                              menu: [
                                {
                                  label: state.draft.preview.theme === "dark" ? "Light device theme" : "Dark device theme",
                                  icon: state.draft.preview.theme === "dark" ? <MdLightMode /> : <MdDarkMode />,
                                  section: "Device",
                                  onSelect: () =>
                                    dispatch({ type: "preview", patch: { theme: state.draft.preview.theme === "dark" ? "light" : "dark" } }),
                                },
                                {
                                  label: previewDetached ? "Bring the preview back" : "Open the preview in its own window",
                                  icon: <MdOpenInNew />,
                                  onSelect: () => (previewDetached ? setPreviewDetached(false) : void detachPreview()),
                                },
                              ],
                            }
                          : undefined
                      }
                      trailing={
                        floatingPreview && (
                          <button
                            type="button"
                            className="studio-icon-button studio-fold-button"
                            aria-label={previewFoldedNow ? "Expand preview" : "Collapse preview"}
                            aria-expanded={!previewFoldedNow}
                            disabled={previewAway}
                            title={
                              previewAway
                                ? "The preview is in its own window"
                                : previewFoldedNow
                                  ? "Show the device"
                                  : "Fold the preview to its header"
                            }
                            onClick={() => setPreviewFolded(!previewFolded)}
                          >
                            {previewFoldedNow ? <MdExpandMore /> : <MdExpandLess />}
                          </button>
                        )
                      }
                      leading={
                        floatingPreview ? (
                          <button
                            type="button"
                            className="studio-icon-button studio-preview-grip"
                            aria-label="Move preview"
                            title="Drag to move the preview. Arrow keys nudge."
                            onPointerDown={(event) => startFloatDrag("move", event)}
                            onKeyDown={(event) => {
                              const step = event.shiftKey ? 64 : 16;
                              const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
                              if (!delta || !floatRect) return;
                              event.preventDefault();
                              placeFloat({ ...floatRect, x: floatRect.x + delta[0], y: floatRect.y + delta[1] });
                            }}
                          >
                            <MdDragIndicator />
                          </button>
                        ) : (wideWorkspace
                          ? editorCollapsed
                          : state.mobilePanel === "preview") && (
                          <button
                            ref={expandEditorButton}
                            type="button"
                            className="studio-icon-button"
                            aria-label="Expand editor"
                            title="Expand editor"
                            aria-controls="studio-source-editor"
                            aria-expanded={false}
                            onClick={expandEditor}
                          >
                            <MdChevronRight />
                          </button>
                        )
                      }
                    >
                      {!phone && (
                        <button
                          type="button"
                          className="studio-icon-button"
                          aria-pressed={previewDetached}
                          aria-label={previewDetached ? "Bring the preview back" : "Open the preview in its own window"}
                          title={previewDetached ? "Bring the preview back into the editor" : "Open the preview in its own window"}
                          onClick={() => (previewDetached ? setPreviewDetached(false) : void detachPreview())}
                        >
                          <MdOpenInNew />
                        </button>
                      )}
                      <button
                        type="button"
                        className="studio-icon-button studio-device-theme"
                        aria-label={state.draft.preview.theme === "dark" ? "Light device theme" : "Dark device theme"}
                        title={state.draft.preview.theme === "dark" ? "Show the app in light mode" : "Show the app in dark mode"}
                        onClick={() =>
                          dispatch({ type: "preview", patch: { theme: state.draft.preview.theme === "dark" ? "light" : "dark" } })
                        }
                      >
                        {state.draft.preview.theme === "dark" ? <MdLightMode /> : <MdDarkMode />}
                      </button>
                    </PreviewToolbar>
                    </div>
                  )}
                  {floatingPreview && !previewFoldedNow && (
                    <div
                      className="studio-preview-float-resize"
                      role="presentation"
                      title="Drag to resize"
                      onPointerDown={(event) => startFloatDrag("resize", event)}
                    />
                  )}

                  {previewAway ? (
                    floatingPreview ? null : (
                      <StudioDocumentList
                        documents={projectFiles}
                        activeId={state.file === "source" ? (state.activePageId ?? "") : METADATA_ID}
                        onOpen={openDocument}
                        onBringBack={() => setPreviewDetached(false)}
                      />
                    )
                  ) : (
                  previewPane(phone)
                  )}
                </div>
              </div>
              {phone && (
                <>
                  <footer className="studio-mobile-projects">
                    <span>
                      {state.mobilePanel === "preview"
                        ? "Preview"
                        : "Read-only source"}{" "}
                      ·{" "}
                      {storageLabel(studio.mode)}
                    </span>
                  </footer>
                </>
              )}
              {/* Opened from the navigation's "Live storefront data". */}
              <LivePreviewButton open={mobileLiveData} onOpenChange={setMobileLiveData} hideTrigger />
              {previewMenu && (
                <CodeContextMenu
                  request={previewMenu.request}
                  source={documentSource(state.draft, previewMenu.documentId || undefined)}
                  documentId={previewMenu.documentId}
                  components={componentRegistry}
                  currentComponent={previewMenu.documentId.startsWith(COMPONENT_PREFIX) ? previewMenu.documentId.slice(COMPONENT_PREFIX.length) : undefined}
                  componentSources={allComponents}
                  pageSources={pageSources}
                  templates={pickerTemplates}
                  onImportTemplate={importTemplate}
                  readOnly={phone}
                  onEdit={applyVisualEdit}
                  onError={setError}
                  config={state.draft.config}
                  onClose={() => setPreviewMenu(undefined)}
                  only={previewMenu.only}
                  onPromptAt={promptAtFor(previewMenu.documentId, documentSource(state.draft, previewMenu.documentId || undefined))}
                  onOpenDocs={(name) => {
                    setDocsSearch(name);
                    setPanel("docs");
                  }}
                />
              )}
              {createComponent && (
                <ComponentTemplateDrawer
                  draft={state.draft}
                  onClose={() => setCreateComponent(false)}
                  onCreate={(name, description, template) => {
                    const imported = instantiateComponentTemplate(
                      template,
                      name,
                      description,
                      state.draft.componentSources,
                    );
                    const allComponents = {
                      ...state.draft.componentSources,
                      ...imported,
                    };
                    const checks = analyzeComponents(allComponents);
                    const problem = Object.keys(imported)
                      .flatMap((key) => checks[key].diagnostics)
                      .find((issue) => issue.severity === "error");
                    if (problem) throw new Error(problem.message);
                    if (
                      !validAppFiles({
                        ...state.draft,
                        componentSources: allComponents,
                      })
                    )
                      throw new Error(
                        "This component would exceed the project's source limits.",
                      );
                    dispatch({
                      type: "import-components",
                      name,
                      sources: imported,
                    });
                    setEditorCollapsed(false);
                    dispatch({ type: "panel", panel: "editor" });
                    setCursor({ line: 1, column: 1 });
                    setReveal(undefined);
                    setCreateComponent(false);
                  }}
                />
              )}
              {placingComponent && state.draft.pages && (
                <PlaceComponentDialog
                  name={placingComponent}
                  pages={state.draft.pages}
                  initialPage={previewPage?.id ?? state.draft.entryPageId}
                  onClose={() => setPlacingComponent(undefined)}
                  onPlace={(pageId, position) => {
                    const page = state.draft.pages!.find(
                      (page) => page.id === pageId,
                    )!;
                    // A first placement brings what the component needs from the page.
                    const already = page.source.includes(placingComponent + "(");
                    const wiring = already
                      ? undefined
                      : wiringFor(page.source, placingComponent + "()", state.draft.componentSources?.[placingComponent]);
                    const next = declareStates(
                      placeComponent(page.source, placingComponent, position, true, wiring?.snippet),
                      wiring?.declarations ?? [],
                    );
                    if (
                      !validAppFiles({
                        ...state.draft,
                        pages: state.draft.pages!.map((page) =>
                          page.id === pageId ? { ...page, source: next } : page,
                        ),
                      })
                    )
                      throw new Error(
                        "This placement would exceed the project's source limits.",
                      );
                    dispatch({ type: "source", pageId, source: next });
                    selectPage(pageId);
                    dispatch({ type: "explorer", explorer: "files" });
                    setPlacingComponent(undefined);
                  }}
                />
              )}
              {pageDialog && (
                <PageDialog
                  page={state.draft.pages?.find(
                    (page) => page.id === pageDialog.id,
                  )}
                  entryPageId={state.draft.entryPageId}
                  defaultTransition={state.draft.config?.pageTransition}
                  onClose={() => setPageDialog(undefined)}
                  onSave={(fields, start) => {
                    const draft = latest.current.draft;
                    const existing = draft.pages?.find(
                      (page) => page.id === pageDialog.id,
                    );
                    const page = {
                      ...fields,
                      source:
                        existing?.source ??
                        newPageSource(
                          fields.id,
                          fields.name,
                          !!draft.componentSources?.SharedHeader,
                          fields.path,
                        ),
                    };
                    upsertProjectPage(draft, page, !!existing, start);
                    dispatch({
                      type: "upsert-page",
                      page,
                      editing: !!existing,
                      start,
                    });
                    selectPage(page.id);
                    setPageDialog(undefined);
                    setError("");
                  }}
                />
              )}
            </div>
            {panel === "config" && (
              <ConfigDialog
                business={releaseBusiness}
                config={state.draft.config}
                theme={state.draft.preview.theme}
                readOnly={phone}
                details={{
                  name: state.draft.name,
                  description: state.draft.description,
                }}
                facts={[
                  { label: "Project type", value: state.draft.type },
                  { label: "Starting example", value: example.name },
                  ...(state.draft.pages
                    ? [{ label: "Pages", value: String(state.draft.pages.length) }]
                    : []),
                  {
                    label: "Variants",
                    value: analysis.variants
                      .map((variant) =>
                        variant.args.id.type === "literal"
                          ? String(variant.args.id.value)
                          : "",
                      )
                      .filter(Boolean)
                      .join(", "),
                  },
                ]}
                onClose={closePanel}
                onApply={(config, details) => {
                  dispatch({ type: "config", config });
                  dispatch({ type: "metadata", ...details });
                }}
              />
            )}
            {panel === "dart" && (
              <DartView
                readOnly={phone}
                onClose={closePanel}
                onConvert={async () => {
                  // Only a project that builds converts; its Duet is saved as a
                  // revision first, then the Dart, which opens in its own workspace.
                  const draft = latest.current.draft;
                  const files = dartProjectFrom(draft);
                  await studio.saveProject(draft, "Before converting to Dart");
                  const converted = { ...draft, language: "dart" as const, dartProject: files };
                  const saved = await studio.saveProject(converted, "Converted to Dart");
                  dispatch({ type: "saved", project: saved, savedDraft: converted });
                }}
              />
            )}
            {panel === "docs" && (
              <StudioDocsPopup
                key={docsSearch + "|" + docsGuide}
                initialSearch={docsSearch}
                initialGuide={docsGuide}
                onClose={() => {
                  setDocsGuide("");
                  closePanel();
                  setDocsSearch("");
                }}
              />
            )}
            {shortcutsOpen && <ShortcutsDrawer onClose={() => setShortcutsOpen(false)} />}
            {playingTour && <TourPlayer tour={playingTour} onClose={() => setPlayingTour(null)} />}
            {panel === "release" &&
              (releaseBusiness ? (
                <StudioRelease business={releaseBusiness} project={state.draft} onClose={closePanel} onLocalBuild={() => setClaudeOpen(true)} onPreview={closePanel} />
              ) : (
                <ReleaseReviewDialog project={state.draft} onClose={closePanel} />
              ))}
          </StorefrontPreviewProvider>
        </LivePreviewDataProvider>
        {titleBarControls}
        {claudeOpen && !stage && (
          // Floating over the workspace, so the preview keeps the room.
          <ClaudeFloat>
            <ClaudePanel
              mode={claudeMode}
              onClose={closeClaude}
              focus={focusLabel(state.draft, focusRef.current)}
              // A build on this computer: its progress and output, beside the conversation.
              changes={localBuild ? <LocalBuildCard build={localBuild} /> : undefined}
              changeCount={localBuild?.lines.length ?? 0}
            />
          </ClaudeFloat>
        )}
      </div>
    </>
  );
}

/** The widgets around a node, outermost first: its nearest three, by label. */
function widgetsAround(nodes: SourceTreeNode[], id: string): string[] {
  const labels: string[] = [];
  let level = nodes;
  for (const step of treePath(nodes, id).slice(0, -1)) {
    const node = level.find((item) => item.id === step);
    if (!node) break;
    if (node.kind === "widget") labels.push(node.label);
    level = node.children;
  }
  return labels.slice(-3);
}
