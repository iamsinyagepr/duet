// Synced from Upskale Studio (upskaleapp/src/lib/studio/claudeChat.ts). Edit it there, then npm run sync.
/**
 * Claude mode's conversation, as Studio shows it: the person's messages,
 * Claude's replies, and what it did (read, edited, searched), built from the
 * lines Claude Code prints with `--output-format stream-json`.
 */

export interface StreamEvent {
  type: string;
  subtype?: string;
  session_id?: string;
  text?: string;
  result?: string;
  is_error?: boolean;
  message?: { content?: Array<Record<string, unknown>> };
  /** On a `result`: what the message took, every step's tokens added up. */
  usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number };
  num_turns?: number;
  /** On a `rate_limit_event`: where the person's Claude plan stands. */
  rate_limit_info?: RateLimitInfo;
}

/** Claude Code's `rate_limit_event`: the window it's about, or each window (unifiedWindows). */
interface RateLimitInfo {
  status?: string;
  rateLimitType?: string;
  /** Used, as a fraction (0.34 is 34%). */
  utilization?: number;
  /** When it resets, in seconds since 1970. */
  resetsAt?: number;
  unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number; status?: string } | undefined>;
}

/** One of the plan's limits: how much of it is used, and when it resets. */
export interface LimitWindow {
  /** 0 to 1. */
  used: number;
  /** Seconds since 1970. */
  resetsAt?: number;
  /** "allowed", "allowed_warning" (getting close) or "rejected" (reached). */
  status?: string;
}

/** The Claude plan's limits, as Claude Code's /usage shows them: the current session (5 hours) and week. */
export interface UsageLimits {
  session?: LimitWindow;
  week?: LimitWindow;
}

/** The limits after a rate_limit_event: the windows it names, the others as they were. */
export function limitsFrom(info: RateLimitInfo | undefined, current: UsageLimits = {}): UsageLimits {
  if (!info) return current;
  // A fraction, or (should a version send it so) a percentage.
  const fraction = (value: number) => Math.min(1, Math.max(0, value > 1.5 ? value / 100 : value));
  const window = (name: "five_hour" | "seven_day"): LimitWindow | undefined => {
    const own = info.unifiedWindows?.[name];
    if (own && typeof own.utilization === "number") return { used: fraction(own.utilization), resetsAt: own.resetsAt, status: own.status ?? undefined };
    if (info.rateLimitType === name && typeof info.utilization === "number")
      return { used: fraction(info.utilization), resetsAt: info.resetsAt, status: info.status };
    return undefined;
  };
  return { session: window("five_hour") ?? current.session, week: window("seven_day") ?? current.week };
}

export type ChatItem =
  /** tag: which conversation it went to, where there are several (the console's topics). */
  | { kind: "user"; text: string; tag?: string }
  | { kind: "assistant"; text: string }
  /** What Claude proposes in Plan mode (its ExitPlanMode call), to make with a click. */
  | { kind: "plan"; text: string }
  /** result: what the tool answered (the matches, the outline, why it refused), clipped. */
  | { kind: "step"; id: string; label: string; failed?: boolean; result?: string }
  /** Kept only so conversations saved before the plan's limits replaced it still load: never shown, never made. */
  | { kind: "usage" }
  /**
   * What a message took: every step sends the conversation again, so tokens
   * are all its steps' added up, cached the part Claude reread from its cache
   * (cheaper, but still counted against the plan).
   */
  | { kind: "spent"; tokens: number; cached: number; steps: number }
  | { kind: "note"; tone: "info" | "error"; text: string };

export interface ChatState {
  items: ChatItem[];
  /** Claude Code's conversation id, for `--resume`. */
  conversationId?: string;
  running: boolean;
  /** The last thing Claude Code printed that wasn't its stream, for a failed turn. */
  lastError?: string;
  /** The Claude plan's limits, from the latest rate_limit_event. */
  limits?: UsageLimits;
}

export type ChatAction =
  | { type: "user"; text: string; tag?: string }
  | { type: "event"; event: StreamEvent }
  | { type: "end"; code: number | null }
  | { type: "failed"; message: string }
  | { type: "note"; tone: "info" | "error"; text: string }
  | { type: "reset" }
  | { type: "restore"; state: Pick<ChatState, "items" | "conversationId"> }
  | { type: "limits"; limits: UsageLimits }
  /** A quick edit found the request is more: its reply (`reply`) gives way to the full session, starting now. */
  | { type: "escalate"; reply: string };

export const MAX_ITEMS = 200;
/** The most of a tool's answer a step keeps: enough to see, little to store. */
export const MAX_RESULT_CHARS = 2000;

/** A tool's answer as text: Claude Code sends a string, or a list of text parts. */
export function resultText(content: unknown): string {
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : "")).join("\n")
      : "";
  // Read's answers number their lines ("12\t..."): shown as the file reads.
  const clean = text.replace(/^ *\d+\t/gm, "").trimEnd();
  return clean.length > MAX_RESULT_CHARS ? clean.slice(0, MAX_RESULT_CHARS) + "\n…" : clean;
}

/** A tool call in words: "Edited pages/home.duet". Paths shown inside the project. */
export function stepLabel(name: string, input: Record<string, unknown> = {}): string {
  const raw = String(input.file_path ?? input.path ?? input.pattern ?? "");
  const file = /(?:pages|components)\/[^/\\]+$|[^/\\]+$/.exec(raw.replace(/\\/g, "/"))?.[0] ?? raw;
  switch (name) {
    case "Edit":
    case "MultiEdit":
      return `Edited ${file}`;
    case "Write":
      return `Wrote ${file}`;
    case "Read":
      return `Read ${file}`;
    case "Grep":
      return input.pattern ? `Searched for ${String(input.pattern)}` : "Searched the project";
    case "Glob":
      return input.pattern ? `Listed ${String(input.pattern)}` : "Listed the project's files";
    case "TodoWrite":
      return "Planned the work";
    default: {
      // Studio's structural tools: "Outlined pages/menu.duet", "Set #9 in pages/menu.duet".
      const studio = /^mcp__studio__(.+)$/.exec(name)?.[1];
      if (studio) {
        const where = String(input.file ?? "");
        const node = input.node ? `${String(input.node)} in ` : "";
        const verbs: Record<string, string> = { outline: "Outlined", insert: "Added to", replace: "Replaced", remove: "Removed", move: "Moved", set: "Set", wrap: "Wrapped" };
        return studio === "outline" ? `Outlined ${node}${where}` : `${verbs[studio] ?? studio} ${node}${where}`;
      }
      // The console's tools (mcp__upskale__list_stores): "List stores".
      const tool = /^mcp__upskale__(.+)$/.exec(name)?.[1];
      if (!tool) return name;
      const words = tool.replace(/_/g, " ");
      return words[0].toUpperCase() + words.slice(1);
    }
  }
}

const capped = (items: ChatItem[]) => items.slice(-MAX_ITEMS);

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "user":
      return {
        ...state,
        running: true,
        lastError: undefined,
        items: capped([...state.items, action.tag ? { kind: "user", text: action.text, tag: action.tag } : { kind: "user", text: action.text }]),
      };
    case "failed":
      return { ...state, running: false, items: capped([...state.items, { kind: "note", tone: "error", text: action.message }]) };
    case "note":
      return { ...state, items: capped([...state.items, { kind: "note", tone: action.tone, text: action.text }]) };
    case "reset":
      // A new conversation, the same plan: its limits stay.
      return { items: [], running: false, ...(state.limits ? { limits: state.limits } : {}) };
    case "limits":
      return { ...state, limits: action.limits };
    case "escalate": {
      let at = state.items.length - 1;
      while (at >= 0 && !(state.items[at].kind === "assistant" && (state.items[at] as { text: string }).text.includes(action.reply))) at--;
      const items = at < 0 ? state.items : [...state.items.slice(0, at), ...state.items.slice(at + 1)];
      return { ...state, running: true, lastError: undefined, items: capped([...items, { kind: "note", tone: "info", text: "More than a quick edit: the full editor is on it." }]) };
    }
    case "restore":
      return { ...state, ...action.state, running: false };
    case "end":
      if (!state.running) return state;
      return {
        ...state,
        running: false,
        items:
          action.code === 0 || action.code === null && !state.lastError
            ? state.items
            : capped([
                ...state.items,
                { kind: "note", tone: "error", text: state.lastError ?? `Claude Code stopped (exit code ${action.code}).` },
              ]),
      };
    case "event":
      return eventReducer(state, action.event);
  }
}

function eventReducer(state: ChatState, event: StreamEvent): ChatState {
  if (event.type === "stderr") return { ...state, lastError: event.text ?? state.lastError };
  if (event.type === "rate_limit_event") return { ...state, limits: limitsFrom(event.rate_limit_info, state.limits) };
  if (event.type === "system" && event.subtype === "init")
    return { ...state, conversationId: event.session_id ?? state.conversationId };
  if (event.type === "result") {
    const ok = !event.is_error && (event.subtype === undefined || event.subtype === "success");
    const problem: ChatItem | undefined = ok
      ? undefined
      : {
          kind: "note",
          tone: "error",
          text:
            event.subtype === "error_max_turns"
              ? "Claude stopped at its step limit for one message. Say \"carry on\" to continue, or ask for a smaller change."
              : event.result || "Claude couldn't finish that.",
        };
    const usage = event.usage;
    const cached = usage?.cache_read_input_tokens ?? 0;
    const tokens = usage ? (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + cached + (usage.output_tokens ?? 0) : 0;
    const spent: ChatItem[] = tokens ? [{ kind: "spent", tokens, cached, steps: event.num_turns ?? 0 }] : [];
    return {
      ...state,
      conversationId: event.session_id ?? state.conversationId,
      lastError: ok ? undefined : state.lastError,
      items: problem || spent.length ? capped([...state.items, ...(problem ? [problem] : []), ...spent]) : state.items,
    };
  }
  const content = event.message?.content ?? [];
  if (event.type === "assistant") {
    const items = [...state.items];
    for (const part of content) {
      if (part.type === "text" && typeof part.text === "string" && part.text.trim())
        items.push({ kind: "assistant", text: part.text });
      if (part.type === "tool_use" && part.name === "ExitPlanMode") {
        const plan = (part.input as { plan?: unknown } | undefined)?.plan;
        if (typeof plan === "string" && plan.trim()) items.push({ kind: "plan", text: plan });
      } else if (part.type === "tool_use")
        items.push({ kind: "step", id: String(part.id), label: stepLabel(String(part.name), part.input as Record<string, unknown>) });
    }
    return { ...state, items: capped(items) };
  }
  if (event.type === "user") {
    // Each tool's answer goes on its step: what Claude got back, and whether it failed.
    const answers = new Map(
      content
        .filter((part) => part.type === "tool_result")
        .map((part) => [String(part.tool_use_id), { failed: Boolean(part.is_error), result: resultText(part.content) }]),
    );
    if (!answers.size) return state;
    return {
      ...state,
      items: state.items.map((item) => {
        const answer = item.kind === "step" ? answers.get(item.id) : undefined;
        if (!answer || item.kind !== "step") return item;
        return { ...item, ...(answer.failed ? { failed: true } : {}), ...(answer.result ? { result: answer.result } : {}) };
      }),
    };
  }
  return state;
}
