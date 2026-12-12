// Synced from Duet Studio (studio/src/lib/studio/github.ts). Edit it there, then npm run sync.
/**
 * Pushing a project to the person's own GitHub repository from the browser,
 * where git can't run: GitHub's REST API, with a personal access token they
 * made and pasted in Settings. The token stays in this browser and is sent
 * only to api.github.com. (On the desktop, Studio uses the person's own git
 * instead: platform().git.)
 *
 * A project remembers where it goes (StudioProject.github) and what each of
 * its files was when it last synced (a hash per path), so a pull can tell
 * which side changed a file: only theirs (take it), only ours (keep it), or
 * both (the person chooses, file by file). A push to a branch that moved
 * since is refused: pull first.
 */
import type { FolderFile } from "../../platform/types";

const API = "https://api.github.com";

export interface GitHubLink {
  /** "owner/name". */
  repo: string;
  branch: string;
  /** The folder in the repo the project is in ("" for its root). */
  dir: string;
  /** The branch's commit when this project last pushed or pulled. */
  head?: string;
  /** Each file's hash at that commit, by its path in the project. */
  base?: Record<string, string>;
}

/** A short, stable hash of a file's text (FNV-1a), to tell whether it changed. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0") + ":" + text.length;
}

export function validRepo(repo: string): boolean {
  return /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo);
}

function cleanDir(dir: string): string {
  return dir.trim().replace(/^\/+|\/+$/g, "");
}

class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GitHubError("Couldn't reach GitHub.", 0);
  }
  if (!response.ok) {
    let message = `GitHub said ${response.status}`;
    try {
      const data = (await response.json()) as { message?: string };
      if (data.message) message = `GitHub: ${data.message}`;
    } catch {
      // No body: the status says it.
    }
    if (response.status === 401) message = "GitHub didn't accept the token: check it in Settings (it may have expired).";
    if (response.status === 404) message = "GitHub can't find that repository or branch with this token (is it private, and does the token include it?).";
    throw new GitHubError(message, response.status);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Who the token belongs to: to show in Settings, and to check it works. */
export async function whoAmI(token: string): Promise<string> {
  const user = await call<{ login: string }>(token, "GET", "/user");
  return user.login;
}

/** The branch's head commit, or null when the repository has no commits yet. */
async function headOf(token: string, link: GitHubLink): Promise<string | null> {
  try {
    const ref = await call<{ object: { sha: string } }>(token, "GET", `/repos/${link.repo}/git/ref/heads/${encodeURIComponent(link.branch)}`);
    return ref.object.sha;
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 404 || error.status === 409)) {
      // An empty repository (409), or a branch that doesn't exist yet (404): fine when the repo itself is there.
      await call(token, "GET", `/repos/${link.repo}`);
      return null;
    }
    throw error;
  }
}

/** The project's files on the branch (those under its folder), by their path in the project. */
async function filesAt(token: string, link: GitHubLink, head: string, keep: (path: string) => boolean): Promise<FolderFile[]> {
  const commit = await call<{ tree: { sha: string } }>(token, "GET", `/repos/${link.repo}/git/commits/${head}`);
  const tree = await call<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>(
    token,
    "GET",
    `/repos/${link.repo}/git/trees/${commit.tree.sha}?recursive=1`,
  );
  const prefix = cleanDir(link.dir) ? cleanDir(link.dir) + "/" : "";
  const wanted = tree.tree.filter((entry) => entry.type === "blob" && entry.path.startsWith(prefix) && keep(entry.path.slice(prefix.length)));
  return Promise.all(
    wanted.map(async (entry) => {
      const blob = await call<{ content: string; encoding: string }>(token, "GET", `/repos/${link.repo}/git/blobs/${entry.sha}`);
      const bytes = Uint8Array.from(atob(blob.content.replace(/\n/g, "")), (c) => c.charCodeAt(0));
      return { path: entry.path.slice(prefix.length), content: new TextDecoder().decode(bytes) };
    }),
  );
}

export interface PullResult {
  /** The files to have now: theirs where only they changed, ours where only we did. */
  files: FolderFile[];
  /** Files both sides changed since the last sync: the person picks, file by file. */
  conflicts: { path: string; ours: string | null; theirs: string | null }[];
  head: string | null;
  /** Each file's hash on the branch now: the new base once the conflicts are settled. */
  base: Record<string, string>;
}

/**
 * What the branch has, merged with ours against what both had at the last
 * sync. Nothing is written: the caller applies `files` (and the person's
 * choices for `conflicts`).
 */
export async function pull(token: string, link: GitHubLink, ours: FolderFile[], keep: (path: string) => boolean): Promise<PullResult> {
  const head = await headOf(token, link);
  if (!head) return { files: ours, conflicts: [], head: null, base: {} };
  const theirs = await filesAt(token, link, head, keep);
  const base = link.base ?? {};
  const mine = new Map(ours.map((file) => [file.path, file.content]));
  const remote = new Map(theirs.map((file) => [file.path, file.content]));
  const files: FolderFile[] = [];
  const conflicts: PullResult["conflicts"] = [];
  for (const path of new Set([...mine.keys(), ...remote.keys()])) {
    const a = mine.get(path) ?? null;
    const b = remote.get(path) ?? null;
    const was = base[path];
    const changedHere = (a === null ? undefined : hashText(a)) !== was;
    const changedThere = (b === null ? undefined : hashText(b)) !== was;
    if (a === b || !changedThere) {
      if (a !== null) files.push({ path, content: a });
    } else if (!changedHere) {
      if (b !== null) files.push({ path, content: b });
    } else {
      conflicts.push({ path, ours: a, theirs: b });
    }
  }
  return { files, conflicts, head, base: Object.fromEntries(theirs.map((file) => [file.path, hashText(file.content)])) };
}

/**
 * Commits the project's files to the branch: what changed since the last
 * sync (and removals of files it no longer has). Refused when the branch
 * moved since: pull first. Returns the new commit and the new base.
 */
export async function push(
  token: string,
  link: GitHubLink,
  files: FolderFile[],
  message: string,
): Promise<{ head: string; base: Record<string, string>; changed: number }> {
  let head = await headOf(token, link);
  if (head && link.head && head !== link.head) throw new Error(`${link.branch} has new commits on GitHub: pull them first, then push.`);
  if (head && !link.head) throw new Error(`${link.repo} already has ${link.branch}: pull it first, so nothing there is written over.`);
  const prefix = cleanDir(link.dir) ? cleanDir(link.dir) + "/" : "";
  if (!head) head = await firstCommit(token, link, prefix);
  const base = link.base ?? {};
  const now = new Map(files.map((file) => [file.path, file.content]));
  const entries: { path: string; mode: "100644"; type: "blob"; content?: string; sha?: null }[] = [];
  for (const file of files) if (hashText(file.content) !== base[file.path]) entries.push({ path: prefix + file.path, mode: "100644", type: "blob", content: file.content });
  for (const path of Object.keys(base)) if (!now.has(path)) entries.push({ path: prefix + path, mode: "100644", type: "blob", sha: null });
  const nextBase = Object.fromEntries(files.map((file) => [file.path, hashText(file.content)]));
  if (!entries.length) return { head, base: nextBase, changed: 0 };
  const parentTree = (await call<{ tree: { sha: string } }>(token, "GET", `/repos/${link.repo}/git/commits/${head}`)).tree.sha;
  const tree = await call<{ sha: string }>(token, "POST", `/repos/${link.repo}/git/trees`, { base_tree: parentTree, tree: entries });
  const commit = await call<{ sha: string }>(token, "POST", `/repos/${link.repo}/git/commits`, {
    message: message.trim() || "Update from Duet Studio",
    tree: tree.sha,
    parents: [head],
  });
  await call(token, "PATCH", `/repos/${link.repo}/git/refs/heads/${encodeURIComponent(link.branch)}`, { sha: commit.sha });
  return { head: commit.sha, base: nextBase, changed: entries.length };
}

/**
 * A branch for the project to push to, where there's none yet: on an empty
 * repository GitHub's tree API refuses everything, so the first commit is a
 * small file through its contents API (a .gitignore for the build output),
 * on the branch asked for, made from the default branch when the repository
 * has one.
 */
async function firstCommit(token: string, link: GitHubLink, prefix: string): Promise<string> {
  const repo = await call<{ default_branch: string }>(token, "GET", `/repos/${link.repo}`);
  let from: string | null = null;
  try {
    from = (await call<{ object: { sha: string } }>(token, "GET", `/repos/${link.repo}/git/ref/heads/${encodeURIComponent(repo.default_branch)}`)).object.sha;
  } catch {
    // An empty repository: the contents API makes its first commit.
  }
  if (from) {
    await call(token, "POST", `/repos/${link.repo}/git/refs`, { ref: `refs/heads/${link.branch}`, sha: from });
    return from;
  }
  const created = await call<{ commit: { sha: string } }>(token, "PUT", `/repos/${link.repo}/contents/${prefix}.gitignore`, {
    message: "Start a Duet project",
    content: btoa("dist/\n.duet/\nnode_modules/\n"),
    branch: link.branch,
  });
  return created.commit.sha;
}
