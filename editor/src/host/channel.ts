// The overlay's line to duet dev: the project's sources and their problems,
// saving an edited source, uploading an image, and word when anything
// changed on disk (an edit in another editor, a rebuild).
//
// duet dev serves this script from its own address with a session token
// (…/__duet/overlay.js?t=…): every request carries it, so no other site
// open in the browser can read or write the project.
import type { Hook } from "../studio/lib/studio/hooks";
import type { StudioDiagnostic } from "../studio/lib/studio/languageService";
import type { StudioConfig } from "../studio/lib/studio/projectConfig";

const script = new URL(import.meta.url);
const base = script.origin + "/__duet";
const token = script.searchParams.get("t") ?? "";

export interface ProjectFile {
  /** Inside the project: pages/home.duet. */
  path: string;
  /** How the compilers name it: a page's id, component:Name, shared-shell, or "" for main.duet. */
  documentId: string;
  source: string;
  /** tsx or dart: a custom widget's code (custom:Name.tsx), not Duet. */
  language?: "tsx" | "dart";
}

export interface ProjectPage {
  id: string;
  name: string;
  path: string;
}

export interface ProjectPackage {
  name: string;
  version?: string;
  /** Its components' sources, by name. */
  components: Record<string, string>;
  /** Its types.duet. */
  types?: string;
  /** Its name in pages (Notifications), and the triggers and actions it declares (On, Notifications.enable()). */
  module?: string;
  triggers?: Record<string, Hook>;
  actions?: Record<string, Hook>;
}

export interface ProjectState {
  name: string;
  description?: string;
  files: ProjectFile[];
  pages: ProjectPage[];
  /** The project's data files (data/….json), by path. */
  dataFiles?: string[];
  /** The Duet packages it uses (packages/): their components and types, read-only. */
  packages?: ProjectPackage[];
  config?: StudioConfig;
  diagnostics: Record<string, StudioDiagnostic[]>;
  /** Each source as the page on screen was built from it: its marks point into these. */
  built?: Record<string, string> | null;
  /** The errors that stopped the latest build. While there are any, the page shows the last one that worked. */
  failing: BuildProblem[];
}

export interface BuildProblem {
  path: string;
  line: number;
  column: number;
  message: string;
  /** Where it is in the file (UTF-16), and the file's document, when it's a source: the code panel opens there. */
  from?: number;
  to?: number;
  documentId?: string;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(base + path, {
    ...init,
    headers: { ...(init.headers ?? {}), "X-Duet-Token": token },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(body.error ?? `duet dev answered ${response.status}`);
  return body as T;
}

export function getProject(): Promise<ProjectState> {
  return call<ProjectState>("/project");
}

/** Duet's guides (duet/docs), as duet dev has them built in: for the Docs panel. */
export function getDocs(): Promise<{ path: string; nav: string; group: string; title: string; description: string; order: number; file: string; body: string }[]> {
  return call("/docs");
}

export class Conflict extends Error {}

/**
 * Saves a source. `before` is what the edit was made on: if the file has
 * changed on disk since (saved from another editor), nothing is written and
 * it throws a Conflict, so the edit can be made again on the new text.
 */
export async function saveSource(documentId: string, source: string, before: string): Promise<void> {
  try {
    await call("/source", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentId, source, before }),
    });
  } catch (problem) {
    if (problem instanceof Error && /changed on disk/.test(problem.message)) throw new Conflict(problem.message);
    throw problem;
  }
}

export async function uploadImage(file: File): Promise<{ url: string }> {
  return call<{ url: string }>("/upload", {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream", "X-Duet-Name": encodeURIComponent(file.name) },
    body: file,
  });
}

/** Calls back whenever the project changes on disk or is rebuilt. */
export function subscribe(onChange: () => void): () => void {
  const events = new EventSource(`${base}/events?t=${encodeURIComponent(token)}`);
  events.addEventListener("changed", onChange);
  return () => events.close();
}

// --- Claude ------------------------------------------------------------------------
//
// The person's own Claude Code, run by duet dev in the project's folder
// (cmd/duet/claude.go): a message at a time, its reply streamed back here.

export interface ClaudeStatus {
  claude: string | null;
  node: string | null;
  signedIn: boolean | null;
}

export function claudeStatus(): Promise<ClaudeStatus> {
  return call<ClaudeStatus>("/claude/status");
}

/** Writes the session's instructions, the language's reference and Claude Code's settings into .duet/claude/. */
export async function claudePrepare(context: string, reference: { path: string; content: string }[], settings: string): Promise<string> {
  const answer = await call<{ folder: string }>("/claude/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context, reference, settings: JSON.parse(settings) }),
  });
  return answer.folder;
}

export async function claudeSend(message: string, options: { mode: string; effort: string; model: string }, resume?: string): Promise<void> {
  await call("/claude/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, ...options, resume: resume ?? "" }),
  });
}

/**
 * Opens the project in the Upskale terminal (foreman), with path (inside the project) open
 * at line when given, or prompt sent to the project's agent ("Prompt at…"). Resolves "focused" when the project's terminal was already open.
 */
export async function openTerminal(path?: string, line?: number, prompt?: string): Promise<"opened" | "focused"> {
  const answer = await call<{ ok: boolean; focused?: boolean }>("/terminal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: path ?? "", line: line ?? 0, prompt: prompt ?? "" }),
  });
  return answer?.focused ? "focused" : "opened";
}

export async function claudePost(action: "cancel" | "terminal" | "sign-in"): Promise<void> {
  await call("/claude/" + action, { method: "POST" });
}

/** Claude's replies as they stream: each line of stream-json, then the reply's end. */
export function claudeEvents(onEvent: (event: Record<string, unknown>) => void, onEnd: (code: number | null) => void): () => void {
  const events = new EventSource(`${base}/claude/events?t=${encodeURIComponent(token)}`);
  events.addEventListener("event", (message) => {
    try {
      onEvent(JSON.parse((message as MessageEvent<string>).data));
    } catch {
      // Not a line Claude Code wrote.
    }
  });
  events.addEventListener("end", (message) => {
    try {
      onEnd(JSON.parse((message as MessageEvent<string>).data).code ?? null);
    } catch {
      onEnd(null);
    }
  });
  return () => events.close();
}

/** Saves the theme dialog's changes into duet.json: its theme, the project's name and description. */
export async function saveConfig(theme: StudioConfig, name: string, description: string): Promise<void> {
  await call("/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ theme, name, description }),
  });
}

/** The site on the local network, for a phone (duet dev's lan.go): its addresses there. */
export async function shareOnNetwork(): Promise<string[]> {
  const { urls } = await call<{ urls: string[] }>("/lan", { method: "POST" });
  return urls ?? [];
}

/** A host Deploy puts the website on, with its CLI as this computer has it. */
export interface DeployHost {
  id: "vercel" | "cloudflare" | "github";
  name: string;
  cli: string;
  installed: boolean;
  /** The command Install runs; empty when it's installed by hand (docs). */
  install: string;
  signedIn: boolean;
  account: string;
  docs: string;
}

/** What Deploy is doing: installing a CLI, signing in, or deploying; its log, and the live address once deployed. */
export interface DeployJob {
  kind: "" | "install" | "login" | "deploy" | "commit" | "setup";
  host: string;
  state: "idle" | "running" | "done" | "failed";
  problem: string;
  url: string;
  log: string[];
}

/** Each host's CLI and login (asks each CLI, so it takes a few seconds), and the job. */
export function getDeploy(fresh = false): Promise<{ hosts: DeployHost[]; job: DeployJob }> {
  return call(fresh ? "/deploy?fresh=1" : "/deploy");
}

export function deployJob(): Promise<DeployJob> {
  return call<DeployJob>("/deploy/job");
}

/** message: commit what changed first, with it, and push (deploy only). */
export function startDeploy(action: "install" | "login" | "deploy" | "stop", host = "", message = ""): Promise<DeployJob> {
  return call<DeployJob>("/deploy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, host, message }) });
}

/** A deploy, as Deploy's History lists it (this computer's, newest first). */
export interface DeployRecord {
  host: string;
  when: string;
  took: number;
  state: "done" | "failed";
  url?: string;
  problem?: string;
  commit?: string;
  message?: string;
  dirty?: boolean;
}

export function deployHistory(): Promise<DeployRecord[]> {
  return call<DeployRecord[]>("/deploy/history");
}

/** A file added, changed or removed since a deploy. */
export interface DeployChange {
  path: string;
  state: "added" | "changed" | "removed";
  binary?: boolean;
}

/**
 * What changed since the last deploy that worked (to host, or to any):
 * deployed false before the first. exact: compared with a copy of what
 * shipped; else with the commit deployed, which may have had other changes.
 */
export interface DeployChanges {
  deployed: boolean;
  host?: string;
  when?: string;
  exact?: boolean;
  files: DeployChange[];
}

export function deployChanges(host = ""): Promise<DeployChanges> {
  return call<DeployChanges>("/deploy/changes" + (host ? "?host=" + encodeURIComponent(host) : ""));
}

/** A file as the last deploy shipped it (before) and as it is now (after). */
export interface DeployDiff {
  path: string;
  before: string;
  after: string;
  binary: boolean;
  added: boolean;
  removed: boolean;
  tooLarge?: boolean;
}

export function deployDiff(path: string, host = ""): Promise<DeployDiff> {
  return call<DeployDiff>("/deploy/diff?path=" + encodeURIComponent(path) + (host ? "&host=" + encodeURIComponent(host) : ""));
}

/** The project's git: what changed, its commits, where it pushes. */
export interface GitState {
  repo: boolean;
  branch: string;
  github: string;
  remote: string;
  changes: { path: string; status: "added" | "changed" | "removed" | "renamed" }[];
  ahead: number;
  commits: { sha: string; message: string; when: string }[];
  envTracked: boolean;
  claude: boolean;
}

export function getGit(): Promise<GitState> {
  return call<GitState>("/git");
}

const gitPost = <T,>(body: object) => call<T>("/git", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Commit what changed (and push): a job, followed like a deploy. */
export function commitChanges(message: string, push = true): Promise<DeployJob> {
  return gitPost<DeployJob>({ action: "commit", message, push });
}

/** A commit message for what changed, written by Claude Code. */
export function writeCommitMessage(): Promise<string> {
  return gitPost<{ message: string }>({ action: "message" }).then((answer) => answer.message);
}

/** The project in git and on GitHub (a repo named after it): a job. */
export function setupGitHub(isPrivate: boolean): Promise<DeployJob> {
  return gitPost<DeployJob>({ action: "setup", private: isPrivate });
}

/** One of the project's .env variables; package and setting when it's a package's setting. */
export interface EnvVar {
  name: string;
  value: string;
  package?: string;
  setting?: string;
}

export function getEnv(): Promise<{ vars: EnvVar[]; ignored: boolean }> {
  return call("/env");
}

/** Sets .env variables: an empty value removes one. */
export function setEnv(set: Record<string, string>): Promise<unknown> {
  return call("/env", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ set }) });
}

/** A phone (or emulator) flutter can run the app on. */
export interface MobileDevice {
  id: string;
  name: string;
  platform: "android" | "ios";
  emulator: boolean;
}

/** The app on a phone: idle, building, starting, running, stopping or failed, and flutter's log. */
export interface MobileStatus {
  state: "idle" | "building" | "starting" | "running" | "stopping" | "failed";
  device: string;
  name: string;
  problem: string;
  log: string[];
}

/** The phones and emulators to run the app on (flutter devices). */
export async function mobileDevices(): Promise<MobileDevice[]> {
  const { devices } = await call<{ devices: MobileDevice[] }>("/mobile/devices");
  return devices ?? [];
}

export function mobileStatus(): Promise<MobileStatus> {
  return call<MobileStatus>("/mobile");
}

/** Builds the Flutter app and runs it on the device (flutter run); each save then hot reloads it. */
export function runOnMobile(device: MobileDevice): Promise<MobileStatus> {
  return call<MobileStatus>("/mobile/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device: device.id, name: device.name }) });
}

export function stopMobile(): Promise<MobileStatus> {
  return call<MobileStatus>("/mobile/stop", { method: "POST" });
}

/** A new data file (data/….json) or types.duet, written only when there's none yet. */
export async function createFile(path: string, content: string): Promise<void> {
  await call("/file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, content }) });
}

/** An official package (duet dev's packages.json), as Packages offers it. */
export interface CatalogPackage {
  name: string;
  title: string;
  description: string;
  source: string;
  category?: string;
  /** Listed, not installable yet. */
  comingSoon?: boolean;
}

/** A package the project uses (duet.json's use, duet.lock). */
export interface InstalledPackage {
  name: string;
  source: string;
  version?: string;
  commit?: string;
  description?: string;
  /** Copied from a folder: updating copies it again. */
  folder?: boolean;
  /** Why it isn't there as duet.json says. */
  problem?: string;
  /** What pages can use of it: On(trigger: Module.name), Module.name(). */
  module?: string;
  triggers?: string[];
  actions?: string[];
  /** What it asks to be set up with, in order, and what the project gave it. */
  settings?: { name: string; label: string; description?: string; required?: boolean }[];
  values?: Record<string, string>;
}

export function getPackages(): Promise<{ installed: InstalledPackage[]; catalog: CatalogPackage[] }> {
  return call("/packages");
}

/** Each git package's newer version, if it has one: asked of its repository, so slower. */
export async function packageUpdates(): Promise<Record<string, string>> {
  const { updates } = await call<{ updates: Record<string, string> }>("/packages/updates");
  return updates ?? {};
}

/** Adds (from a git address or a folder), removes or updates a package, as duet add, remove and install --update do. */
export async function changePackage(
  change: { action: "add"; source: string } | { action: "remove" | "update"; name: string } | { action: "settings"; name: string; values: Record<string, string> },
): Promise<InstalledPackage[]> {
  const { installed } = await call<{ installed: InstalledPackage[] }>("/packages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  return installed ?? [];
}

/** A file of the website's, in public/ (served at /<path>), and where it's named. */
export interface AssetFile {
  path: string;
  kind: "image" | "font" | "document" | "media" | "other";
  size: number;
  modified: string;
  /** The project's files that name it. */
  usedIn: string[];
}

/** The project's icon (duet.json's icon, a path in public/), and what's worth knowing about it. */
export interface IconState {
  path: string;
  problem?: string;
  advice: string[];
  width?: number;
  height?: number;
  /** The theme's background: what maskable and iOS icons are drawn on. */
  background: string;
}

export interface Assets {
  files: AssetFile[];
  folders: string[];
  icon: IconState;
}

export function getAssets(): Promise<Assets> {
  return call<Assets>("/assets");
}

/** A file into public/ (folder: a path in it): its path there, renamed if the name was taken. */
export function uploadAsset(file: File, folder = ""): Promise<{ path: string }> {
  return call<{ path: string }>("/assets/upload" + (folder ? "?folder=" + encodeURIComponent(folder) : ""), {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream", "X-Duet-Name": encodeURIComponent(file.name) },
    body: file,
  });
}

/** Renames (or moves: to is a path), deletes, makes a folder, or sets the icon (an empty path clears it). */
export function assetAction(action: "rename" | "delete" | "folder" | "icon", path: string, to = ""): Promise<Assets> {
  return call<Assets>("/assets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, path, to }) });
}

/** The icon (or path, a picture in public/) as an icon of size, padded and on the theme's background when asked. */
export function iconPreviewURL(size: number, options: { padding?: number; background?: boolean; path?: string; version?: string } = {}): string {
  const query = new URLSearchParams({ size: String(size), t: token });
  if (options.padding) query.set("padding", String(options.padding));
  if (options.background) query.set("background", "1");
  if (options.path) query.set("path", options.path);
  if (options.version) query.set("v", options.version);
  return `${base}/assets/icon.png?${query}`;
}

/** The page an older tab goes to when the editor opens in a newer one (oneTab). */
export function elsewhereURL(back: string): string {
  return `${base}/elsewhere?${new URLSearchParams({ t: token, back })}`;
}
