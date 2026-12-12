// Synced from Duet Studio (studio/src/platform/types.ts). Edit it there, then npm run sync.
import type { StudioRepository } from "../lib/studio/repository";

/**
 * Everything the app needs from where it runs, behind one interface: the
 * browser (`web.ts`) or the desktop shell (`desktop.ts`, Tauri). Pages never
 * ask which; they call `storage`, `secrets` or `platform()` (src/platform/index.ts).
 * DESKTOP.md has the plan this is part of.
 */
export interface Platform {
  kind: "web" | "desktop";

  /**
   * Remembered UI: a period, a panel width, a pinned item. Synchronous, so a
   * component can read it in its first render. Never throws: storage blocked
   * (a private window) reads as nothing and forgets writes.
   */
  storage: KeyValue;

  /**
   * Credentials: the control-plane session and each instance's tenant token.
   * Synchronous for the same reason, and because route guards read the
   * session before anything renders. On desktop they live in the OS keychain:
   * read into memory once at startup (`ready`), written through in the
   * background.
   */
  secrets: KeyValue;

  /** Studio's project store, where the platform has its own (desktop: SQLite).
   *  Absent on the web, which uses Studio's IndexedDB repository as before. */
  studioRepository?: (accountId: string) => StudioRepository;

  /** A link out of the app: a new tab on the web, the system browser on desktop. */
  openExternal(url: string): Promise<void>;

  /** Ask for one file; null when the person cancels. */
  pickFile(accept: string[]): Promise<File | null>;

  /** Hand the person a file to keep (a download, or a native save dialog). */
  saveFile(name: string, data: Blob): Promise<void>;

  /** A notification outside the page, where the person has allowed them. */
  notify(title: string, body: string): Promise<void>;

  /**
   * Another window of the app showing `path` (an app route), under `key`: a
   * second call with the same key brings the existing one forward. Desktop:
   * a real window, closed with the window that opened it; web: a popup.
   */
  openWindow(key: string, path: string, options: { title: string; width: number; height: number }): Promise<void>;

  /** Closes the window opened under `key` (from it, or from its opener). */
  closeWindow(key: string): Promise<void>;

  /**
   * The desktop app's own title bar (src/components/DesktopTitleBar.tsx) for
   * its main and extra windows, which have no OS frame. Absent on the web and
   * in Studio's preview window (which has `windowControls`).
   */
  windowFrame?: {
    /** From a pointer-down on the header's empty space. */
    startMoving(): Promise<void>;
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    isMaximized(): Promise<boolean>;
    /** Calls back when the window is maximized or restored. Returns the unsubscribe. */
    onMaximizedChange(callback: (maximized: boolean) => void): Promise<() => void>;
    /** A menu item the app runs (New window, Quit, Documentation…): `menu_run`. */
    run(command: string): Promise<void>;
  };

  /**
   * This window's own frame, where the page draws it instead of the OS
   * (desktop: Studio's frameless, see-through preview window). Absent on the web.
   */
  windowControls?: {
    /** From a pointer-down on the page's grip: the window follows the pointer. */
    startMoving(): Promise<void>;
    /** The window's size, in CSS pixels (the page's resize corner drives it). */
    resizeTo(width: number, height: number): Promise<void>;
    minimize(): Promise<void>;
    /** Fills the screen, or back to the size it was. */
    toggleMaximize(): Promise<void>;
  };

  /**
   * The desktop app's own updates (src-tauri/src/updates.rs, Velopack): a
   * newer version downloads in the background, then waits for a restart.
   * Absent on the web, and inert in a copy that wasn't installed.
   */
  updates?: {
    /** The downloaded version waiting for a restart, if there is one. */
    ready(): Promise<string | null>;
    /** Calls back with the version once one has downloaded. Returns the unsubscribe. */
    onReady(callback: (version: string) => void): Promise<() => void>;
    /** Restarts into it. */
    apply(): Promise<void>;
  };

  /**
   * Studio's "Run on this computer" (desktop only: src-tauri/src/flutter.rs):
   * the generated Flutter project, run with the person's own Flutter SDK.
   * Absent on the web and in Studio's preview window.
   */
  flutter?: FlutterRunner;

  /** Project folders on this computer: Duet projects as the CLI keeps them (src/lib/studio/projectFolder.ts). */
  folders: ProjectFolders;

  /** The person's own git, in a project's folder (desktop only: a browser can't run git). */
  git?: GitTools;

  /**
   * Studio's "Edit with Claude" (desktop only: src-tauri/src/claude.rs): one
   * project in a folder of its own, edited by the person's Claude Code.
   * Absent on the web and in Studio's preview window.
   */
  claude?: ClaudeSessions;

  /** The page moved to `pathname` (desktop: the menu bar follows it). */
  onNavigate?(pathname: string): void;

  /** Whether this window runs background work (desktop: the main window
   *  only, so two windows never send the same notification). */
  runsBackgroundWork: boolean;
}

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** A generated file of a Flutter project: its path inside the project, and its text. */
export interface FlutterFile {
  path: string;
  source: string;
}

/** One line of a run's output. "info" is the app's own ("Getting packages…"). */
export interface FlutterLog {
  projectId: string;
  stream: "out" | "err" | "info";
  line: string;
}

/** A run's end: which step, its exit code, and whether Stop ended it. */
export interface FlutterExit {
  projectId: string;
  step: "create" | "pub get" | "run" | "build";
  code: number | null;
  stopped: boolean;
}

export interface FlutterRunner {
  /** Whether `flutter` is on PATH, and the devices it may run on here. */
  status(): Promise<{ found: boolean; executable: string | null; devices: string[] }>;
  /** Connected Android phones and running emulators (`flutter devices`); takes a few seconds. Found ones can then be run on. */
  findDevices(): Promise<{ id: string; name: string; emulator: boolean }[]>;
  /** Writes the project, then `pub get` and `run -d <device>` in the background. Returns its folder. */
  run(projectId: string, files: FlutterFile[], device: string): Promise<string>;
  /**
   * Builds a storefront on this computer (src-tauri/src/build.rs): its compiled
   * project's files (base64), the platform added, branded and signed, then
   * `flutter build`. Output through onLog under "build-<buildId>", its end
   * through onExit (step "build"). Web and Android. Returns its folder.
   */
  buildLocal?(buildId: string, platform: "web" | "android", appName: string, files: { path: string; data: string }[]): Promise<string>;
  /** Rewrites the files of a running project (for a hot reload). */
  write(projectId: string, files: FlutterFile[]): Promise<void>;
  /** `r` (hot reload) or `R` (hot restart). */
  input(projectId: string, key: "r" | "R"): Promise<void>;
  stop(projectId: string): Promise<void>;
  openFolder(projectId: string): Promise<void>;
  /** Every run's output and ends, for any project. Each returns its unsubscribe. */
  onLog(callback: (log: FlutterLog) => void): Promise<() => void>;
  onExit(callback: (exit: FlutterExit) => void): Promise<() => void>;
}

/** A file of a project's Claude session folder (src/lib/studio/claudeWorkspace.ts). */
export interface ClaudeFile {
  path: string;
  content: string;
}

export interface ClaudeSessions {
  /** Where Claude Code and Node.js are on this computer (null: not found), and whether Claude Code is signed in (null: can't tell). */
  status(): Promise<{ claude: string | null; node: string | null; signedIn: boolean | null }>;
  /** Installs "claude" (Anthropic's installer) or "node" (the system's package manager); output through onSetupLog, then onSetupEnd. */
  setup(step: "claude" | "node"): Promise<void>;
  /** Opens Claude Code in a terminal for the one-time sign-in to the person's Anthropic account. */
  signIn(): Promise<void>;
  onSetupLog(callback: (log: { step: string; line: string }) => void): Promise<() => void>;
  onSetupEnd(callback: (end: { step: string; code: number | null }) => void): Promise<() => void>;
  /** Writes the project's folder from the current draft (its files, CLAUDE.md, the tools' config), and watches it. Before every message. Returns the folder. */
  /** reference: pages written under docs/ (none now: the reference is behind Studio's lookup tool). */
  prepare(projectId: string, files: ClaudeFile[], context: string, reference: ClaudeFile[], settings: string): Promise<string>;
  /** Sends one message (`claude -p` in the folder); `resume` continues that conversation. The reply arrives through onEvent, then onTurnEnd. */
  /** quick: a quick edit's prompt (a Studio project), in place of the full session's. */
  send(projectId: string, message: string, options: ClaudeTurnOptions, resume?: string, quick?: string): Promise<void>;
  /** Stops the reply being written. */
  cancel(projectId: string): Promise<void>;
  /** The same session in a terminal window. */
  openTerminal(projectId: string, title: string): Promise<void>;
  /** Ends the session: stops watching the folder, and any reply. */
  close(projectId: string): Promise<void>;
  /** The folder's project files after each saved change, for any project. Each returns its unsubscribe. */
  onFiles(callback: (change: { projectId: string; files: ClaudeFile[] }) => void): Promise<() => void>;
  /** One line of Claude Code's stream-json output (or `{ type: "stderr", text }`). */
  onEvent(callback: (change: { projectId: string; event: ClaudeStreamEvent }) => void): Promise<() => void>;
  onTurnEnd(callback: (end: { projectId: string; code: number | null }) => void): Promise<() => void>;
  /**
   * Claude for the whole console: writes its session (CLAUDE.md, and the tools as JSON for the bundled MCP server) and
   * starts the bridge that brings each tool call here. Then `send("console", …)` as for a project.
   */
  consolePrepare(context: string, tools: string, skills: { name: string; content: string }[]): Promise<string>;
  /** A tool call from Claude, to run in the console and answer with toolResult. */
  onToolCall(callback: (call: { callId: string; name: string; input: unknown }) => void): Promise<() => void>;
  toolResult(callId: string, ok: boolean, content: string): Promise<void>;
  /**
   * A live tool call from a Studio session's MCP server (selection, select, open), for the editor that has
   * `input.project` open to answer with studioToolResult. Other editors ignore it.
   */
  onStudioToolCall(callback: (call: { callId: string; name: string; input: Record<string, unknown> }) => void): Promise<() => void>;
  studioToolResult(callId: string, ok: boolean, content: string): Promise<void>;
  /** Where foreman (Upskale's Claude Code terminal) is installed, or null. */
  foremanStatus(): Promise<string | null>;
  /**
   * Sends a prompt to foreman, in the project's prepared session folder: to a foreman already open there, or a new
   * one in a terminal. Fails when foreman isn't installed.
   */
  foremanSend(projectId: string, title: string, prompt: string): Promise<void>;
  /**
   * The console's attachments (a menu, a logo): copied into its session's
   * folder on this computer, never uploaded by attaching. Returns where Claude
   * reads it ("attachments/menu.pdf"). `data` is the file, base64.
   */
  consoleAttach?(name: string, data: string): Promise<string>;
  /** An attachment's bytes, base64, for the console to upload when Claude asks. */
  consoleReadAttachment?(path: string): Promise<string>;
  /** Empties the attachments, for a new conversation. */
  consoleClearAttachments?(): Promise<void>;
}

/** How a message runs: "edit" changes files as it goes, "plan" only proposes; effort is how long Claude may think first. */
export interface ClaudeTurnOptions {
  mode: "edit" | "plan";
  effort: "low" | "medium" | "high" | "max";
  /** A model id (lib/studio/claudeModels.ts: "claude-opus-5-5"), or "default": whatever the person has set in Claude Code. */
  model: string;
}

/** What Claude Code prints with `--output-format stream-json`, as far as Studio reads it. */
export interface ClaudeStreamEvent {
  type: string;
  subtype?: string;
  session_id?: string;
  text?: string;
  result?: string;
  is_error?: boolean;
  total_cost_usd?: number;
  duration_ms?: number;
  message?: {
    content?: Array<
      | { type: "text"; text: string }
      | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
      | { type: "tool_result"; tool_use_id: string; is_error?: boolean; content?: unknown }
      | { type: string }
    >;
  };
}

/** A project folder Studio may read and write: a path on the desktop, a folder the browser remembers. */
export interface FolderRef {
  /** The desktop's absolute path, or the browser's own id for a remembered folder handle. */
  id: string;
  /** The folder's name, to show. */
  name: string;
}

/** A file of a project folder: its path inside it ("pages/home.duet") and its text. */
export interface FolderFile {
  path: string;
  content: string;
}

export interface ProjectFolders {
  /** Whether folders can be opened here at all (a browser without folder access can't: Chrome and Edge can). */
  available: boolean;
  /** Asks the person for a folder. null: they didn't choose one. */
  pick(): Promise<FolderRef | null>;
  /** The folder's project files (duet.json, its sources and messages): nothing else is read. */
  read(folder: FolderRef): Promise<FolderFile[]>;
  /** Writes these files and removes those paths (Studio's own sources only), creating folders as needed. */
  write(folder: FolderRef, write: FolderFile[], remove: string[]): Promise<void>;
  /**
   * A browser forgets its access to a remembered folder when the page
   * reloads: asking again (it must follow a click) brings it back. true when
   * it's granted. The desktop always has access.
   */
  grant(folder: FolderRef): Promise<boolean>;
  /** Whether access is there now, without asking. */
  granted(folder: FolderRef): Promise<boolean>;
  /** The folder the app was started on (`duet studio <dir>`), once; desktop only. */
  launched?(): Promise<FolderRef | null>;
  /** Folders the app is started on again while it's open; desktop only. Returns the unsubscribe. */
  onLaunched?(open: (folder: FolderRef) => void): () => void;
}

/** One file's state in git, as `git status --porcelain` says it. */
export interface GitChange {
  path: string;
  /** "M" modified, "A" added, "D" deleted, "R" renamed, "?" not tracked yet. */
  status: "M" | "A" | "D" | "R" | "?";
}

export interface GitStatus {
  /** Whether the folder is in a git repository. */
  repo: boolean;
  branch: string | null;
  /** The remote it pushes to (origin's address), or null. */
  remote: string | null;
  /** Commits not pushed yet, and commits on the remote not pulled yet (null: no upstream). */
  ahead: number | null;
  behind: number | null;
  changes: GitChange[];
}

/** The person's own git, run in a project folder. Authentication is git's own (credential helper, SSH keys). */
export interface GitTools {
  /** Whether git is installed. */
  available(): Promise<boolean>;
  status(folder: string): Promise<GitStatus>;
  /** A file's change, as `git diff` shows it (an untracked file: its whole text). */
  diff(folder: string, path: string): Promise<string>;
  init(folder: string): Promise<void>;
  setRemote(folder: string, url: string): Promise<void>;
  /** Commits these paths (all changes when empty) with this message. */
  commit(folder: string, message: string, paths: string[]): Promise<string>;
  push(folder: string): Promise<string>;
  pull(folder: string): Promise<string>;
}
