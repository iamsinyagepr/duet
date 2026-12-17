// Synced from Duet Studio (studio/src/lib/studio/types.ts). Edit it there, then npm run sync.
import type { DuetMessages } from "./duetMessages";
import type { PageDataImport, PageSearchParam, PageSeo } from "./pageData";
import type { StudioConfig } from "./projectConfig";
import type { PageTransition } from "./pageTransitions";
import type { GitHubLink } from "./github";
export const MAX_SOURCE_BYTES = 65_536;
export const STUDIO_SCHEMA_VERSION = 1;
export type ProjectType = "component" | "template";
export type ComponentKind =
  "product-card" | "product-collection" | "navigation" | "section";
export type PreviewDevice = "mobile" | "tablet" | "desktop";
export type FixtureId =
  | "standard"
  | "no-image"
  | "no-description"
  | "long-name"
  | "discounted"
  | "unavailable"
  | "needs-selection"
  | "empty"
  | "single"
  | "many";
export interface PreviewSettings {
  variant: string;
  fixture: FixtureId;
  device: PreviewDevice;
  theme: "light" | "dark";
  columns: number;
  showDescription: boolean;
  rounded: boolean;
  values?: Record<string, string | number | boolean>;
  /** The device's frame around the screen; absent is shown. Off, the app fills the preview. */
  frame?: boolean;
  /** A browser's bar above the app, with the page's address: how the website looks. */
  browser?: boolean;
  /** A phone or tablet turned on its side: its width and height swapped. */
  landscape?: boolean;
  /** The screen picked for each kind of device (devices.ts's previewScreens); absent is its default. */
  screens?: Partial<Record<PreviewDevice, string>>;
}
export interface StudioPage {
  id: string;
  name: string;
  path: string;
  source: string;
  /** How this page is entered; absent follows Config's pageTransition. */
  transition?: PageTransition;
  /** What the page fetches before it's drawn (pageData.ts). */
  data?: PageDataImport[];
  /** Its head, built from that data. */
  seo?: PageSeo;
  /** The search params its route declares (Route(search: Search(...))). */
  search?: PageSearchParam[];
}
/** A Duet package the project uses (packages.ts): read from packages/<name>/, never written. */
export interface StudioPackage {
  name: string;
  version?: string;
  componentSources: Record<string, string>;
  libSource?: string;
  typesSource?: string;
}
export interface StudioAppFiles {
  config?: StudioConfig;
  pages?: StudioPage[];
  shellSource?: string;
  /** lib.duet: a Let(...) block every page and component can read. */
  libSource?: string;
  /** types.duet: the project's own types (projectTypes.ts), for its data files and other APIs. */
  typesSource?: string;
  /** data/*.json: the data files pages read (File(path: …)), by path. */
  dataFiles?: Record<string, string>;
  /** messages/<language>.json: what t("key") says in each language. */
  messages?: DuetMessages;
  /** The language the project starts in when the visitor's has no messages ("en" without one). */
  defaultLanguage?: string;
  /** A project's own sign-in (duet.json's providers.auth), in place of the shop's. */
  auth?: { signIn: string; signUp?: string; me: string; signOut?: string; token?: string; user?: string };
  entryPageId?: string;
  componentSources?: Record<string, string>;
  /** The Duet packages it uses (duet.json's use), read-only: withPackages puts them beside its own. */
  packages?: StudioPackage[];
  /**
   * "dart": converted, for good, to the Flutter project its Duet compiled
   * to; dartProject (path → file) is then its source, built as it is
   * (dartMode.ts). There's no way back.
   */
  language?: "dart";
  dartProject?: Record<string, string>;
}
export interface StudioExample extends StudioAppFiles {
  id: string;
  name: string;
  description: string;
  kind: ComponentKind;
  type: ProjectType;
  source: string;
  variants: string[];
  tags: string[];
}
export interface StudioRevision extends StudioAppFiles {
  id: string;
  name: string;
  description: string;
  source: string;
  exampleId: string;
  preview: PreviewSettings;
  label: string;
  createdAt: string;
}
export interface StudioProject extends StudioAppFiles {
  id: string;
  accountId: string;
  name: string;
  description: string;
  exampleId: string;
  source: string;
  type: ProjectType;
  createdAt: string;
  updatedAt: string;
  preview: PreviewSettings;
  revisions: StudioRevision[];
  /**
   * The folder the project lives in (a Duet project, as the CLI keeps it):
   * opening reads it and every save writes what changed (folderSync.ts).
   * Absent: kept only in Studio's own store on this device.
   */
  folder?: { id: string; name: string };
  /**
   * Where the project is pushed on GitHub from a browser (github.ts), with
   * the person's own token: its repository, branch and folder there, and
   * what each file was when it last synced.
   */
  github?: GitHubLink;
}
export interface StudioSnapshot {
  schemaVersion: 1;
  projects: StudioProject[];
  /** Examples saved to a library the app no longer has; kept so old saves still sync. */
  library: string[];
}
/**
 * Where a Studio save is: "synced" on the server (the account's, so any
 * device opens it); "device" saved here, not on the server yet (offline, or
 * no server); "conflict" saved here, but another device changed it on the
 * server first (both are kept on the next load); "memory" in this tab only.
 */
export type StorageMode = "synced" | "device" | "conflict" | "memory";
/** A save's status in a few words, for the editor and the project list. */
export function storageLabel(mode: StorageMode): string {
  return {
    synced: "Saved to your account",
    device: "Saved on this device",
    conflict: "Changed on another device",
    memory: "Kept in this tab",
  }[mode];
}
export const sourceBytes = (source: string) =>
  new TextEncoder().encode(source).byteLength;
export function defaultPreview(variant = "default"): PreviewSettings {
  return {
    variant,
    fixture: "standard",
    device: "mobile",
    theme: "light",
    columns: 2,
    showDescription: true,
    rounded: true,
  };
}
export function makeId(): string {
  return crypto.randomUUID();
}
