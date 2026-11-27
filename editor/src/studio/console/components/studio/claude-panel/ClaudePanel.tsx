// Synced from Upskale Studio (upskaleapp/src/console/components/studio/claude-panel/ClaudePanel.tsx). Edit it there, then npm run sync.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MdAdd, MdClose, MdTerminal, MdCheck } from "react-icons/md";
import { SiClaude } from "react-icons/si";
import type { ClaudeMode } from "../../../functions/studio/claude-core/index";
import type { LimitWindow, UsageLimits } from "../../../../lib/studio/claudeChat";
import { ChatMarkdown } from "./ChatMarkdown";
import { ClaudeSpinner } from "../../claude-spinner/ClaudeSpinner";
import { ClaudeComposer, type Attachment } from "./ClaudeComposer";

const SUGGESTIONS = [
  "Make the home page hero bolder, with a call to action to the menu",
  "Add an About page with our story and opening hours",
  "Tidy the spacing so every section uses the same gaps",
];

const INTRO =
  "Ask for changes to this project in your own words. Claude edits the pages and components, Studio checks every change, and you see it in the preview as it goes. Nothing is saved until you close Claude or save the draft.";

/**
 * Claude mode: a conversation beside the editor and its live preview. What
 * Claude changes lands in the draft as it works; closing saves it as one
 * revision. The console's Claude (ConsoleClaude) uses the same panel with
 * its own intro and suggestions, and its changes to approve in `changes`.
 */
export function ClaudePanel({
  mode,
  onClose,
  focus,
  intro = INTRO,
  suggestions = SUGGESTIONS,
  terminal = true,
  changes,
  changeCount = 0,
  onAttach,
  onClearAttachments,
}: {
  /** Keeps a file for Claude to read (on this computer), giving where it reads it. Absent: nothing can be attached. */
  onAttach?: (file: File) => Promise<string>;
  /** Forgets the attachments, with a new conversation. */
  onClearAttachments?: () => void;
  mode: ClaudeMode;
  onClose: () => void;
  /** What the person is looking at ("pages/menu.duet:24 · Text"), sent with each message. */
  focus?: string;
  intro?: string;
  suggestions?: string[];
  /** Whether "Open in a terminal" is offered. */
  terminal?: boolean;
  /** What's waiting for the person's approval, after the conversation. */
  changes?: ReactNode;
  changeCount?: number;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const attach = (files: File[]) => {
    if (!onAttach) return;
    for (const file of files) {
      setAttachments((list) => [...list, { name: file.name }]);
      void onAttach(file).then(
        (path) => setAttachments((list) => list.map((item) => (item.name === file.name && !item.path && !item.error ? { ...item, path } : item))),
        (failure: unknown) =>
          setAttachments((list) =>
            list.map((item) =>
              item.name === file.name && !item.path && !item.error ? { ...item, error: failure instanceof Error ? failure.message : String(failure) } : item,
            ),
          ),
      );
    }
  };
  const list = useRef<HTMLDivElement>(null);
  const { chat, setup } = mode;

  // To the newest. Opening the panel lands there at once (a long conversation
  // would take ages to glide through), and so does any jump longer than a
  // couple of screens; a reply arriving glides the short way.
  const opened = useRef(false);
  useEffect(() => {
    const log = list.current;
    if (!log) return;
    const distance = log.scrollHeight - log.clientHeight - log.scrollTop;
    const instant = !opened.current || distance > log.clientHeight * 2;
    opened.current = true;
    log.scrollTo({ top: log.scrollHeight, behavior: instant ? "auto" : "smooth" });
  }, [chat.items.length, chat.running, changeCount]);

  const submit = () => {
    if (!text.trim() || chat.running) return;
    // Still being kept: wait for it, rather than send a message naming a file that isn't there.
    if (attachments.some((file) => !file.path && !file.error)) return;
    const kept = attachments.filter((file) => file.path);
    void mode.ask(kept.length ? `${text}\n\nAttached (read them): ${kept.map((file) => file.path).join(", ")}` : text);
    setText("");
    setAttachments([]);
  };
  const ready = setup.checked && setup.claude && setup.node && setup.signedIn !== false;
  // Only the newest plan can be made: an older one has been replied to.
  const lastPlan = chat.items.reduce((found, item, index) => (item.kind === "plan" ? index : found), -1);

  return (
    <aside aria-label="Claude" className="studio-claude-panel">
      {/* As the output panel's tab bar (ProblemsPanel), with Claude its one tab. */}
      <div className="studio-bottom-tabs" role="group" aria-label="Claude">
        <button type="button" aria-pressed={true} className="studio-claude-tab">
          <SiClaude className="text-claude" aria-hidden="true" /> Claude
          {chat.conversationId && (
            <span className="studio-claude-id" title={`Conversation ${chat.conversationId}`}>
              {chat.conversationId.slice(0, 8)}
            </span>
          )}
        </button>
        <button
          type="button"
          className="studio-icon-button"
          title="New conversation"
          aria-label="New conversation"
          disabled={chat.running || !chat.items.length}
          onClick={() => {
            mode.newConversation();
            setAttachments([]);
            onClearAttachments?.();
          }}
        >
          <MdAdd />
        </button>
        {terminal && (
          <button
            type="button"
            className="studio-icon-button"
            title="Open in a terminal"
            aria-label="Open in a terminal"
            disabled={!ready || chat.running}
            onClick={() => void mode.openTerminal()}
          >
            <MdTerminal />
          </button>
        )}
        <button
          type="button"
          className="studio-icon-button"
          title={mode.edits ? "Close and save Claude's changes" : "Close"}
          aria-label="Close Claude"
          onClick={onClose}
        >
          <MdClose />
        </button>
      </div>

      <div className="studio-run-output">
      {/* As the Run tab: what it's doing, then the log. */}
      <div className="studio-run-head">
        <p role="status" className="studio-run-status">
          {!mode.available
            ? "Claude mode runs in the desktop app."
            : !ready
              ? "Set up Claude mode to start."
              : chat.running
                ? "Claude is working…"
                : mode.edits > 0
                  ? `${mode.edits} change${mode.edits === 1 ? "" : "s"} from Claude in the draft. Closing saves them as a revision.`
                  : "Ready. Ask for a change below."}
        </p>
      </div>
      <div ref={list} role="log" aria-label="Claude output" tabIndex={0} className="studio-flutter-log studio-claude-log">
        {!mode.available && (
          <div className="space-y-2 rounded-xl border border-hairline bg-canvas p-3">
            <p className="font-medium">Claude mode runs in the Upskale desktop app</p>
            <p className="text-steel">
              It uses Claude Code on your own computer to edit this project, so it needs the desktop app. Open this project there and
              press Claude in the editor.
            </p>
          </div>
        )}

        {mode.available && setup.checked && !ready && (
          <div className="space-y-3 rounded-xl border border-hairline bg-canvas p-3">
            <p className="font-medium">Set up Claude mode</p>
            <ol className="space-y-2">
              <SetupStep
                done={Boolean(setup.claude)}
                label="Claude Code"
                detail="Anthropic's coding assistant, on this computer."
                action="Install"
                busy={setup.installing === "claude"}
                disabled={Boolean(setup.installing)}
                onAction={() => void mode.install("claude")}
              />
              <SetupStep
                done={Boolean(setup.node)}
                label="Node.js"
                detail="Runs Studio's checker on Claude's edits."
                action="Install"
                busy={setup.installing === "node"}
                disabled={Boolean(setup.installing)}
                onAction={() => void mode.install("node")}
              />
              <SetupStep
                done={setup.signedIn !== false}
                label="Sign in"
                detail="Once, with your own Claude account, in the browser."
                action="Sign in"
                disabled={!setup.claude || Boolean(setup.installing)}
                onAction={() => void mode.signIn()}
              />
            </ol>
            {setup.installing && setup.log.length > 0 && (
              <pre className="max-h-28 overflow-hidden whitespace-pre-wrap rounded-md bg-surface p-2 text-[10px] leading-snug text-steel">
                {setup.log.join("\n")}
              </pre>
            )}
            {setup.error && <p className="text-xs text-danger">{setup.error}</p>}
            <button type="button" onClick={() => void mode.recheck()} className="text-xs font-medium text-accent hover:underline">
              Check again
            </button>
          </div>
        )}

        {ready && !chat.items.length && (
          <div className="space-y-3 text-steel">
            <p>{intro}</p>
            <div className="space-y-1.5">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setText(suggestion)}
                  className="block w-full rounded-lg border border-hairline px-3 py-2 text-left text-xs text-ink hover:border-steel"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {chat.items.map((item, index) => {
          switch (item.kind) {
            case "user":
              return (
                <p key={index} className="studio-claude-prompt">
                  {item.tag && <span className="studio-claude-tag">{item.tag}</span>}
                  <span aria-hidden="true">&gt; </span>
                  {item.text}
                </p>
              );
            case "assistant":
              return (
                <div key={index} className="studio-claude-reply">
                  <span aria-hidden="true" className="text-ink">⏺</span>
                  <ChatMarkdown>{item.text}</ChatMarkdown>
                </div>
              );
            case "plan":
              return (
                <section key={index} aria-label="Claude's plan" className="rounded-lg border border-claude/40 bg-surface p-3">
                  <p className="mb-2 text-[11px] font-semibold tracking-wide text-claude uppercase">Plan</p>
                  <ChatMarkdown>{item.text}</ChatMarkdown>
                  {index === lastPlan && !chat.running && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={mode.approvePlan}
                        className="rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-surface"
                      >
                        Make these changes
                      </button>
                      <span className="self-center text-xs text-steel">or reply to change the plan</span>
                    </div>
                  )}
                </section>
              );
            case "step":
              return item.result ? (
                <details key={index} className="studio-claude-step-details">
                  <summary className={`studio-claude-step ${item.failed ? "is-err" : ""}`} title="What Claude got back">
                    <span aria-hidden="true" className={item.failed ? "" : "text-accent"}>⏺</span>
                    <span>
                      {item.label}
                      {item.failed && " (failed)"}
                      <span className="text-steel/70"> · {resultSummary(item.result)}</span>
                    </span>
                  </summary>
                  <pre className="studio-claude-result">{item.result}</pre>
                </details>
              ) : (
                <p key={index} className={`studio-claude-step ${item.failed ? "is-err" : ""}`}>
                  <span aria-hidden="true" className={item.failed ? "" : "text-accent"}>⏺</span>
                  <span>
                    {item.label}
                    {item.failed && " (failed)"}
                  </span>
                </p>
              );
            case "usage":
              return null;
            case "spent":
              return (
                <p key={index} className="is-note text-[11px]" title="Every step sends the conversation again: this is all of them added up, cached the part reread from Claude's cache.">
                  {tokenCount(item.tokens)} tokens{item.cached ? ` (${tokenCount(item.cached)} cached)` : ""}
                  {item.steps ? ` · ${item.steps} ${item.steps === 1 ? "step" : "steps"}` : ""}
                </p>
              );
            case "note":
              return (
                <p key={index} className={item.tone === "error" ? "is-err" : "is-note"}>
                  {item.tone === "error" ? "✗ " : ""}
                  {item.text}
                </p>
              );
          }
        })}

        {changes}

        {chat.running && (
          <p className="studio-claude-working">
            <ClaudeSpinner label="Claude is working" />
          </p>
        )}
      </div>

      <footer className="shrink-0 p-2">
        {focus && ready && (
          <p className="studio-claude-focus" title="Claude is told what you're looking at, and starts there">
            <span aria-hidden="true">⌖</span> {focus}
          </p>
        )}
        {mode.memory && ready && (
          <label
            className="studio-claude-focus flex items-center gap-1.5"
            title="Off: each message starts afresh, with what Claude changed lately. On: the whole conversation goes with every step, which costs far more."
          >
            <input type="checkbox" checked={mode.memory.carryOn} onChange={(event) => mode.memory?.setCarryOn(event.target.checked)} />
            Continue the conversation
            {!mode.memory.carryOn && mode.memory.changes > 0 && (
              <span className="text-steel">
                · remembers {mode.memory.changes === 1 ? "the last change" : `the last ${mode.memory.changes} changes`}
              </span>
            )}
          </label>
        )}
        <ClaudeComposer
          text={text}
          onText={setText}
          onSubmit={submit}
          onStop={mode.cancel}
          running={chat.running}
          ready={Boolean(ready)}
          options={mode.options}
          onOptions={mode.setOptions}
          footer={ready && chat.limits ? <PlanLimits limits={chat.limits} /> : undefined}
          attachments={attachments}
          onFiles={onAttach ? attach : undefined}
          onRemoveAttachment={(index) => setAttachments((list) => list.filter((_, at) => at !== index))}
        />
      </footer>
      </div>
    </aside>
  );
}

/** "3:40 PM" today, "Mon 09:00" later: when a limit resets. */
function resetTime(seconds: number): string {
  const at = new Date(seconds * 1000);
  const today = at.toDateString() === new Date().toDateString();
  return today
    ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : at.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
}

/**
 * The Claude plan's limits, as Claude Code's /usage shows them: how much of
 * the current session (5 hours) and week is used, and when each resets. No
 * money: what a person on a plan cares about is how much is left.
 */
function PlanLimits({ limits }: { limits: UsageLimits }) {
  const rows = [
    { label: "Session", window: limits.session },
    { label: "Week", window: limits.week },
  ].filter((row): row is { label: string; window: LimitWindow } => Boolean(row.window));
  if (!rows.length) return null;
  return (
    <div className="studio-claude-limits" aria-label="Claude plan usage">
      {rows.map(({ label, window }) => {
        const percent = Math.round(window.used * 100);
        const tone = window.status === "rejected" || percent >= 100 ? "is-full" : window.status === "allowed_warning" || percent >= 80 ? "is-close" : "";
        return (
          <div
            key={label}
            className={`studio-claude-limit ${tone}`}
            title={`${label}: ${percent}% of your Claude plan used${window.resetsAt ? `, resets ${resetTime(window.resetsAt)}` : ""}`}
          >
            <span className="studio-claude-limit-label">{label}</span>
            <span className="studio-claude-limit-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <span style={{ width: `${percent}%` }} />
            </span>
            <span className="studio-claude-limit-value">
              {percent}%{window.resetsAt ? ` · ${resetTime(window.resetsAt)}` : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SetupStep({
  done,
  label,
  detail,
  action,
  busy = false,
  disabled = false,
  onAction,
}: {
  done: boolean;
  label: string;
  detail: string;
  action: string;
  busy?: boolean;
  disabled?: boolean;
  onAction: () => void;
}) {
  return (
    <li className="flex items-center gap-3">
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${done ? "border-accent text-accent" : "border-hairline text-steel"}`}
        aria-hidden="true"
      >
        {done ? <MdCheck /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-steel">{detail}</span>
      </span>
      {!done && (
        <button
          type="button"
          onClick={onAction}
          disabled={disabled}
          className="shrink-0 rounded-md bg-ink px-2.5 py-1 text-xs font-medium text-surface disabled:opacity-40"
        >
          {busy ? "Installing…" : action}
        </button>
      )}
    </li>
  );
}

/** 1234 is "1.2k", 1234567 is "1.2M". */
function tokenCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1000) return `${Math.round(count / 1000)}k`;
  return String(count);
}

/** A step's answer in a few words, beside it: its first line, or how many lines it has. */
function resultSummary(result: string): string {
  const lines = result.split("\n").filter((line) => line.trim());
  if (lines.length > 1) return `${lines.length} lines`;
  const first = lines[0] ?? "";
  return first.length > 60 ? first.slice(0, 59) + "…" : first;
}
