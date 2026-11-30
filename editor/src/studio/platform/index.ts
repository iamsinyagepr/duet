// duet dev's stand-in for Studio's platform layer (upskaleapp/src/platform):
// the editors remember UI choices (a collapsed section, a last tab) in the
// browser's storage (blocked or full storage is never an error), and Claude
// is the person's own Claude Code, which duet dev runs in the project's
// folder (cmd/duet/claude.go) as Studio's desktop app does.
import { claudeEvents, claudePost, claudePrepare, claudeSend, claudeStatus } from "../../host/channel";
import type { ClaudeSessions, ClaudeStreamEvent } from "./types";
export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

const prefix = "duet-editor:";

export const storage: KeyValue = {
  get(key) {
    try {
      return localStorage.getItem(prefix + key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(prefix + key, value);
    } catch {
      /* not remembered */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(prefix + key);
    } catch {
      /* nothing to forget */
    }
  },
};

export function isDesktop(): boolean {
  return false;
}

// --- Claude --------------------------------------------------------------------------

type Listener<T> = (value: T) => void;
const eventListeners = new Set<Listener<{ projectId: string; event: ClaudeStreamEvent }>>();
const endListeners = new Set<Listener<{ projectId: string; code: number | null }>>();
let stream: (() => void) | null = null;

/** One stream from duet dev for every listener, opened with the first. */
function listen() {
  stream ??= claudeEvents(
    (event) => eventListeners.forEach((listener) => listener({ projectId: "duet", event: event as unknown as ClaudeStreamEvent })),
    (code) => endListeners.forEach((listener) => listener({ projectId: "duet", code })),
  );
}

function adding<T>(set: Set<Listener<T>>, callback: Listener<T>): Promise<() => void> {
  set.add(callback);
  listen();
  return Promise.resolve(() => void set.delete(callback));
}

const none = () => Promise.resolve(() => {});

const claude: ClaudeSessions = {
  status: () => claudeStatus(),
  setup: () => Promise.reject(new Error("Install Claude Code from claude.com/code, then come back to this page.")),
  signIn: () => claudePost("sign-in"),
  onSetupLog: none,
  onSetupEnd: none,
  // duetClaude.ts writes duet's own CLAUDE.md and reference pages.
  prepare: (_projectId, _files, context, reference, settings) => claudePrepare(context, reference, settings),
  send: (_projectId, message, options, resume) => claudeSend(message, options, resume),
  cancel: () => claudePost("cancel"),
  openTerminal: () => claudePost("terminal"),
  close: () => Promise.resolve(),
  // Claude saves into the project itself: duet dev rebuilds, and the editor hears it as any change.
  onFiles: none,
  onEvent: (callback) => adding(eventListeners, callback),
  onTurnEnd: (callback) => adding(endListeners, callback),
  consolePrepare: () => Promise.reject(new Error("There's no console here.")),
  onToolCall: none,
  toolResult: () => Promise.resolve(),
  // Studio's live tools and "Prompt at…" through foreman are the desktop app's:
  // here the prompt goes to this page's own Claude.
  onStudioToolCall: none,
  studioToolResult: () => Promise.resolve(),
  foremanStatus: () => Promise.resolve(null),
  foremanSend: () => Promise.reject(new Error("foreman is reached from Studio's desktop app.")),
};

/** What Studio's editors ask of the platform: Claude, and opening a link. */
export function platform(): { claude?: ClaudeSessions; openExternal(url: string): Promise<void> } {
  return {
    claude,
    openExternal: async (url) => void window.open(url, "_blank", "noopener,noreferrer"),
  };
}
