import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../../../../api/client";
import type { StudioCompileRequest, StudioCompileResult } from "../../../../api/types";
import { builtProject } from "../../../../lib/studio/packages";
import { compileDartProject } from "../../../../lib/studio/dartCompiler";
import { flutterProjectFiles, packageName } from "../../../../lib/studio/flutterProject";
import { zipArchive } from "../../../../lib/studio/dartArchive";
import type { StudioProject } from "../../../../lib/studio/types";
import type { FlutterBuild } from "../../../../components/studio/useFlutterBuild";
import { serverCompileEnabled } from "../../../constants/studio/use-flutter-build/index";

export function compileRequest(given: StudioProject): StudioCompileRequest["project"] {
  // With its Duet packages' components beside its own (packages.ts).
  const project = builtProject(given).project;
  return {
    name: project.name,
    description: project.description,
    source: project.source,
    pages: project.pages,
    shellSource: project.shellSource,
    entryPageId: project.entryPageId,
    componentSources: project.componentSources,
    libSource: project.libSource,
    language: project.language,
    dartProject: project.dartProject,
    config: project.config,
  };
}

export function fromServer(result: StudioCompileResult): FlutterBuild {
  return {
    success: result.success,
    files: result.files.map((file) => ({ path: file.name, source: file.content })),
    diagnostics: result.diagnostics,
    documents: result.documents.map((doc) => ({ ...doc, path: doc.name })),
    archiveName: result.archiveName,
  };
}

/** The in-browser compiler, as before the server one. */
export function browserBuild(given: StudioProject, apiUrl?: string): FlutterBuild {
  const project = builtProject(given).project;
  const result = compileDartProject(project);
  return {
    success: result.success,
    files: flutterProjectFiles(result, { ...project, apiUrl }),
    diagnostics: result.diagnostics,
    documents: result.documents,
    archiveName: packageName(project.name),
  };
}

/** The value after it has stopped changing for `delay` ms. */
export function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/**
 * The Flutter build of a project for the code view: compiled on the server
 * once edits settle, from the server's cache when unchanged, and in the
 * browser if the server can't answer — saying so.
 */
export function useFlutterBuild(project: StudioProject) {
  const request = useMemo(
    () => JSON.stringify(compileRequest(project)),
    [project.name, project.description, project.source, project.pages,
      project.shellSource, project.entryPageId, project.componentSources, project.packages, project.libSource, project.config],
  );
  const settled = useSettled(request, 400);
  const query = useQuery({
    queryKey: ["studio-compile", settled],
    queryFn: () => api.studioCompile({ project: JSON.parse(settled) }).then(fromServer),
    enabled: serverCompileEnabled,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
    placeholderData: (previous) => previous,
  });
  const fallback = useMemo(() => {
    if (serverCompileEnabled && !query.isError) return undefined;
    try {
      return browserBuild(project);
    } catch {
      return undefined;
    }
  }, [query.isError, request]);
  const build = query.data && !query.isError ? query.data : fallback;
  return {
    build,
    loading: serverCompileEnabled && !build && query.isFetching,
    /** Why the browser compiler is showing this, when the server couldn't. */
    notice: query.isError
      ? "Compiled in your browser: " +
        (query.error instanceof ApiError ? query.error.message : "the compile server could not be reached.")
      : undefined,
    failed: !build && !query.isFetching,
  };
}

/**
 * The project as a ZIP, compiled for the chosen instance: on the server (the
 * control plane resolves the instance's address), or in the browser with the
 * address the picker already has when the server can't answer.
 */
/**
 * The whole Flutter project, compiled for `instance` (or sample data): by the
 * server, or in the browser when it can't answer. What the download zips and
 * what "Run on this computer" writes.
 */
export async function flutterProject(
  project: StudioProject,
  instance?: { id: string; url: string },
): Promise<{ build: FlutterBuild; viaBrowser: boolean }> {
  if (serverCompileEnabled) {
    try {
      return { build: fromServer(await api.studioCompile({ project: compileRequest(project), instanceId: instance?.id })), viaBrowser: false };
    } catch (error) {
      // A request the server refused on its merits (too large, invalid,
      // over the rate limit) says why; anything else falls back.
      if (error instanceof ApiError && [413, 422, 429].includes(error.status)) throw error;
    }
  }
  return { build: browserBuild(project, instance?.url), viaBrowser: true };
}

export async function flutterArchive(
  project: StudioProject,
  instance?: { id: string; url: string },
): Promise<{ fileName: string; bytes: Uint8Array; count: number; viaBrowser: boolean }> {
  const { build, viaBrowser } = await flutterProject(project, instance);
  if (!build.success) throw new Error("Fix source issues before downloading the Flutter project.");
  return {
    fileName: build.archiveName + ".zip",
    count: build.files.length,
    bytes: zipArchive(build.files.map((file) => ({ path: build.archiveName + "/" + file.path, source: file.source }))),
    viaBrowser,
  };
}
