// The overlay's line to duet dev: the project's sources and their problems,
// saving an edited source, uploading an image, and word when anything
// changed on disk (an edit in another editor, a rebuild).
//
// duet dev serves this script from its own address with a session token
// (…/__duet/overlay.js?t=…): every request carries it, so no other site
// open in the browser can read or write the project.
import type { StudioDiagnostic } from "../studio/lib/studio/languageService";
import type { StudioConfig } from "../studio/lib/studio/projectConfig";

const script = new URL(import.meta.url);
const base = script.origin + "/__duet";
const token = script.searchParams.get("t") ?? "";

export interface ProjectFile {
  /** Inside the project: pages/home.duet. */
  path: string;
  /** How the compilers name it: a page's id, component:Name, shared-shell, or "" for main.duet. */
  documentId: string;
  source: string;
}

export interface ProjectPage {
  id: string;
  name: string;
  path: string;
}

export interface ProjectState {
  name: string;
  description?: string;
  files: ProjectFile[];
  pages: ProjectPage[];
  config?: StudioConfig;
  diagnostics: Record<string, StudioDiagnostic[]>;
  /** Each source as the page on screen was built from it: its marks point into these. */
  built?: Record<string, string> | null;
  /** The errors that stopped the latest build. While there are any, the page shows the last one that worked. */
  failing: BuildProblem[];
}

export interface BuildProblem {
  path: string;
  line: number;
  column: number;
  message: string;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(base + path, {
    ...init,
    headers: { ...(init.headers ?? {}), "X-Duet-Token": token },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(body.error ?? `duet dev answered ${response.status}`);
  return body as T;
}

export function getProject(): Promise<ProjectState> {
  return call<ProjectState>("/project");
}

export class Conflict extends Error {}

/**
 * Saves a source. `before` is what the edit was made on: if the file has
 * changed on disk since (saved from another editor), nothing is written and
 * it throws a Conflict, so the edit can be made again on the new text.
 */
export async function saveSource(documentId: string, source: string, before: string): Promise<void> {
  try {
    await call("/source", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentId, source, before }),
    });
  } catch (problem) {
    if (problem instanceof Error && /changed on disk/.test(problem.message)) throw new Conflict(problem.message);
    throw problem;
  }
}

export async function uploadImage(file: File): Promise<{ url: string }> {
  return call<{ url: string }>("/upload", {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream", "X-Duet-Name": encodeURIComponent(file.name) },
    body: file,
  });
}

/** Calls back whenever the project changes on disk or is rebuilt. */
export function subscribe(onChange: () => void): () => void {
  const events = new EventSource(`${base}/events?t=${encodeURIComponent(token)}`);
  events.addEventListener("changed", onChange);
  return () => events.close();
}

// --- Claude ------------------------------------------------------------------------
//
// The person's own Claude Code, run by duet dev in the project's folder
// (cmd/duet/claude.go): a message at a time, its reply streamed back here.

export interface ClaudeStatus {
  claude: string | null;
  node: string | null;
  signedIn: boolean | null;
}

export function claudeStatus(): Promise<ClaudeStatus> {
  return call<ClaudeStatus>("/claude/status");
}

/** Writes the session's instructions, the language's reference and Claude Code's settings into .duet/claude/. */
export async function claudePrepare(context: string, reference: { path: string; content: string }[], settings: string): Promise<string> {
  const answer = await call<{ folder: string }>("/claude/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context, reference, settings: JSON.parse(settings) }),
  });
  return answer.folder;
}

export async function claudeSend(message: string, options: { mode: string; effort: string; model: string }, resume?: string): Promise<void> {
  await call("/claude/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, ...options, resume: resume ?? "" }),
  });
}

/**
 * Opens the project in the Upskale terminal (foreman), with path (inside the project) open
 * at line when given, or prompt sent to the project's agent ("Prompt at…"). Resolves "focused" when the project's terminal was already open.
 */
export async function openTerminal(path?: string, line?: number, prompt?: string): Promise<"opened" | "focused"> {
  const answer = await call<{ ok: boolean; focused?: boolean }>("/terminal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: path ?? "", line: line ?? 0, prompt: prompt ?? "" }),
  });
  return answer?.focused ? "focused" : "opened";
}

export async function claudePost(action: "cancel" | "terminal" | "sign-in"): Promise<void> {
  await call("/claude/" + action, { method: "POST" });
}

/** Claude's replies as they stream: each line of stream-json, then the reply's end. */
export function claudeEvents(onEvent: (event: Record<string, unknown>) => void, onEnd: (code: number | null) => void): () => void {
  const events = new EventSource(`${base}/claude/events?t=${encodeURIComponent(token)}`);
  events.addEventListener("event", (message) => {
    try {
      onEvent(JSON.parse((message as MessageEvent<string>).data));
    } catch {
      // Not a line Claude Code wrote.
    }
  });
  events.addEventListener("end", (message) => {
    try {
      onEnd(JSON.parse((message as MessageEvent<string>).data).code ?? null);
    } catch {
      onEnd(null);
    }
  });
  return () => events.close();
}

/** Saves the theme dialog's changes into duet.json: its theme, the project's name and description. */
export async function saveConfig(theme: StudioConfig, name: string, description: string): Promise<void> {
  await call("/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ theme, name, description }),
  });
}
