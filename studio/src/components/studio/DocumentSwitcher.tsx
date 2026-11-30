export interface SwitcherDocument {
  /** The workspace's document id ("" for a single-file project). */
  id: string;
  label: string;
  kind: "page" | "component" | "builtin" | "metadata";
  /** Shown beside the label, such as a page's route. */
  detail?: string;
}

export interface Layer {
  key: string;
  title: string;
  /** 1: a section (Pages); 2: a group within it (Orders). */
  level: 1 | 2;
  items: { item: SwitcherDocument; depth: number }[];
  children?: Layer[];
}

export { default } from "../../console/components/studio/document-switcher/DocumentSwitcher";

export { pageGroup, parentPath } from "../../console/functions/studio/document-switcher/index";
export { PAGE_GROUPS } from "../../console/constants/studio/document-switcher/index";
