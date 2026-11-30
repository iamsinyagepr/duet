// Synced from Upskale Studio (upskaleapp/src/console/functions/studio/claude-core/index.ts). Edit it there, then npm run sync.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { chatReducer, MAX_ITEMS, type ChatState, type UsageLimits } from "../../../../lib/studio/claudeChat";
import { DEFAULT_MODEL, knownModel } from "../../../../lib/studio/claudeModels";
import { platform, storage } from "../../../../platform";
import type { ClaudeTurnOptions } from "../../../../platform/types";
import type { StudioFocus } from "../../../../lib/studio/claudeWorkspace";

/*
 * What every Claude session shares (Studio's projects, the console, duet
 * dev's editor): Claude Code on this computer, the mode, effort and model,
 * and the conversation, remembered under its session id. Each session adds
 * how it sends a message (useClaudeMode for a Studio project).
 */

/** The mode, effort and model last chosen, for every project. */
const OPTIONS_KEY = "upskale.claude-options";
const DEFAULT_OPTIONS: ClaudeTurnOptions = { mode: "edit", effort: "medium", model: DEFAULT_MODEL };

function rememberedOptions(): ClaudeTurnOptions {
  try {
    const saved = JSON.parse(storage.get(OPTIONS_KEY) ?? "null");
    return {
      mode: saved?.mode === "plan" ? "plan" : "edit",
      effort: ["low", "medium", "high", "max"].includes(saved?.effort) ? saved.effort : DEFAULT_OPTIONS.effort,
      model: knownModel(saved?.model),
    };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

/** The Claude plan's limits, last seen: the same for every session, so shown before the next reply. */
const LIMITS_KEY = "upskale.claude-limits";

function rememberedLimits(): UsageLimits | undefined {
  try {
    const saved = JSON.parse(storage.get(LIMITS_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return undefined;
    // A window that has reset since says nothing about now.
    const now = Date.now() / 1000;
    const current = (window?: { used?: unknown; resetsAt?: unknown }) =>
      window && typeof window.used === "number" && (typeof window.resetsAt !== "number" || window.resetsAt > now) ? (window as UsageLimits["session"]) : undefined;
    const limits = { session: current(saved.session), week: current(saved.week) };
    return limits.session || limits.week ? limits : undefined;
  } catch {
    return undefined;
  }
}

/** Where a project's conversation is remembered, so it carries on next time. */
const conversationKey = (projectId: string) => `upskale.claude-conversation:${projectId}`;

function remembered(projectId: string): Pick<ChatState, "items" | "conversationId"> | undefined {
  try {
    const saved = JSON.parse(storage.get(conversationKey(projectId)) ?? "null");
    return saved && Array.isArray(saved.items) ? saved : undefined;
  } catch {
    return undefined;
  }
}

export interface ClaudeSetup {
  checked: boolean;
  claude: string | null;
  node: string | null;
  /** null: can't be told from here (a Mac keeps it in the Keychain). */
  signedIn: boolean | null;
  /** What's being installed, and its latest output. */
  installing?: "claude" | "node";
  log: string[];
  error?: string;
}

/**
 * What every Claude session in the app shares (Studio's projects, the
 * console): Claude Code and Node on this computer, installing them and
 * signing in, the mode, effort and model, and the conversation, remembered
 * under its session id.
 */
export function useClaudeCore(sessionId: string) {
  const claude = platform().claude;
  const [chat, send] = useReducer(chatReducer, undefined, () => {
    const limits = rememberedLimits();
    return { items: [], running: false, ...remembered(sessionId), ...(limits ? { limits } : {}) };
  });
  useEffect(() => {
    if (!chat.limits) return;
    try {
      storage.set(LIMITS_KEY, JSON.stringify(chat.limits));
    } catch {
      // Shown for this visit only.
    }
  }, [chat.limits]);
  const [setup, setSetup] = useState<ClaudeSetup>({ checked: false, claude: null, node: null, signedIn: null, log: [] });
  const [options, setOptionsState] = useState<ClaudeTurnOptions>(rememberedOptions);
  const setOptions = useCallback((patch: Partial<ClaudeTurnOptions>) => {
    setOptionsState((current) => {
      const next = { ...current, ...patch };
      try {
        storage.set(OPTIONS_KEY, JSON.stringify(next));
      } catch {
        // Kept for this visit only.
      }
      return next;
    });
  }, []);
  const conversation = useRef(chat.conversationId);
  conversation.current = chat.conversationId;

  // Remember the conversation (not while a reply is still coming).
  useEffect(() => {
    if (chat.running) return;
    try {
      storage.set(conversationKey(sessionId), JSON.stringify({ items: chat.items.slice(-MAX_ITEMS), conversationId: chat.conversationId }));
    } catch {
      // Kept for this visit only.
    }
  }, [chat.items, chat.conversationId, chat.running, sessionId]);

  const check = useCallback(async () => {
    if (!claude) return;
    const found = await claude.status().catch(() => ({ claude: null, node: null, signedIn: null }));
    setSetup((current) => ({ ...current, checked: true, ...found }));
  }, [claude]);
  useEffect(() => void check(), [check]);
  // Back from signing in (or installing by hand) in another window.
  useEffect(() => {
    const again = () => void check();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [check]);

  /** Installs Claude Code or Node.js with one click; its output shows as it goes. */
  const install = useCallback(
    async (step: "claude" | "node") => {
      if (!claude) return;
      setSetup((current) => ({ ...current, installing: step, log: [], error: undefined }));
      try {
        await claude.setup(step);
      } catch (error) {
        setSetup((current) => ({ ...current, installing: undefined, error: error instanceof Error ? error.message : String(error) }));
      }
    },
    [claude],
  );

  const signIn = useCallback(async () => {
    if (!claude) return;
    try {
      await claude.signIn();
    } catch (error) {
      setSetup((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }));
    }
  }, [claude]);

  useEffect(() => {
    if (!claude) return;
    const offs: Array<() => void> = [];
    let cancelled = false;
    const keep = (off: () => void) => (cancelled ? off() : offs.push(off));
    void claude
      .onSetupLog(({ line }) => setSetup((current) => ({ ...current, log: [...current.log, line].slice(-6) })))
      .then(keep);
    void claude
      .onSetupEnd(({ step, code }) => {
        setSetup((current) => ({
          ...current,
          installing: undefined,
          error: code === 0 ? undefined : `Installing ${step === "claude" ? "Claude Code" : "Node.js"} didn't finish (exit code ${code}).`,
        }));
        void check();
      })
      .then(keep);
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, [claude, check]);

  return { claude, chat, send, setup, check, install, signIn, options, setOptions, conversation };
}

/** How a Studio project's messages remember: carrying the conversation on, or the change log. The console has none. */
export interface ClaudeMemory {
  carryOn: boolean;
  setCarryOn: (on: boolean) => void;
  /** Messages in the change log. */
  changes: number;
}

/** A session as ClaudePanel shows it: useClaudeMode's for a Studio project, duet dev's own. */
export interface ClaudeMode {
  available: boolean;
  setup: ClaudeSetup;
  recheck: () => Promise<void>;
  install: (step: "claude" | "node") => Promise<void>;
  signIn: () => Promise<void>;
  chat: ChatState;
  /** Files Claude has changed in this session. */
  edits: number;
  options: ClaudeTurnOptions;
  setOptions: (patch: Partial<ClaudeTurnOptions>) => void;
  ask: (text: string, override?: Partial<ClaudeTurnOptions>, carry?: boolean, again?: boolean) => Promise<void>;
  approvePlan: () => void;
  cancel: () => void;
  /** "Prompt at…": a message about one place (Studio projects), to foreman when installed, else this session. */
  promptAt?: (text: string, at: StudioFocus) => Promise<"foreman" | "claude">;
  newConversation: () => void;
  openTerminal: () => Promise<void>;
  end: () => Promise<void>;
  memory: ClaudeMemory | undefined;
}
