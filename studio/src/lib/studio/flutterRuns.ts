import { useSyncExternalStore } from "react";

import { platform } from "../../platform";
import type { FlutterExit, FlutterFile, FlutterLog } from "../../platform/types";
import { phaseAfter, type FlutterRunPhase } from "./flutterRunPhase";

export { phaseAfter, type FlutterRunPhase };

/**
 * Studio's "Run on this computer" (desktop only): what each project's run is
 * doing and what it has printed, which device and data it runs against, and
 * the live updates that follow the editor. Kept here rather than in a
 * component, so the editor's toolbar, its output panel and the live reload
 * all see one run, and leaving a project and coming back finds it as it is:
 * the process runs on in the app (src-tauri/src/flutter.rs) either way.
 */

export interface FlutterRunState {
  phase: FlutterRunPhase;
  device?: string;
  /** The instance the running app talks to; none for sample data. */
  instance?: { id: string; url: string };
  folder?: string;
  lines: { stream: FlutterLog["stream"]; line: string }[];
  exit?: FlutterExit;
  /** The files last written, as a fingerprint: an unchanged build isn't reloaded. */
  written?: string;
  /** When the running app last took the editor's changes. */
  reloadedAt?: number;
}

/** What a project runs on, chosen in the editor's toolbar and output panel. */
export interface FlutterTarget {
  device?: string;
  /** Follow the editor: rewrite and hot reload as it changes (on unless turned off). */
  live?: boolean;
}

export interface FoundDevice {
  id: string;
  name: string;
  emulator: boolean;
}

/** Enough to scroll back through a build; older lines go. */
const MAX_LINES = 2_000;
const IDLE: FlutterRunState = Object.freeze({ phase: "idle", lines: [] }) as FlutterRunState;
const NO_TARGET: FlutterTarget = Object.freeze({});

const runs = new Map<string, FlutterRunState>();
const targets = new Map<string, FlutterTarget>();
let found: FoundDevice[] = [];
let status: Promise<{ found: boolean; executable: string | null; devices: string[] }> | undefined;
const listeners = new Set<() => void>();
let listening = false;

function changed() {
  for (const listener of listeners) listener();
}

/**
 * The same runs in every window (the editor, the output panel's own window):
 * Flutter's output reaches each window from Rust directly, so only what a
 * window does itself is passed on here (a run started, its device and data,
 * devices found, a hot reload), and a window that opens asks for the rest.
 */
type Shared =
  | { kind: "run"; projectId: string; state: FlutterRunState }
  | { kind: "target"; projectId: string; target: FlutterTarget }
  | { kind: "found"; found: FoundDevice[] }
  | { kind: "hello" }
  | { kind: "snapshot"; runs: [string, FlutterRunState][]; targets: [string, FlutterTarget][]; found: FoundDevice[] };
const shared = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("upskale-flutter-runs");
const share = (message: Shared) => shared?.postMessage(message);
shared?.addEventListener("message", (event: MessageEvent<Shared>) => {
  const message = event.data;
  if (message.kind === "run") runs.set(message.projectId, message.state);
  else if (message.kind === "target") targets.set(message.projectId, message.target);
  else if (message.kind === "found") found = message.found;
  else if (message.kind === "hello")
    return share({ kind: "snapshot", runs: [...runs], targets: [...targets], found });
  else if (message.kind === "snapshot") {
    // Only what this window doesn't know yet: its own runs are as current.
    for (const [id, state] of message.runs) if (!runs.has(id)) runs.set(id, state);
    for (const [id, target] of message.targets) if (!targets.has(id)) targets.set(id, target);
    if (!found.length) found = message.found;
  }
  changed();
});
share({ kind: "hello" });

/** A change made here; [shareIt] passes it to the other windows. */
function update(projectId: string, change: (state: FlutterRunState) => FlutterRunState, shareIt = true) {
  const next = change(runs.get(projectId) ?? IDLE);
  runs.set(projectId, next);
  if (shareIt) share({ kind: "run", projectId, state: next });
  changed();
}

function line(projectId: string, stream: FlutterLog["stream"], text: string) {
  update(projectId, (state) => ({ ...state, lines: [...state.lines, { stream, line: text }].slice(-MAX_LINES) }));
}

function listen() {
  const flutter = platform().flutter;
  if (listening || !flutter) return;
  listening = true;
  // Every window hears these from Rust: applied here, not passed on.
  void flutter.onLog((log) =>
    update(
      log.projectId,
      (state) => ({
        ...state,
        phase: phaseAfter(state.phase, log),
        lines: [...state.lines, { stream: log.stream, line: log.line }].slice(-MAX_LINES),
      }),
      false,
    ),
  );
  void flutter.onExit((exit) => update(exit.projectId, (state) => ({ ...state, phase: "ended", exit }), false));
}

function subscribe(listener: () => void) {
  listen();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useFlutterRun(projectId: string): FlutterRunState {
  return useSyncExternalStore(subscribe, () => runs.get(projectId) ?? IDLE);
}

function setTarget(projectId: string, patch: FlutterTarget) {
  const next = { ...(targets.get(projectId) ?? {}), ...patch };
  targets.set(projectId, next);
  share({ kind: "target", projectId, target: next });
  changed();
}

export function useFlutterTarget(projectId: string): [FlutterTarget, (patch: FlutterTarget) => void] {
  const target = useSyncExternalStore(subscribe, () => targets.get(projectId) ?? NO_TARGET);
  return [target, (patch) => setTarget(projectId, patch)];
}

/** The Android devices the last search found (for every project). */
export function useFoundDevices(): FoundDevice[] {
  return useSyncExternalStore(subscribe, () => found);
}

/** Connected Android phones and emulators: a few seconds of `flutter devices`. */
export async function findDevices(): Promise<FoundDevice[]> {
  const flutter = platform().flutter;
  if (!flutter) return [];
  found = await flutter.findDevices();
  share({ kind: "found", found });
  changed();
  return found;
}

const searchedOnOpen = new Set<string>();
/**
 * The first time a project opens in this session: look for connected Android
 * phones and emulators, and choose the first for it if nothing is chosen yet,
 * so a plugged-in phone is ready beside Run without a search by hand.
 */
export async function findDevicesOnOpen(projectId: string): Promise<void> {
  if (searchedOnOpen.has(projectId) || !platform().flutter) return;
  searchedOnOpen.add(projectId);
  // No Flutter, or no adb: the Run tab says so when it matters.
  const devices = await findDevices().catch(() => [] as FoundDevice[]);
  if (devices.length && !targets.get(projectId)?.device) setTarget(projectId, { device: devices[0].id });
}

/** Whether Flutter is installed, and this computer's own devices; asked once. */
export function flutterStatus() {
  const flutter = platform().flutter;
  if (!flutter) return Promise.resolve({ found: false, executable: null, devices: [] as string[] });
  return (status ??= flutter.status());
}

/** A fingerprint of a build's files, to tell whether anything changed. */
function fingerprint(files: FlutterFile[]): string {
  let hash = 5381;
  for (const file of files)
    for (const text of [file.path, "\0", file.source, "\0"])
      for (let index = 0; index < text.length; index++) hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0;
  return files.length + ":" + (hash >>> 0).toString(36);
}

/** Writes the project and runs it on `device`; a run already going is replaced. */
export async function startFlutterRun(
  projectId: string,
  files: FlutterFile[],
  device: string,
  instance?: { id: string; url: string },
) {
  const flutter = platform().flutter;
  if (!flutter) throw new Error("Running Flutter projects needs the desktop app.");
  listen();
  update(projectId, () => ({ phase: "starting", device, instance, lines: [], written: fingerprint(files) }));
  try {
    const folder = await flutter.run(projectId, files, device);
    update(projectId, (state) => ({ ...state, folder }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update(projectId, (state) => ({ ...state, phase: "ended", lines: [...state.lines, { stream: "err", line: message }] }));
    throw error;
  }
}

/** The latest source, then a hot reload (`r`) or restart (`R`). */
export async function reloadFlutterRun(projectId: string, files: FlutterFile[], key: "r" | "R") {
  const flutter = platform().flutter!;
  await flutter.write(projectId, files);
  await flutter.input(projectId, key);
  update(projectId, (state) => ({ ...state, written: fingerprint(files), reloadedAt: Date.now() }));
  line(projectId, "info", key === "r" ? "Hot reload with the latest source…" : "Hot restart with the latest source…");
}

/**
 * The editor changed: if the build differs from what the running app has,
 * write it and hot reload. Nothing when the app isn't up yet, or nothing
 * changed. Returns whether it reloaded.
 */
export async function liveReload(projectId: string, files: FlutterFile[]): Promise<boolean> {
  const state = runs.get(projectId);
  if (!state || state.phase !== "ready" || state.written === fingerprint(files)) return false;
  const flutter = platform().flutter!;
  try {
    await flutter.write(projectId, files);
    await flutter.input(projectId, "r");
  } catch (error) {
    line(projectId, "err", "Couldn't update the app: " + (error instanceof Error ? error.message : String(error)));
    return false;
  }
  update(projectId, (current) => ({ ...current, written: fingerprint(files), reloadedAt: Date.now() }));
  line(projectId, "info", "Updated from the editor (hot reload).");
  return true;
}

export async function stopFlutterRun(projectId: string) {
  await platform().flutter?.stop(projectId);
}
