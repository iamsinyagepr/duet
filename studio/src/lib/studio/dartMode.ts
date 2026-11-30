/**
 * Dart mode: a project converted, once and for good, from Duet to the
 * Flutter project its Duet compiles to. From then on its Dart is its own: a
 * build or a run on a device takes those files exactly as they are, and adds
 * only lib/upskale_config.dart (the instance it talks to), which its
 * main.dart reads and Studio writes afresh each time. There's no way back to
 * Duet: Studio keeps the Duet as it was, as a revision, before converting.
 *
 * upskale-backend's internal/studio/dartmode.go builds it; the paths and
 * limits here are the same as there.
 */
import { compileDartProject } from "./dartCompiler";
import { flutterProjectFiles } from "./flutterProject";
import type { StudioAppFiles } from "./types";

export {
  DART_CONFIG_PATH,
  DART_PROJECT_PATH,
  MAX_DART_PROJECT_BYTES,
  MAX_DART_PROJECT_FILE_BYTES,
  MAX_DART_PROJECT_FILES,
  dartProjectProblem,
} from "./dartComponents";
import { dartProjectProblem } from "./dartComponents";

/** Whether a project has been converted to Dart (for good). */
export function isDartProject(project: StudioAppFiles): boolean {
  return project.language === "dart";
}

// What the compile is given, to find again in main.dart and point at the config.
const API_PLACEHOLDER = "https://upskale-config.invalid";
const STORE_PLACEHOLDER = "upskale-config-store";

/**
 * The Flutter project a Duet project becomes when it's converted: every
 * file the compiler makes, its main.dart reading the instance from
 * lib/upskale_config.dart. Throws, with why, when the Duet doesn't compile:
 * a project is converted only as it builds.
 */
export function dartProjectFrom(project: StudioAppFiles & { name: string; description?: string; source: string }): Record<string, string> {
  const compiled = compileDartProject(project);
  if (!compiled.success) {
    const first = compiled.diagnostics.find((issue) => issue.severity === "error");
    throw new Error(`Fix the project first: it has to build to be converted.${first ? ` ${first.message}` : ""}`);
  }
  const files = flutterProjectFiles(compiled, { ...project, apiUrl: API_PLACEHOLDER, storeId: STORE_PLACEHOLDER });
  const out: Record<string, string> = {};
  for (const file of files) out[file.path] = file.source;
  const main = out["lib/main.dart"];
  if (!main?.includes(JSON.stringify(API_PLACEHOLDER))) throw new Error("The app's lib/main.dart isn't one Studio can convert.");
  out["lib/main.dart"] = main
    .replace(`apiBaseUrl: ${JSON.stringify(API_PLACEHOLDER)}`, "apiBaseUrl: upskaleApiUrl")
    .replace(`storeId: ${JSON.stringify(STORE_PLACEHOLDER)}`, "storeId: upskaleStoreId")
    // Pages' imports (their Data settings) ask the same instance.
    .replace(`studioApiUrl = ${JSON.stringify(API_PLACEHOLDER)};`, "studioApiUrl = upskaleApiUrl;")
    .replace("import 'studio_generated.dart';", "import 'studio_generated.dart';\n// The instance it talks to: written by Studio on every build and run.\nimport 'upskale_config.dart';");
  const problem = dartProjectProblem(out);
  if (problem) throw new Error(problem);
  return out;
}
