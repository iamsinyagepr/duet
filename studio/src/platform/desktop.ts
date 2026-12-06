import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";

import { LocalStudioRepository } from "../lib/studio/localRepository";
import { DesktopStudioRepository, sqliteStorage, type WebviewStorage } from "./desktopStore";
import { keychainSecrets, memorySecrets, type Invoke } from "./keychain";
import { appCommandFor } from "./menuModel";
import type { ClaudeFile, ClaudeStreamEvent, FlutterExit, FlutterLog, FolderFile, FolderRef, GitStatus, Platform } from "./types";
import { createWebPlatform } from "./web";

/**
 * The desktop shell (src-tauri). Remembered UI and Studio's projects live in
 * the app's own SQLite database (desktopStore.ts), credentials in the OS
 * keychain (keychain.ts), files go through native open/save dialogs, and
 * links leave for the system browser.
 */
export async function createDesktopPlatform(invoke: Invoke = tauriInvoke): Promise<Platform> {
  const web = createWebPlatform();
  const webview: WebviewStorage = { ...web.storage, keys: () => webviewKeys() };
  // A detached Studio preview holds no credentials (S06): the keychain
  // refuses it, so it gets an empty store of its own instead of asking.
  const preview = getCurrentWindow().label.startsWith("studio-preview-");
  const [secrets, storage] = await Promise.all([
    preview ? memorySecrets() : keychainSecrets(invoke, web.storage),
    sqliteStorage(invoke, webview),
  ]);
  sendLinksOutToTheBrowser();

  // Every window keeps the keychain and the database in memory; a change made
  // in one reaches the others (the Rust side broadcasts each write).
  // The app's own keys (New window, Close window, Quit, Full screen): see appCommandFor.
  window.addEventListener(
    "keydown",
    (event) => {
      const command = appCommandFor(event);
      if (!command) return;
      event.preventDefault();
      event.stopPropagation();
      void invoke<void>("menu_run", { id: command }).catch((error) => console.error("menu", error));
    },
    true,
  );

  await Promise.all([
    listen<{ key: string; value: string | null }>("secret-changed", ({ payload }) => secrets.receive(payload.key, payload.value)),
    listen<{ key: string; value: string | null }>("store-changed", ({ payload }) => storage.receive(payload.key, payload.value)),
  ]);

  return {
    ...web,
    kind: "desktop",
    secrets,
    storage,
    runsBackgroundWork: getCurrentWindow().label === "main",
    async notify(title, body) {
      await invoke<void>("notify", { title, body });
    },
    updates: {
      ready: () => invoke<string | null>("update_ready"),
      onReady: (callback) => listen<string>("desktop-update-ready", (event) => callback(event.payload)),
      apply: () => invoke<void>("update_apply"),
    },
    async openWindow(key, path, { title, width, height }) {
      await invoke<void>("window_open", { key, path, title, width, height });
    },
    async closeWindow(key) {
      await invoke<void>("window_close", { key });
    },
    // The app's own windows (main, w-<n>) draw their title bar in the page
    // (capabilities/window-frame.json grants these to them).
    windowFrame: getCurrentWindow().label.startsWith("studio-preview-")
      ? undefined
      : {
          startMoving: () => getCurrentWindow().startDragging(),
          minimize: () => getCurrentWindow().minimize(),
          toggleMaximize: () => getCurrentWindow().toggleMaximize(),
          isMaximized: () => getCurrentWindow().isMaximized(),
          async onMaximizedChange(callback) {
            const window = getCurrentWindow();
            return window.onResized(async () => callback(await window.isMaximized()));
          },
          run: (command) => invoke<void>("menu_run", { id: command }),
        },
    // Only the frameless windows (Studio's detached preview and output panel)
    // may move and size themselves: capabilities/preview.json and
    // panel-window.json grant these to studio-preview-* and studio-panel-*.
    windowControls: /^studio-(preview|panel)-/.test(getCurrentWindow().label)
      ? {
          startMoving: () => getCurrentWindow().startDragging(),
          // Not the OS resize loop (startResizeDragging): it does nothing for
          // a frameless window on Windows. The corner sets the size itself.
          resizeTo: (width, height) => getCurrentWindow().setSize(new LogicalSize(width, height)),
          minimize: () => getCurrentWindow().minimize(),
          toggleMaximize: () => getCurrentWindow().toggleMaximize(),
        }
      : undefined,
    // Project folders: a path on this computer, read and written by the app
    // (src-tauri/src/folders.rs), only a project's own files.
    folders: {
      available: true,
      pick: async () => {
        const path = await invoke<string | null>("folder_pick");
        return path ? folderRef(path) : null;
      },
      read: (folder) => invoke<FolderFile[]>("folder_read", { path: folder.id }),
      write: (folder, write, remove) => invoke<void>("folder_write", { path: folder.id, files: write, remove }),
      grant: async () => true,
      granted: async () => true,
      // `duet studio <dir>` (src-tauri/src/folders.rs): the folder Studio started on, or was started on again.
      launched: async () => {
        const path = await invoke<string | null>("folder_launched");
        return path ? folderRef(path) : null;
      },
      onLaunched: (open) => {
        const stop = listen<string>("folder-launched", (event) => open(folderRef(event.payload)));
        return () => void stop.then((unlisten) => unlisten());
      },
    },
    // The person's own git (src-tauri/src/git.rs): their credential helper or SSH keys authenticate.
    git: {
      available: () => invoke<boolean>("git_available"),
      status: (folder) => invoke<GitStatus>("git_status", { path: folder }),
      diff: (folder, file) => invoke<string>("git_diff", { path: folder, file }),
      init: (folder) => invoke<void>("git_init", { path: folder }),
      setRemote: (folder, url) => invoke<void>("git_set_remote", { path: folder, url }),
      commit: (folder, message, paths) => invoke<string>("git_commit", { path: folder, message, paths }),
      push: (folder) => invoke<string>("git_push", { path: folder }),
      pull: (folder) => invoke<string>("git_pull", { path: folder }),
    },
    // Studio's editor windows run Flutter projects; its preview windows don't
    // (flutter.rs refuses them too).
    flutter: getCurrentWindow().label.startsWith("studio-preview-")
      ? undefined
      : {
          status: () => invoke("flutter_status"),
          findDevices: () => invoke("flutter_devices"),
          run: (projectId, files, device) => invoke<string>("flutter_run", { projectId, files, device }),
          write: (projectId, files) => invoke<void>("flutter_write", { projectId, files }),
          buildLocal: (buildId, platform, appName, files) => invoke<string>("storefront_build_local", { buildId, platform, appName, files }),
          input: (projectId, key) => invoke<void>("flutter_input", { projectId, key }),
          stop: (projectId) => invoke<void>("flutter_stop", { projectId }),
          openFolder: (projectId) => invoke<void>("flutter_open_folder", { projectId }),
          onLog: (callback) => listen<FlutterLog>("flutter-log", ({ payload }) => callback(payload)),
          onExit: (callback) => listen<FlutterExit>("flutter-exit", ({ payload }) => callback(payload)),
        },
    claude: getCurrentWindow().label.startsWith("studio-preview-")
      ? undefined
      : {
          status: () => invoke("claude_status"),
          setup: (step) => invoke<void>("claude_setup", { step }),
          signIn: () => invoke<void>("claude_sign_in"),
          onSetupLog: (callback) => listen<{ step: string; line: string }>("claude-setup-log", ({ payload }) => callback(payload)),
          onSetupEnd: (callback) =>
            listen<{ step: string; code: number | null }>("claude-setup-end", ({ payload }) => callback(payload)),
          prepare: (projectId, files, context, reference, settings) =>
            invoke<string>("claude_prepare", { projectId, files, context, reference, settings }),
          send: (projectId, message, options, resume, quick) =>
            invoke<void>("claude_send", { projectId, message, resume: resume ?? null, mode: options.mode, effort: options.effort, model: options.model, quick: quick ?? null }),
          cancel: (projectId) => invoke<void>("claude_cancel", { projectId }),
          openTerminal: (projectId, title) => invoke<void>("claude_open_terminal", { projectId, title }),
          close: (projectId) => invoke<void>("claude_close", { projectId }),
          onFiles: (callback) =>
            listen<{ projectId: string; files: ClaudeFile[] }>("claude-files", ({ payload }) => callback(payload)),
          onEvent: (callback) =>
            listen<{ projectId: string; event: ClaudeStreamEvent }>("claude-event", ({ payload }) => callback(payload)),
          onTurnEnd: (callback) =>
            listen<{ projectId: string; code: number | null }>("claude-turn-end", ({ payload }) => callback(payload)),
          consolePrepare: (context, tools, skills) => invoke<string>("console_claude_prepare", { context, tools, skills }),
          onToolCall: (callback) =>
            listen<{ callId: string; name: string; input: unknown }>("console-tool-call", ({ payload }) => callback(payload)),
          toolResult: (callId, ok, content) => invoke<void>("console_tool_result", { callId, ok, content }),
          onStudioToolCall: (callback) =>
            listen<{ callId: string; name: string; input: Record<string, unknown> }>("studio-tool-call", ({ payload }) => callback(payload)),
          studioToolResult: (callId, ok, content) => invoke<void>("studio_tool_result", { callId, ok, content }),
          foremanStatus: () => invoke<string | null>("foreman_status"),
          foremanSend: (projectId, title, prompt) => invoke<void>("foreman_send", { projectId, title, prompt }),
          consoleAttach: (name, data) => invoke<string>("console_claude_attach", { name, data }),
          consoleReadAttachment: (path) => invoke<string>("console_claude_read_attachment", { path }),
          consoleClearAttachments: () => invoke<void>("console_claude_clear_attachments"),
        },
    studioRepository: (accountId) => new DesktopStudioRepository(invoke, accountId, new LocalStudioRepository(accountId)),
    async openExternal(url) {
      await openUrl(url);
    },
    async pickFile(accept) {
      const picked = await invoke<{ name: string; mime: string; data: string } | null>("file_pick", { accept });
      return picked ? new File([fromBase64(picked.data)], picked.name, { type: picked.mime }) : null;
    },
    async saveFile(name, data) {
      await invoke<boolean>("file_save", { name, data: await toBase64(data) });
    },
  };
}

function webviewKeys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(
      (key): key is string => key !== null,
    );
  } catch {
    return [];
  }
}

function fromBase64(data: string): Uint8Array<ArrayBuffer> {
  const text = atob(data);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
  return bytes;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * A link that leaves the console (another site, the docs, a storefront, or
 * anything marked to open in a new tab) opens in the system browser. The
 * window itself only ever shows the console.
 */
function sendLinksOutToTheBrowser() {
  document.addEventListener(
    "click",
    (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      const outside = url.origin !== location.origin || link.target === "_blank";
      if (!outside || !/^(https?|mailto):$/.test(url.protocol)) return;
      event.preventDefault();
      void openUrl(url.href).catch((error) => console.error("could not open", url.href, error));
    },
    true,
  );
}

/** A folder on this computer, named as the editor shows it: its last part. */
function folderRef(path: string): FolderRef {
  return { id: path, name: path.split(/[\\/]/).filter(Boolean).pop() ?? path };
}
