import { useCallback, useEffect, useRef, useState } from "react";
import { applyWorkspaceFiles, claudeContext, claudeSettings, documentOf, focusFile, focusNote, lineOffset, QUICK_ESCALATE, QUICK_PROMPT, quickRequest, workspaceFiles, type StudioFocus } from "../../../../lib/studio/claudeWorkspace";
import { focusOutline } from "../../../../lib/studio/studioTools";
import type { SourceSelection } from "../../../../lib/studio/sourceTree";
import { changesNote, diffFiles, withBatch, withRequest, type ChangeBatch } from "../../../../lib/studio/claudeChanges";
import type { WorkspaceAction } from "../../../../lib/studio/workspaceReducer";
import type { StudioProject } from "../../../../lib/studio/types";
import { storage } from "../../../../platform";
import type { ClaudeTurnOptions } from "../../../../platform/types";
import { useClaudeCore, type ClaudeMemory, type ClaudeMode } from "../claude-core/index";

export { useClaudeCore, type ClaudeMemory, type ClaudeMode, type ClaudeSetup } from "../claude-core/index";

/**
 * What a session's live tools (studioMcp.ts: selection, select, open) do in
 * the editor that has the project open.
 */
export interface StudioLive {
  /** Selects a source's range, revealing it in the code, the canvas and the preview. */
  select: (selection: SourceSelection) => void;
  /** Opens a document (a page id, SHELL_ID, COMPONENT_PREFIX + a name, or "" for a single component). */
  open: (documentId: string) => void;
}

/** Whether a message carries on the conversation (sends it all again) rather than starting anew with the change log. */
const CARRY_ON_KEY = "upskale.claude-carry-on";
/** Where a project's change log is remembered. */
const changesKey = (projectId: string) => `upskale.claude-changes:${projectId}`;

function rememberedChanges(projectId: string): ChangeBatch[] {
  try {
    const saved = JSON.parse(storage.get(changesKey(projectId)) ?? "null");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

/**
 * Claude mode (desktop only: platform().claude) for the open project.
 *
 * Each message writes the current draft to the project's folder (with a fresh
 * CLAUDE.md), then runs Claude Code there headless. A message starts a new
 * conversation with the change log (what Claude changed lately) in place of
 * the old one, whose every word each step would send again; it carries the
 * conversation on only when the person asks to, or to make a plan it just
 * proposed. Claude's replies and steps stream into the chat, and every
 * file it saves comes back as an unsaved edit of the draft, through the same
 * checks Studio applies to a saved project. Ending the session saves
 * Claude's work as one revision.
 */
export function useClaudeMode(
  projectId: string,
  projectName: string,
  latestDraft: () => StudioProject,
  dispatch: (action: WorkspaceAction) => void,
  saveDraft: (label: string) => Promise<unknown>,
  /** Where the person is in the editor, read as each message goes. */
  focus?: () => StudioFocus | undefined,
  /** The editor's side of the live tools. */
  live?: StudioLive,
): ClaudeMode {
  const { claude, chat, send, setup, check, install, signIn, options, setOptions, conversation } = useClaudeCore(projectId);
  const [edits, setEdits] = useState(0);
  const editsRef = useRef(0);
  const [changes, setChanges] = useState<ChangeBatch[]>(() => rememberedChanges(projectId));
  const changesRef = useRef(changes);
  changesRef.current = changes;
  useEffect(() => {
    try {
      storage.set(changesKey(projectId), JSON.stringify(changes));
    } catch {
      // Kept for this visit only.
    }
  }, [changes, projectId]);
  const [carryOn, setCarryOnState] = useState(() => storage.get(CARRY_ON_KEY) === "1");
  const setCarryOn = useCallback((on: boolean) => {
    setCarryOnState(on);
    try {
      storage.set(CARRY_ON_KEY, on ? "1" : "0");
    } catch {
      // Kept for this visit only.
    }
  }, []);
  /** The latest message: what it asked, the files before it, and whether its changes are in the log yet. */
  const turn = useRef<{ request: string; files: ReturnType<typeof workspaceFiles>; logged: boolean } | null>(null);

  const prepare = useCallback(async () => {
    if (!claude) throw new Error("Claude mode is only in the desktop app.");
    const draft = latestDraft();
    // No reference pages: Studio's lookup tool answers from the registry, a part at a time.
    await claude.prepare(projectId, workspaceFiles(draft), claudeContext(draft), [], JSON.stringify(claudeSettings()));
  }, [claude, projectId, latestDraft]);

  /** Where a "Prompt at…" message points, in place of the cursor, for the message it sends. */
  const focusAt = useRef<StudioFocus | undefined>(undefined);

  /** A quick edit under way: what it was asked, to hand to the full session if it says it's more. */
  const quickTurn = useRef<{ text: string; override?: Partial<ClaudeTurnOptions>; carry: boolean } | null>(null);

  const ask = useCallback(
    async (text: string, override?: Partial<ClaudeTurnOptions>, carry = carryOn, again = false) => {
      const message = text.trim();
      // again: the same message, handed on from a quick edit (already in the chat).
      if (!claude || !message || (chat.running && !again)) return;
      if (!again) send({ type: "user", text: message });
      try {
        await prepare();
        turn.current = { request: message, files: workspaceFiles(latestDraft()), logged: false };
        // Where the person is, the open file's outline (a step Claude would
        // otherwise take first), and (in a new conversation) what Claude
        // changed lately, before what they asked: shown to Claude, not in the chat.
        const where = focusAt.current ?? focus?.();
        focusAt.current = undefined;
        const open = where ? focusOutline(turn.current.files, focusFile(latestDraft(), where.documentId), where.line) : "";
        const notes = [
          where ? focusNote(latestDraft(), where) : "",
          open ? `<studio-outline>\n${open}\n</studio-outline>` : "",
          carry ? "" : changesNote(changesRef.current),
        ].filter(Boolean);
        const sent = [...notes, message].join("\n\n");
        const turnOptions = { ...options, ...override };
        // A short request on the open page goes to a quick edit first: Studio's
        // tools and a short prompt, a few thousand tokens a step, not ten.
        const quick = !again && !carry && turnOptions.mode === "edit" && quickRequest(message, open);
        quickTurn.current = quick ? { text: message, override, carry } : null;
        await claude.send(projectId, sent, turnOptions, carry ? conversation.current : undefined, quick ? QUICK_PROMPT : undefined);
      } catch (error) {
        quickTurn.current = null;
        send({ type: "failed", message: error instanceof Error ? error.message : String(error) });
      }
    },
    [claude, chat.running, prepare, projectId, options, focus, latestDraft, carryOn],
  );

  // A reply that changed nothing (Claude couldn't, or asked something): its
  // request goes in the log, so "try again" has it. A save that comes in
  // after takes its place (the log's last entry is replaced, as it's logged).
  useEffect(() => {
    if (chat.running) return;
    const latest = turn.current;
    if (!latest || latest.logged) return;
    latest.logged = true;
    setChanges((log) => withRequest(log, latest.request));
  }, [chat.running]);

  // A quick edit that found the request is more than one (it says so, or
  // runs out of steps) hands it to the full session, the same message.
  useEffect(() => {
    const pending = quickTurn.current;
    if (chat.running || !pending) return;
    quickTurn.current = null;
    const last = chat.items[chat.items.length - 1];
    const lastReply = [...chat.items].reverse().find((item) => item.kind === "assistant");
    const declined = lastReply?.kind === "assistant" && lastReply.text.includes(QUICK_ESCALATE);
    const ranOut = last?.kind === "note" && last.tone === "error" && /step limit/.test(last.text);
    if (!declined && !ranOut) return;
    send({ type: "escalate", reply: QUICK_ESCALATE });
    void ask(pending.text, pending.override, pending.carry, true);
  }, [chat.running, chat.items, ask]);

  /** Makes the plan Claude just proposed: the same conversation (the plan is in it), now allowed to edit. */
  const approvePlan = useCallback(() => {
    setOptions({ mode: "edit" });
    void ask("Go ahead and make those changes.", { mode: "edit" }, true);
  }, [ask, setOptions]);

  const cancel = useCallback(() => void claude?.cancel(projectId).catch(() => {}), [claude, projectId]);

  /**
   * "Prompt at…": a message about one place in the project, with the same
   * focus note and outline a message from the panel has, for that place. To
   * foreman when it's installed (in the same session folder, so its edits come
   * back the same way), else to the panel's own session.
   */
  const promptAt = useCallback(
    async (text: string, at: StudioFocus): Promise<"foreman" | "claude"> => {
      const message = text.trim();
      if (!claude || !message) return "claude";
      const foreman = await claude.foremanStatus().catch(() => null);
      if (foreman && !chat.running) {
        try {
          await prepare();
          const draft = latestDraft();
          const files = workspaceFiles(draft);
          const open = focusOutline(files, focusFile(draft, at.documentId), at.line);
          const prompt = [focusNote(draft, at), open ? `<studio-outline>\n${open}\n</studio-outline>` : "", message].filter(Boolean).join("\n\n");
          turn.current = { request: message, files, logged: false };
          await claude.foremanSend(projectId, projectName, prompt);
          send({ type: "note", tone: "info", text: `Sent to foreman: ${message}` });
          return "foreman";
        } catch (error) {
          send({ type: "note", tone: "error", text: `foreman couldn't take it (${error instanceof Error ? error.message : String(error)}), so Claude here has it.` });
        }
      }
      focusAt.current = at;
      await ask(message);
      return "claude";
    },
    [claude, chat.running, prepare, latestDraft, projectId, projectName, ask],
  );

  // The live tools: what's selected, and selecting or opening something, for
  // this project's session (another project's editor answers its own).
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    if (!claude) return;
    let off: (() => void) | undefined;
    let cancelled = false;
    void claude
      .onStudioToolCall(({ callId, name, input }) => {
        if (input.project !== projectId) return;
        const answer = (ok: boolean, content: string) => void claude.studioToolResult(callId, ok, content).catch(() => {});
        const draft = latestDraft();
        if (name === "selection") {
          const where = focus?.();
          if (!where) return answer(false, "Nothing is selected in Studio.");
          const file = focusFile(draft, where.documentId);
          const source = workspaceFiles(draft).find((f) => f.path === file)?.content ?? "";
          return answer(true, JSON.stringify({ file, line: where.line, offset: lineOffset(source, where.line), editor: where.editor, widget: where.widget, within: where.within }));
        }
        const documentId = documentOf(String(input.file ?? ""));
        if (documentId === undefined || !liveRef.current) return answer(false, "Studio can't show that here.");
        if (name === "open") {
          liveRef.current.open(documentId);
          return answer(true, `Opened ${String(input.file)}.`);
        }
        if (name === "select" && typeof input.from === "number" && typeof input.to === "number") {
          liveRef.current.select({ documentId, from: input.from, to: input.to });
          return answer(true, "Selected.");
        }
        answer(false, `Studio has no live tool called ${name}.`);
      })
      .then((unlisten) => (cancelled ? unlisten() : (off = unlisten)));
    return () => {
      cancelled = true;
      off?.();
    };
  }, [claude, projectId, focus, latestDraft]);

  const newConversation = useCallback(() => {
    if (chat.running) return;
    send({ type: "reset" });
    setChanges([]);
    turn.current = null;
  }, [chat.running]);

  const openTerminal = useCallback(async () => {
    if (!claude) return;
    try {
      await prepare();
      await claude.openTerminal(projectId, projectName);
    } catch (error) {
      send({ type: "note", tone: "error", text: error instanceof Error ? error.message : String(error) });
    }
  }, [claude, prepare, projectId, projectName]);

  /** Ends the session: stops the folder's watch and any reply, and saves Claude's work as one revision. */
  const end = useCallback(async () => {
    if (!claude) return;
    await claude.close(projectId).catch(() => {});
    const made = editsRef.current;
    editsRef.current = 0;
    setEdits(0);
    if (made > 0) await saveDraft("Edited with Claude").catch(() => {});
  }, [claude, projectId, saveDraft]);

  // The reply, its end, and the files Claude saves.
  useEffect(() => {
    if (!claude) return;
    const offs: Array<() => void> = [];
    let cancelled = false;
    const keep = (off: () => void) => (cancelled ? off() : offs.push(off));
    void claude.onEvent(({ projectId: id, event }) => id === projectId && send({ type: "event", event })).then(keep);
    void claude.onTurnEnd(({ projectId: id, code }) => id === projectId && send({ type: "end", code })).then(keep);
    void claude
      .onFiles(({ projectId: id, files }) => {
        if (id !== projectId) return;
        const result = applyWorkspaceFiles(latestDraft(), files);
        if (!result.ok) {
          send({ type: "note", tone: "error", text: `Studio didn't take Claude's last change: ${result.problem}` });
          return;
        }
        if (!result.changed.length) return;
        editsRef.current += 1;
        setEdits(editsRef.current);
        dispatch({ type: "external", project: result.project });
        // Only Claude writes the folder, so all of this is the latest
        // message's change: the log's last entry, kept up to date (a save
        // can arrive after the reply ends).
        const latest = turn.current;
        if (latest) {
          const batch = { request: latest.request, hunks: diffFiles(latest.files, workspaceFiles(result.project)) };
          const replace = latest.logged;
          latest.logged = latest.logged || batch.hunks.length > 0;
          setChanges((log) => (replace ? withBatch(log.slice(0, -1), batch) : withBatch(log, batch)));
        }
      })
      .then(keep);
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, [claude, projectId, latestDraft, dispatch]);

  // Leaving the project ends its session.
  useEffect(() => () => void claude?.close(projectId).catch(() => {}), [claude, projectId]);

  return {
    available: Boolean(claude),
    setup,
    recheck: check,
    install,
    signIn,
    chat,
    edits,
    options,
    setOptions,
    ask,
    approvePlan,
    cancel,
    promptAt,
    newConversation,
    openTerminal,
    end,
    memory: { carryOn, setCarryOn, changes: changes.length } as ClaudeMemory | undefined,
  };
}
