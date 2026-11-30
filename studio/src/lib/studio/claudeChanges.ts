/**
 * Claude mode's change log: what Claude changed in the last few messages,
 * sent in place of the conversation. Each message starts a new conversation
 * (no history is sent, which is most of what a long one costs), so a
 * follow-up ("make it bigger", "undo that") works from the latest change
 * instead: where it was, what it replaced and what it became.
 */
import type { WorkspaceFile } from "./claudeWorkspace";

/**
 * One file's change: where (its first changed line, in the file as it is
 * after), and the lines it replaced and became.
 */
export interface ChangeHunk {
  path: string;
  line: number;
  before: string;
  after: string;
}

/** What one message changed: what was asked, and each file's change. */
export interface ChangeBatch {
  request: string;
  hunks: ChangeHunk[];
}

/** How many messages' changes the log keeps; only the latest goes in full. */
export const MAX_CHANGE_BATCHES = 5;
/** The most of one side of a change the note quotes. */
const MAX_HUNK_CHARS = 1200;

/**
 * Each file's change from before to after, a hunk per file: the lines
 * between what the two share at the start and at the end. A file added has
 * no before; one removed no after.
 */
export function diffFiles(before: WorkspaceFile[], after: WorkspaceFile[]): ChangeHunk[] {
  const was = new Map(before.map((file) => [file.path, file.content]));
  const now = new Map(after.map((file) => [file.path, file.content]));
  const hunks: ChangeHunk[] = [];
  for (const path of new Set([...was.keys(), ...now.keys()])) {
    if (was.get(path) === now.get(path)) continue;
    const a = (was.get(path) ?? "").split("\n");
    const b = (now.get(path) ?? "").split("\n");
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    hunks.push({
      path,
      line: start + 1,
      before: was.has(path) ? a.slice(start, a.length - end).join("\n") : "",
      after: now.has(path) ? b.slice(start, b.length - end).join("\n") : "",
    });
  }
  return hunks.sort((x, y) => x.path.localeCompare(y.path));
}

/**
 * The log with one more message's changes, newest last; a message that
 * changed nothing isn't kept. One that follows the same request with nothing
 * changed (withRequest) takes its place.
 */
export function withBatch(log: ChangeBatch[], batch: ChangeBatch): ChangeBatch[] {
  if (!batch.hunks.length) return log;
  const last = log[log.length - 1];
  const base = last && !last.hunks.length && last.request === batch.request ? log.slice(0, -1) : log;
  return [...base, batch].slice(-MAX_CHANGE_BATCHES);
}

/**
 * The log after a message that changed nothing (Claude said it couldn't,
 * or asked something): kept as the latest request, so "try again" or "do
 * that" has something to go on. Only the latest such: one before it goes.
 */
export function withRequest(log: ChangeBatch[], request: string): ChangeBatch[] {
  const last = log[log.length - 1];
  const base = last && !last.hunks.length ? log.slice(0, -1) : log;
  return [...base, { request, hunks: [] }].slice(-MAX_CHANGE_BATCHES);
}

/**
 * The log as the note each message carries: the latest message's changes in
 * full, before and after, and the ones before it in a line each. "" when
 * nothing has changed yet.
 */
export function changesNote(log: ChangeBatch[]): string {
  if (!log.length) return "";
  let latest = log[log.length - 1];
  // The last request, when it changed nothing: said first, then the last change.
  const unchanged = latest.hunks.length ? undefined : latest;
  const changes = log.filter((batch) => batch.hunks.length);
  latest = changes[changes.length - 1];
  const detail = latest?.hunks.map((hunk) => `${hunk.path}, from line ${hunk.line}:\nwas\n${quote(hunk.before)}\nnow\n${quote(hunk.after)}`) ?? [];
  const earlier = changes.slice(0, -1).map((batch) => `- "${clip(batch.request, 120)}": ${batch.hunks.map((hunk) => `${hunk.path} (line ${hunk.line})`).join(", ")}`);
  return [
    "<studio-changes>",
    ...(unchanged ? [`The person's last request, which changed nothing: "${clip(unchanged.request, 400)}"`, ""] : []),
    ...(latest
      ? [`Your last change, for "${clip(latest.request, 200)}" (the files may have been edited since: read before editing):`, detail.join("\n\n")]
      : []),
    ...(earlier.length ? ["", "Before that:", ...earlier] : []),
    "</studio-changes>",
  ].join("\n");
}

function quote(text: string): string {
  if (!text) return "(nothing)";
  return "```\n" + (text.length > MAX_HUNK_CHARS ? text.slice(0, MAX_HUNK_CHARS) + "\n…" : text) + "\n```";
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
}
