import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { MdOutlineCloudDownload, MdOutlineCloudUpload, MdOutlineCommit, MdRefresh } from "react-icons/md";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { Button } from "../../../../components/ui";
import { useStudio } from "../../../../functions/studio/studio-context/index";
import { pull, push, validRepo, type GitHubLink, type PullResult } from "../../../../lib/studio/github";
import { isFolderProjectFile, projectFolderFiles, readProjectFolder } from "../../../../lib/studio/projectFolder";
import { withFolder } from "../../../../lib/studio/folderSync";
import type { StudioProject } from "../../../../lib/studio/types";
import { platform } from "../../../../platform";
import type { GitStatus } from "../../../../platform/types";

/** Where the person's GitHub token is kept: this browser (or the desktop's keychain) only. */
export const GITHUB_TOKEN_KEY = "duet.studio.github-token";

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * A project's source control, on the person's own terms. On the desktop, for
 * a project in a folder: their own git (status, diff, commit, push, pull),
 * authenticated however their git already is. In a browser, which can't run
 * git: commits to their own GitHub repository with a token they keep in
 * Settings. Nothing goes anywhere they didn't ask.
 */
export function SourceControlDialog({ project, onClose }: { project: StudioProject; onClose: () => void }) {
  const git = platform().git;
  const local = Boolean(git && project.folder);
  return (
    <StudioDialog title="Source control" description={project.name} onClose={onClose} wide>
      {local ? <GitPanel folder={project.folder!.id} /> : <GitHubPanel project={project} />}
      <div className="studio-dialog-actions">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </StudioDialog>
  );
}

/** The desktop: git in the project's folder. */
function GitPanel({ folder }: { folder: string }) {
  const git = platform().git!;
  const [status, setStatus] = useState<GitStatus>();
  const [installed, setInstalled] = useState<boolean>();
  const [message, setMessage] = useState("");
  const [remote, setRemote] = useState("");
  const [diff, setDiff] = useState<{ path: string; text: string }>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string }>();

  const refresh = useCallback(async () => {
    try {
      setInstalled(await git.available());
      setStatus(await git.status(folder));
    } catch (error) {
      setNote({ ok: false, text: describe(error) });
    }
  }, [git, folder]);
  useEffect(() => void refresh(), [refresh]);

  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setNote(undefined);
    try {
      const said = await work();
      setNote({ ok: true, text: said?.trim() || "Done." });
    } catch (error) {
      // git's own words: what went wrong is best said by it.
      setNote({ ok: false, text: describe(error) });
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  if (installed === false)
    return (
      <p className="studio-muted">
        Git isn't installed on this computer. Install it from git-scm.com, then open this again. Your project is already plain files in its
        folder: you can also commit it with any git tool you like.
      </p>
    );
  if (!status) return <p className="studio-muted">Reading the folder's git…</p>;
  if (!status.repo)
    return (
      <div className="grid gap-3">
        <p className="studio-muted">This folder isn't a git repository yet. Start one here, then commit and push to any remote you choose.</p>
        <div>
          <Button disabled={busy} onClick={() => void run(() => git.init(folder))}>
            Initialize git
          </Button>
        </div>
        {note && <p className={note.ok ? "studio-muted" : "studio-error"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
      </div>
    );
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <strong>{status.branch ?? "(no branch)"}</strong>
        <span className="studio-muted">
          {status.remote ? `→ ${status.remote}` : "no remote"}
          {status.ahead !== null && ` · ${status.ahead} to push, ${status.behind} to pull`}
        </span>
        <button type="button" className="studio-icon-button" aria-label="Refresh" onClick={() => void refresh()}>
          <MdRefresh />
        </button>
      </div>
      {!status.remote && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => git.setRemote(folder, remote));
          }}
        >
          <input className="studio-input flex-1" placeholder="Remote address: https://github.com/you/project.git or git@…" value={remote} onChange={(e) => setRemote(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={busy || !remote.trim()}>
            Add remote
          </Button>
        </form>
      )}
      <div>
        <h3 className="text-sm font-semibold">Changes {status.changes.length ? `(${status.changes.length})` : ""}</h3>
        {status.changes.length ? (
          <ul className="grid gap-1 text-sm">
            {status.changes.map((change) => (
              <li key={change.path} className="flex items-center gap-2">
                <code className="w-4">{change.status}</code>
                <button
                  type="button"
                  className="truncate text-left underline-offset-2 hover:underline"
                  onClick={() => void git.diff(folder, change.path).then((text) => setDiff({ path: change.path, text }), (e) => setNote({ ok: false, text: describe(e) }))}
                >
                  {change.path}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="studio-muted text-sm">Nothing to commit: the folder matches the last commit.</p>
        )}
      </div>
      {diff && (
        <pre className="max-h-64 overflow-auto rounded-md bg-black/5 p-2 text-xs dark:bg-white/5" aria-label={`Changes to ${diff.path}`}>
          {diff.text || "(no difference)"}
        </pre>
      )}
      <textarea className="studio-input" rows={2} placeholder="Commit message" value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !status.changes.length || !message.trim()} onClick={() => void run(async () => {
          const said = await git.commit(folder, message, []);
          setMessage("");
          return said;
        })}>
          <MdOutlineCommit /> Commit
        </Button>
        <Button variant="secondary" disabled={busy || !status.remote} onClick={() => void run(() => git.push(folder))}>
          <MdOutlineCloudUpload /> Push
        </Button>
        <Button variant="secondary" disabled={busy || !status.remote} onClick={() => void run(() => git.pull(folder))}>
          <MdOutlineCloudDownload /> Pull
        </Button>
      </div>
      {note && (
        <pre className={`whitespace-pre-wrap text-sm ${note.ok ? "studio-muted" : "studio-error"}`} role={note.ok ? "status" : "alert"}>
          {note.text}
        </pre>
      )}
      <p className="studio-muted text-xs">
        Studio runs your own git here, signed in however it already is (your credential helper or SSH keys). A pull that git can't merge is
        left for you to settle in your terminal or editor.
      </p>
    </div>
  );
}

/** A browser: commits to the person's own GitHub repository, with their token. */
function GitHubPanel({ project }: { project: StudioProject }) {
  const studio = useStudio();
  const token = platform().secrets.get(GITHUB_TOKEN_KEY);
  const [repo, setRepo] = useState(project.github?.repo ?? "");
  const [branch, setBranch] = useState(project.github?.branch ?? "main");
  const [dir, setDir] = useState(project.github?.dir ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string }>();
  const [pending, setPending] = useState<PullResult>();
  const [choices, setChoices] = useState<Record<string, "ours" | "theirs">>({});
  const link: GitHubLink = useMemo(
    () => ({ ...(project.github ?? {}), repo: repo.trim(), branch: branch.trim() || "main", dir: dir.trim() }),
    [project.github, repo, branch, dir],
  );
  // A link that changed where it points starts over: no base from elsewhere.
  const sameTarget = project.github && project.github.repo === link.repo && project.github.branch === link.branch && project.github.dir === link.dir;
  const target: GitHubLink = sameTarget ? link : { repo: link.repo, branch: link.branch, dir: link.dir };
  const files = () => projectFolderFiles(project);

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setNote(undefined);
    try {
      setNote({ ok: true, text: await work() });
    } catch (error) {
      setNote({ ok: false, text: describe(error) });
    } finally {
      setBusy(false);
    }
  };

  /** The project as these files have it, saved with where it now stands on GitHub. */
  const apply = async (next: { path: string; content: string }[], head: string | null, base: Record<string, string>) => {
    const read = readProjectFolder(next, project.name);
    await studio.saveProject({ ...withFolder(project, read), github: { ...target, head: head ?? undefined, base } }, "Pulled from GitHub");
  };

  if (!token)
    return (
      <p className="studio-muted">
        To push this project to your own GitHub repository from the browser, add a GitHub token in <Link to="/settings">Settings</Link>. It's
        kept in this browser only. Or save the project to a folder and commit it with git yourself: it's plain files.
      </p>
    );
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="studio-field">
          Repository
          <input value={repo} placeholder="you/my-site" onChange={(e) => setRepo(e.target.value)} />
        </label>
        <label className="studio-field">
          Branch
          <input value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
        <label className="studio-field">
          Folder in the repo
          <input value={dir} placeholder="(its root)" onChange={(e) => setDir(e.target.value)} />
        </label>
      </div>
      <textarea className="studio-input" rows={2} placeholder="Commit message" value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || !validRepo(target.repo)}
          onClick={() =>
            void run(async () => {
              const done = await push(token, target, files(), message);
              await studio.saveProject({ ...project, github: { ...target, head: done.head, base: done.base } }, "Pushed to GitHub");
              setMessage("");
              return done.changed ? `Pushed ${done.changed} file${done.changed === 1 ? "" : "s"} to ${target.repo} (${target.branch}).` : "Nothing new to push.";
            })
          }
        >
          <MdOutlineCloudUpload /> Commit and push
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !validRepo(target.repo)}
          onClick={() =>
            void run(async () => {
              const result = await pull(token, target, files(), isFolderProjectFile);
              if (!result.head) return `${target.branch} has no commits yet: push to start it.`;
              if (result.conflicts.length) {
                setPending(result);
                setChoices(Object.fromEntries(result.conflicts.map((c) => [c.path, "ours"])));
                return `${result.conflicts.length} file${result.conflicts.length === 1 ? "" : "s"} changed both here and on GitHub: choose below.`;
              }
              await apply(result.files, result.head, result.base);
              return `Up to date with ${target.repo} (${target.branch}).`;
            })
          }
        >
          <MdOutlineCloudDownload /> Pull
        </Button>
      </div>
      {pending && (
        <div className="grid gap-2 rounded-md border border-current/15 p-3">
          <h3 className="text-sm font-semibold">Changed on both sides</h3>
          {pending.conflicts.map((conflict) => (
            <div key={conflict.path} className="flex flex-wrap items-center gap-3 text-sm">
              <code className="flex-1 truncate">{conflict.path}</code>
              {(["ours", "theirs"] as const).map((side) => (
                <label key={side} className="inline-flex items-center gap-1">
                  <input type="radio" name={conflict.path} checked={choices[conflict.path] === side} onChange={() => setChoices((all) => ({ ...all, [conflict.path]: side }))} />
                  {side === "ours" ? "Keep mine" : "Take theirs"}
                </label>
              ))}
            </div>
          ))}
          <div>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const chosen = pending.conflicts.flatMap((c) => {
                    const content = choices[c.path] === "theirs" ? c.theirs : c.ours;
                    return content === null ? [] : [{ path: c.path, content }];
                  });
                  await apply([...pending.files, ...chosen], pending.head, pending.base);
                  setPending(undefined);
                  return "Merged. Files where you kept yours will go up with your next push.";
                })
              }
            >
              Use these
            </Button>
          </div>
        </div>
      )}
      {note && <p className={note.ok ? "studio-muted" : "studio-error"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
      <p className="studio-muted text-xs">
        Commits go straight to your repository through GitHub's API with your token. Nothing passes through Duet or anyone else.
      </p>
    </div>
  );
}
