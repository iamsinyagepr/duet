import { useState, useEffect } from "react";
import { flutterStatus, type FlutterRunPhase } from "../../../../lib/studio/flutterRuns";
import type { StudioProject } from "../../../../lib/studio/types";
import { useFlutterInstances, readRemembered, rememberInstance } from "../flutter-connect-step/index";
import { flutterProject } from "../use-flutter-build/index";
import type { Status } from "../../../../components/studio/FlutterRunPanel";

export function useFlutterStatus() {
  const [status, setStatus] = useState<Status>();
  useEffect(() => {
    let current = true;
    void flutterStatus().then((value) => current && setStatus(value));
    return () => {
      current = false;
    };
  }, []);
  return status;
}

/** The instance a project's app talks to: the one last chosen, if it's still ready. */
export function useRunInstance(projectId: string) {
  const { ready } = useFlutterInstances();
  const [chosen, setChosen] = useState(() => readRemembered(projectId));
  const instance = ready.find((item) => item.instance.id === chosen)?.instance;
  return {
    ready,
    instance: instance?.url ? { id: instance.id, url: instance.url } : undefined,
    choose(id: string) {
      rememberInstance(projectId, id);
      setChosen(id);
    },
  };
}

export const active = (phase: FlutterRunPhase) => phase !== "idle" && phase !== "ended";

/** The project as Flutter builds it, for the instance chosen. */
export async function projectFiles(project: StudioProject, instance?: { id: string; url: string }) {
  const { build } = await flutterProject(project, instance);
  if (!build.success) throw new Error("Fix source issues before running the Flutter project.");
  return build.files.map((file) => ({ path: file.path, source: file.source }));
}
