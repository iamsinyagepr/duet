import { useSyncExternalStore } from "react";
import { api } from "../../../../api/client";
import type { CreateStorefrontBuildRequest, StorefrontBuild } from "../../../../api/types";
import { toBase64, untarGz } from "../../../../lib/tar";
import { platform } from "../../../../platform";

/**
 * A storefront build on this computer (the desktop app with Flutter): one at
 * a time, its output as it goes and roughly how far it's got, for the Claude
 * panel to show while it runs. upskale-backend compiles the project (the
 * same as for a cloud build) and is told how it ended; it bills R5 if it
 * succeeded.
 */
export interface LocalBuild {
  buildId: string;
  platform: "web" | "android";
  phase: "preparing" | "building" | "succeeded" | "failed";
  /** What it's doing now, in words. */
  step: string;
  /** 0 to 1. */
  progress: number;
  lines: string[];
  folder?: string;
  error?: string;
  startedAt: number;
}

let current: LocalBuild | null = null;
const listeners = new Set<() => void>();
const set = (next: LocalBuild | null) => {
  current = next;
  for (const listener of listeners) listener();
};
const patch = (change: Partial<LocalBuild>) => current && set({ ...current, ...change });

export function useLocalBuild(): LocalBuild | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

/** Forgets a finished build (the panel's "Dismiss"). */
export const dismissLocalBuild = () => current && current.phase !== "building" && current.phase !== "preparing" && set(null);

/** Whether this computer can build: the desktop app, with Flutter on it. */
export async function canBuildLocally(): Promise<boolean> {
  const flutter = platform().flutter;
  if (!flutter?.buildLocal) return false;
  try {
    return (await flutter.status()).found;
  } catch {
    return false;
  }
}

/** How far each step of build.rs is through, roughly. */
const STEPS: [RegExp, number, string][] = [
  [/^Adding the .* platform/, 0.15, "Adding the platform"],
  [/^Adding your icon/, 0.3, "Adding your icon, name and signing"],
  [/^Getting packages/, 0.4, "Getting packages"],
  [/^Building the/, 0.55, "Building"],
  [/^Done:/, 1, "Done"],
];

/**
 * Starts a build on this computer: upskale-backend compiles it and gives its
 * source's link, which is fetched, unpacked and handed to the desktop. Ends
 * by telling upskale-backend how it went, then [onEnd].
 */
export async function startLocalBuild(
  businessId: string,
  req: CreateStorefrontBuildRequest & { platform: "web" | "android" },
  onEnd?: (build: StorefrontBuild) => void,
): Promise<void> {
  const flutter = platform().flutter;
  if (!flutter?.buildLocal) throw new Error("Builds on this computer need the desktop app.");
  if (current && (current.phase === "preparing" || current.phase === "building")) throw new Error("A build is already running here.");
  set({ buildId: "", platform: req.platform, phase: "preparing", step: "Compiling your app", progress: 0.03, lines: [], startedAt: Date.now() });
  let buildId = "";
  try {
    const { build, source_url } = await api.createLocalStorefrontBuild(businessId, req);
    buildId = build.id;
    patch({ buildId, step: "Fetching the project", progress: 0.08 });
    const response = await fetch(source_url);
    if (!response.ok) throw new Error("The project couldn't be fetched.");
    const files = (await untarGz(await response.arrayBuffer())).map((file) => ({ path: file.path, data: toBase64(file.data) }));
    const run = "build-" + buildId;
    let offLog: (() => void) | undefined;
    let offExit: (() => void) | undefined;
    const stop = () => {
      offLog?.();
      offExit?.();
    };
    offLog = await flutter.onLog((log) => {
      if (log.projectId !== run || !current) return;
      const step = STEPS.find(([pattern]) => pattern.test(log.line));
      // The build itself creeps on while it prints, short of done.
      const progress = step ? step[1] : current.progress >= 0.55 ? Math.min(0.95, current.progress + 0.004) : current.progress;
      patch({ lines: [...current.lines, log.line].slice(-400), progress, ...(step ? { step: step[2] } : {}) });
    });
    offExit = await flutter.onExit((exit) => {
      if (exit.projectId !== run) return;
      stop();
      const ok = exit.code === 0;
      const last = current?.lines.filter((line) => line.trim()).slice(-3).join("\n");
      patch({ phase: ok ? "succeeded" : "failed", progress: ok ? 1 : current?.progress ?? 0, step: ok ? "Done" : "Failed", error: ok ? undefined : last });
      void api.finishLocalStorefrontBuild(buildId, ok, ok ? undefined : last).then(onEnd, () => {});
    });
    patch({ phase: "building", step: "Starting Flutter", progress: 0.1 });
    const folder = await flutter.buildLocal(buildId, req.platform, req.app_name, files);
    patch({ folder });
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : String(failure);
    patch({ phase: "failed", step: "Failed", error: message });
    if (buildId) void api.finishLocalStorefrontBuild(buildId, false, message).then(onEnd, () => {});
    throw failure;
  }
}
