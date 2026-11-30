import { type FlutterRunPhase } from "../../../../lib/studio/flutterRuns";

/**
 * "Run on this computer" in the editor (desktop only): the device and Run in
 * the editor's toolbar (EditorRunControls), the data, devices and output in
 * its output panel's Run tab (FlutterRunOutput). While the app runs, the
 * editor's changes reach it as they're made (StudioWorkspace's live reload).
 */

export const DEVICE_NAMES: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  chrome: "Chrome",
  "web-server": "Web server",
};

export const PHASE_TEXT: Record<FlutterRunPhase, string> = {
  idle: "Not running.",
  starting: "Preparing the project…",
  packages: "Getting packages…",
  building: "Building and launching. The first build takes a few minutes.",
  ready: "Running. Your changes reach the app as you edit.",
  ended: "Stopped.",
};
