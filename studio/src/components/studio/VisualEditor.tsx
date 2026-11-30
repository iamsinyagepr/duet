import { type ReactNode } from "react";
import type { ReferenceEntry } from "../../lib/studio/registry";
import type { StudioConfig } from "../../lib/studio/projectConfig";
import type { StudioDiagnostic } from "../../lib/studio/languageService";
import type { ComponentTemplate } from "../../lib/studio/componentTemplates";
import { type SourceEdit, type InsertPlacement } from "../../lib/studio/sourceEdits";
import { type StructureNode } from "../../lib/studio/visualModel";
import { type PageInfo } from "../../lib/studio/pageChecklist";
import { type MenuItem } from "./StudioContextMenu";



export interface VisualRange {
  from: number;
  to: number;
  /** Where the cursor goes: the end of the call's name. */
  focusTo: number;
}

export interface VisualEditorProps {
  source: string;
  documentId: string;
  /** The code editor's cursor: what is selected. */
  cursor: number;
  components: ReadonlyMap<string, ReferenceEntry>;
  currentComponent?: string;
  config?: StudioConfig;
  diagnostics: StudioDiagnostic[];
  readOnly: boolean;
  templates: ComponentTemplate[];
  onSelect: (range: VisualRange) => void;
  onEdit: (edit: SourceEdit) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Whether there is anything to undo or redo (the shared history). */
  canUndo?: boolean;
  canRedo?: boolean;
  onViewCode: (range: VisualRange) => void;
  onOpenComponent: (name: string) => void;
  /** The local checks pill, after the canvas's zoom controls (as in Code). */
  checks?: ReactNode;
  /** The editor's status (cursor, size, collapse): the canvas's bottom right. */
  status?: ReactNode;
  /** Open a project component with the widget at [range] (in its source) selected. */
  onOpenComponentAt?: (name: string, range: VisualRange) => void;
  /** Whether the call at this offset can be made unique, and doing it. */
  canMakeUnique: (offset: number) => boolean;
  onMakeUnique: (offset: number) => void;
  /** Import a template into the project; resolves to the new component's name. */
  onImportTemplate: (template: ComponentTemplate) => string;
  onError: (message: string) => void;
  /** Open a widget's context menu (from the explorer's outline). */
  menuRequest?: { from: number; to: number; x: number; y: number; nonce: number };
  onMenuHandled?: () => void;
  /** The page being edited (not a component), for its checklist. */
  page?: PageInfo;
  /** The project's components, which can meet a page's requirements. */
  componentSources?: Record<string, string>;
  /** Every page's source by id, so a Scaffold is never nested across files. */
  pageSources?: Record<string, string>;
  /** Change another page or component (by page id or component name): prop drilling. */
  onEditDocument?: (document: string, source: string) => void;
  /** The app's page paths, offered by "Go to a page". */
  pagePaths?: string[];
  /** The page/component switcher, at the end of the tree's header. */
  switcher?: ReactNode;
  /** The desktop app's Run controls, at the end of the editor's header. */
  run?: ReactNode;
  /** Canvas / Tree / Code are in the desktop title bar: not in the header too. */
  viewInTitleBar?: boolean;
  /** "Prompt at…" in a widget's menu (desktop, with Claude): as the code menu has it. */
  onPromptAt?: {
    label: (at: { offset: number; widget?: string }) => string;
    send: (text: string, at: { offset: number; widget?: string }) => Promise<"foreman" | "claude">;
  };
}

export interface PickerRequest {
  title: string;
  range: { from: number; to: number };
  placement: InsertPlacement;
  slot?: string;
  anchor: { x: number; y: number };
}

export interface MenuRequest {
  x: number;
  y: number;
  items: MenuItem[];
  label: string;
}
export type CanvasMode = "properties" | "tree";

export interface GraphNode {
  id: string;
  node: StructureNode;
  /** Siblings left out along the selection's path. */
  hidden: number;
  /** A widget inside a project component's definition: its name. */
  definition?: string;
  /** The definition's top widget. */
  root?: boolean;
}

export { default } from "../../console/components/studio/visual-editor/VisualEditor";

export { rangeOf, testOf, same, findStructure, widgetGraph, newDeclaration, ordinalOf } from "../../console/functions/studio/visual-editor/index";
export { TREE_WIDTH_KEY, CANVAS_MODE_KEY, ROOT_FIELDS } from "../../console/constants/studio/visual-editor/index";
