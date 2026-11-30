/** Where a "Run on this computer" run has got to (flutterRuns.ts). No imports, for the tests. */
export type FlutterRunPhase =
  /** Nothing run yet in this window. */
  | "idle"
  /** Compiling and writing the project. */
  | "starting"
  /** `flutter pub get`. */
  | "packages"
  /** `flutter run`, building and launching. */
  | "building"
  /** Launched: hot reload and restart work now. */
  | "ready"
  | "ended";

/** What a line says about where the run has got to. */
export function phaseAfter(phase: FlutterRunPhase, log: { stream: "out" | "err" | "info"; line: string }): FlutterRunPhase {
  if (phase === "ended") return phase;
  if (log.stream === "info" && log.line.startsWith("Getting packages")) return "packages";
  if (log.stream === "info" && log.line.startsWith("Running on")) return "building";
  // flutter run prints its key commands once the app is up.
  if (log.stream === "out" && /Flutter run key commands|To hot reload changes/.test(log.line)) return "ready";
  return phase;
}
