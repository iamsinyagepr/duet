// Deploy, as a console docked at the right (like the code panel), in the
// editor's theme: what Deploy does prints here as it happens (the host's
// CLI's own output), and everything is a button (the bar under it, Actions,
// or the buttons a line offers). Deploy puts the
// website on Vercel, Cloudflare or GitHub Pages from this computer, with the
// host's own CLI (vercel, wrangler, gh) signed in as the person (deploy.go).
//
// Review shows what changed since the last deploy, each file as it shipped
// and as it is now, side by side or one under the other, before deploying.
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MdArrowBack, MdClose, MdExpandMore, MdPlayArrow, MdStop } from "react-icons/md";
import {
  commitChanges,
  deployChanges,
  deployDiff,
  deployHistory,
  deployJob,
  getDeploy,
  getGit,
  setupGitHub,
  startDeploy,
  writeCommitMessage,
  type DeployChanges,
  type DeployDiff,
  type DeployHost,
  type DeployJob,
} from "../host/channel";
import { portalRoot } from "../host/portal";
import { counts, fold, splitRows, unifiedRows, type DiffRow } from "./lineDiff";

type Tone = "cmd" | "out" | "ok" | "err" | "dim" | "info" | "warn";
interface Line {
  tone: Tone;
  text: string;
  /** A file: clicked, it's shown in Review. */
  file?: string;
  /** Buttons under the line: each runs a command. */
  actions?: { label: string; command: string; primary?: boolean }[];
  /** Shown as a message (a commit's). */
  quote?: boolean;
}

const HOSTS: { id: DeployHost["id"]; name: string }[] = [
  { id: "vercel", name: "Vercel" },
  { id: "cloudflare", name: "Cloudflare" },
  { id: "github", name: "GitHub Pages" },
];
const ALIASES: Record<string, DeployHost["id"]> = {
  vercel: "vercel",
  cloudflare: "cloudflare",
  cf: "cloudflare",
  workers: "cloudflare",
  wrangler: "cloudflare",
  github: "github",
  gh: "github",
  pages: "github",
  "github-pages": "github",
};
const hostName = (id?: string) => HOSTS.find((host) => host.id === id)?.name ?? id ?? "";

/** Words, with "quoted words" kept together. */
function words(text: string): string[] {
  const out: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) out.push(match[1] ?? match[2] ?? match[3]);
  return out;
}

function ago(when?: string): string {
  if (!when) return "";
  const seconds = Math.max(0, (Date.now() - new Date(when).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} d ago`;
}

const MARK: Record<string, string> = { added: "A", changed: "M", removed: "D" };

/** A line's text, its addresses as links. */
function linked(text: string): ReactNode {
  const parts = text.split(/(https?:\/\/[^\s"'<>()]+)/g);
  return parts.map((part, index) =>
    index % 2 ? (
      <a key={index} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

export function DeployTerminal({ projectName, onClose, onDeployed }: { projectName: string; onClose(): void; onDeployed?(): void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const print = (...more: Line[]) => setLines((all) => [...all, ...more].slice(-2000));
  const [hosts, setHosts] = useState<DeployHost[]>();
  const [job, setJob] = useState<DeployJob>();
  const [changes, setChanges] = useState<DeployChanges>();
  const [lastHost, setLastHost] = useState<DeployHost["id"]>("vercel");
  const [menuOpen, setMenuOpen] = useState(false);
  const [review, setReview] = useState<{ host: string; file?: string }>();
  const screen = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // How many of the running job's log lines are printed already.
  const printed = useRef(0);
  const running = job?.state === "running";

  useEffect(() => {
    screen.current?.scrollTo({ top: screen.current.scrollHeight });
  }, [lines, review]);

  const readChanges = (host = "") =>
    deployChanges(host)
      .then((now) => {
        if (!host) setChanges(now);
        return now;
      })
      .catch(() => undefined);

  // On opening: each answer printed as it comes (the last deploy, what's
  // waiting, a running job's log so far); the hosts' CLIs asked in the background.
  useEffect(() => {
    deployJob()
      .then((current) => {
        if (current.state !== "running") return;
        print({ tone: "cmd", text: `${current.kind} ${current.host} (running)` });
        follow(current);
      })
      .catch(() => {});
    deployHistory()
      .then((history) => {
        const last = history[0];
        if (!last) return print({ tone: "dim", text: "Not deployed from this computer yet." });
        setLastHost(last.host as DeployHost["id"]);
        print({
          tone: last.state === "done" ? "dim" : "warn",
          text: `Last deploy: ${hostName(last.host)}, ${ago(last.when)}, ${last.state === "done" ? "live" + (last.url ? " at " + last.url : "") : "failed: " + (last.problem ?? "")}`,
        });
      })
      .catch(() => {});
    void readChanges().then((now) => now && printWaiting(now));
    getDeploy()
      .then((state) => setHosts(state.hosts))
      .catch(() => {});
  }, []);

  const printWaiting = (now: DeployChanges) => {
    if (!now.deployed) return;
    if (!now.files.length) print({ tone: "ok", text: `Up to date with the deploy to ${hostName(now.host)}.` });
    else
      print({
        tone: "info",
        text: `${now.files.length} ${now.files.length === 1 ? "file has" : "files have"} changed since the deploy to ${hostName(now.host)} (${ago(now.when)}).`,
        actions: [{ label: "Review changes", command: "review" }],
      });
  };

  // A job started (or found running): its log printed as it comes, then how it ended.
  const follow = (started: DeployJob) => {
    printed.current = 0;
    setJob(started);
  };
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      deployJob()
        .then((now) => {
          const log = now.log ?? [];
          if (log.length < printed.current) printed.current = 0;
          if (log.length > printed.current) {
            print(...log.slice(printed.current).map((text) => ({ tone: /error|failed|✘|✗/i.test(text) ? ("err" as const) : ("out" as const), text })));
            printed.current = log.length;
          }
          setJob(now);
          if (now.state === "running") return;
          if (now.state === "done") {
            const done = now.kind === "deploy" ? `Deployed${now.url ? ": " + now.url : "."}` : now.kind === "commit" ? "Committed." : now.kind === "setup" ? "On GitHub." : now.kind === "login" ? "Signed in." : "Installed.";
            print({ tone: "ok", text: done });
          } else {
            print({ tone: "err", text: now.problem || "It didn't work." });
          }
          if (now.kind === "install" || now.kind === "login")
            getDeploy(true)
              .then((state) => setHosts(state.hosts))
              .catch(() => {});
          if (now.kind === "deploy") {
            if (now.state === "done") setLastHost(now.host as DeployHost["id"]);
            onDeployed?.();
          }
          void readChanges();
        })
        .catch(() => {});
    }, 700);
    return () => clearInterval(timer);
  }, [running]);

  const hostState = (id: string) => hosts?.find((host) => host.id === id);
  const fail = (failure: unknown) => print({ tone: "err", text: failure instanceof Error ? failure.message : String(failure) });
  const begin = (work: Promise<DeployJob>) => work.then(follow).catch(fail);
  const hostOf = (word?: string): DeployHost["id"] | undefined => (word ? ALIASES[word.toLowerCase()] : undefined);

  const listChanges = async (host = "") => {
    const now = await readChanges(host);
    if (!now) return print({ tone: "err", text: "Couldn't read what changed." });
    if (!now.deployed) return print({ tone: "dim", text: host ? `Not deployed to ${hostName(host)} from this computer yet.` : "Not deployed from this computer yet: everything is new." });
    print({ tone: "info", text: `Since the deploy to ${hostName(now.host)}, ${ago(now.when)}${now.exact ? "" : " (compared with its commit: it may have had other changes)"}:` });
    if (!now.files.length) return print({ tone: "ok", text: "  nothing changed." });
    print(...now.files.map((file) => ({ tone: (file.state === "removed" ? "err" : file.state === "added" ? "ok" : "warn") as Tone, text: `  ${MARK[file.state]}  ${file.path}`, file: file.path })));
  };

  const run = async (text: string) => {
    const said = text.trim();
    if (!said) return;
    print({ tone: "cmd", text: said });
    const [command, ...args] = words(said);
    const busy = () => {
      if (!running) return false;
      print({ tone: "warn", text: "Something is running: wait for it, or stop it." });
      return true;
    };
    switch (command.toLowerCase()) {
      case "clear":
      case "cls":
        setLines([]);
        return;
      case "deploy": {
        if (busy()) return;
        // deploy [host] [-m "message"]: the message is the word after -m, the host the other.
        const at = args.indexOf("-m");
        const message = at >= 0 ? (args[at + 1] ?? "") : "";
        const named = args.filter((arg, index) => arg !== "-m" && (at < 0 || index !== at + 1));
        const host = named.length ? hostOf(named[0]) : lastHost;
        if (!host) return print({ tone: "err", text: "deploy vercel, deploy cloudflare or deploy github" });
        setLastHost(host);
        const state = hostState(host);
        if (state && !state.installed)
          return print({ tone: "warn", text: `${state.cli} isn't installed on this computer.`, actions: [{ label: `Install ${state.cli}`, command: `install ${host}`, primary: true }] });
        if (state && !state.signedIn)
          return print({ tone: "warn", text: `Sign in to ${state.name} first: it opens in your browser.`, actions: [{ label: `Sign in to ${state.name}`, command: `login ${host}`, primary: true }] });
        return begin(startDeploy("deploy", host, message));
      }
      case "install":
      case "login": {
        if (busy()) return;
        const host = hostOf(args[0]);
        if (!host) return print({ tone: "err", text: `${command} vercel, ${command} cloudflare or ${command} github` });
        return begin(startDeploy(command as "install" | "login", host));
      }
      case "stop":
        if (!running) return print({ tone: "dim", text: "Nothing is running." });
        return begin(startDeploy("stop"));
      case "status": {
        print({ tone: "dim", text: "Asking each host's CLI…" });
        const state = await getDeploy(true).catch((failure: unknown) => (fail(failure), undefined));
        if (state) {
          setHosts(state.hosts);
          for (const host of state.hosts)
            print({
              tone: host.installed && host.signedIn ? "ok" : "warn",
              text: `${host.name}: ${host.installed ? `${host.cli} installed` : `${host.cli} not installed`}, ${host.signedIn ? `signed in${host.account ? " as " + host.account : ""}` : "not signed in"}`,
              actions: !host.installed ? [{ label: `Install ${host.cli}`, command: `install ${host.id}` }] : !host.signedIn ? [{ label: `Sign in to ${host.name}`, command: `login ${host.id}` }] : undefined,
            });
        }
        const git = await getGit().catch(() => undefined);
        if (git?.repo) print({ tone: "info", text: `Git: ${git.branch}${git.github ? " on " + git.github : ""}, ${git.changes.length} uncommitted, ${git.ahead} to push` });
        else print({ tone: "dim", text: "Git: none yet.", actions: [{ label: "Set up GitHub", command: "setup github" }] });
        const now = await readChanges();
        if (now) printWaiting(now);
        return;
      }
      case "history": {
        const records = await deployHistory().catch((failure: unknown) => (fail(failure), undefined));
        if (!records) return;
        if (!records.length) return print({ tone: "dim", text: "No deploys from this computer yet." });
        print({ tone: "info", text: `${records.length} ${records.length === 1 ? "deploy" : "deploys"}, newest first:` });
        print(
          ...records.slice(0, 30).map((record) => ({
            tone: (record.state === "done" ? "ok" : "err") as Tone,
            text: `${record.state === "done" ? "✓" : "✗"} ${hostName(record.host)}, ${ago(record.when)}, ${record.took}s${record.commit ? ` · ${record.commit}${record.dirty ? "+" : ""} ${record.message ?? ""}` : ""}${record.state === "done" ? (record.url ? `\n   ${record.url}` : "") : `\n   ${record.problem ?? ""}`}`,
          })),
        );
        return;
      }
      case "changes":
        return listChanges(hostOf(args[0]) ?? "");
      case "review": {
        const host = hostOf(args[0]) ?? "";
        const now = await readChanges(host);
        if (!now?.deployed) return print({ tone: "dim", text: "Not deployed from this computer yet: there's nothing to compare with." });
        if (!now.files.length) return print({ tone: "ok", text: `Nothing changed since the deploy to ${hostName(now.host)}.` });
        setReview({ host });
        return;
      }
      case "diff": {
        if (!args[0]) return print({ tone: "err", text: "diff <file>, as changes lists it" });
        setReview({ host: "", file: args[0].replace(/\\/g, "/") });
        return;
      }
      case "commit": {
        if (busy()) return;
        // commit "message": commit and push; commit alone: a message first, offered.
        const message = args.join(" ").trim();
        if (message) return begin(commitChanges(message, true));
        const git = await getGit().catch((failure: unknown) => (fail(failure), undefined));
        if (!git) return;
        if (!git.repo) return print({ tone: "dim", text: "The project isn't in git yet.", actions: [{ label: "Set up GitHub", command: "setup github" }] });
        if (!git.changes.length) return print({ tone: "ok", text: "Nothing to commit." + (git.ahead ? ` ${git.ahead} to push.` : "") });
        let written = "";
        if (git.claude) {
          print({ tone: "dim", text: `Claude is writing a message for ${git.changes.length} changed ${git.changes.length === 1 ? "file" : "files"}…` });
          written = await writeCommitMessage().catch(() => "");
        }
        if (!written) {
          const names = git.changes.map((change) => change.path.slice(change.path.lastIndexOf("/") + 1));
          written = `Update ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
        }
        const quoted = `"${written.replace(/"/g, "'")}"`;
        print(
          { tone: "info", text: written, quote: true },
          {
            tone: "dim",
            text: "",
            actions: [
              { label: "Commit and push", command: `commit ${quoted}`, primary: true },
              { label: `Commit and deploy to ${hostName(lastHost)}`, command: `deploy ${lastHost} -m ${quoted}` },
              { label: "Another message", command: "commit" },
            ],
          },
        );
        return;
      }
      case "setup": {
        if (busy()) return;
        if ((args[0] ?? "github").toLowerCase() !== "github") return print({ tone: "err", text: "setup github [--public]" });
        return begin(setupGitHub(!args.includes("--public")));
      }
      default:
        print({ tone: "err", text: `${command}: not a command.` });
    }
  };

  // Actions: outside it, or Escape, closes it.
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: Event) => {
      if (!event.composedPath().includes(menu.current as EventTarget)) setMenuOpen(false);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [menuOpen]);
  const pick = (command: string) => {
    setMenuOpen(false);
    void run(command);
  };

  const keyDown = (event: KeyboardEvent) => {
    // Keys typed here are the terminal's, not the page's shortcuts.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (menuOpen) setMenuOpen(false);
      else if (review) setReview(undefined);
      else onClose();
    }
  };
  const waiting = changes?.deployed ? changes.files.length : undefined;

  return createPortal(
    <aside className={"duet-code-panel duet-term" + (review ? " is-reviewing" : "")} aria-label="Deploy" onKeyDown={keyDown}>
      <header className="duet-term-head">
        <strong>Deploy</strong>
        {running ? (
          <button type="button" className="duet-term-run is-stop" onClick={() => void run("stop")} title="Stop">
            <MdStop aria-hidden="true" /> Stop
          </button>
        ) : (
          <button type="button" className="duet-term-run is-primary" onClick={() => void run(`deploy ${lastHost}`)}>
            <MdPlayArrow aria-hidden="true" /> Deploy to {hostName(lastHost)}
          </button>
        )}
        <div className="duet-term-menu" ref={menu}>
          <button type="button" className="duet-term-actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
            Actions <MdExpandMore aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="duet-term-list" role="menu">
              {HOSTS.map((host) => {
                const state = hostState(host.id);
                const note = !state ? "" : !state.installed ? "not installed" : !state.signedIn ? "not signed in" : state.account;
                return (
                  <button key={host.id} type="button" role="menuitem" disabled={running} onClick={() => pick(`deploy ${host.id}`)}>
                    <span>Deploy to {host.name}</span>
                    <small>{note}</small>
                  </button>
                );
              })}
              <hr />
              <button type="button" role="menuitem" onClick={() => pick("review")}>
                <span>Review changes</span>
                <small>{waiting === undefined ? "" : waiting ? `${waiting} ${waiting === 1 ? "file" : "files"}` : "none"}</small>
              </button>
              <button type="button" role="menuitem" onClick={() => pick("history")}>
                <span>History</span>
              </button>
              <button type="button" role="menuitem" onClick={() => pick("status")}>
                <span>Status</span>
                <small>CLIs, sign-in, git</small>
              </button>
              <hr />
              {HOSTS.map((host) => {
                const state = hostState(host.id);
                if (!state || (state.installed && state.signedIn)) return null;
                return (
                  <button key={host.id} type="button" role="menuitem" disabled={running} onClick={() => pick(`${state.installed ? "login" : "install"} ${host.id}`)}>
                    <span>{state.installed ? `Sign in to ${host.name}` : `Install ${state.cli}`}</span>
                  </button>
                );
              })}
              <button type="button" role="menuitem" disabled={running} onClick={() => pick("commit")}>
                <span>Commit changes</span>
                <small>a message by Claude</small>
              </button>
              <button type="button" role="menuitem" disabled={running} onClick={() => pick("setup github")}>
                <span>Set up GitHub</span>
                <small>a private repo</small>
              </button>
              <hr />
              <button type="button" role="menuitem" onClick={() => pick("clear")}>
                <span>Clear</span>
              </button>
            </div>
          )}
        </div>
        <span className="duet-code-spacer" />
        <button type="button" className="duet-term-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <MdClose aria-hidden="true" />
        </button>
      </header>
      {review ? (
        <Review
          host={review.host}
          first={review.file}
          onBack={() => setReview(undefined)}
          onDeploy={(host) => {
            setReview(undefined);
            void run(`deploy ${host}`);
          }}
          running={running}
        />
      ) : (
        <>
          <div className="duet-term-screen" ref={screen}>
            {lines.length === 0 && <div className="duet-term-line is-dim">{projectName}</div>}
            {lines.map((line, index) => (
              <div key={index} className={"duet-term-line is-" + line.tone + (line.quote ? " duet-term-message" : "")}>
                {line.file ? (
                  <button type="button" className="duet-term-file" onClick={() => setReview({ host: "", file: line.file })}>
                    {line.text}
                  </button>
                ) : (
                  linked(line.text)
                )}
                {line.actions && (
                  <div className="duet-term-actionsrow">
                    {line.actions.map((action) => (
                      <button key={action.label} type="button" className={action.primary ? "is-primary" : undefined} disabled={running} onClick={() => void run(action.command)}>
                        {action.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {running && <div className="duet-term-line is-dim duet-term-busy">{job?.kind === "deploy" ? `deploying to ${hostName(job.host)}` : job?.kind}…</div>}
          </div>
          <div className="duet-term-tools" role="toolbar" aria-label="Deploy">
            <button type="button" onClick={() => void run("review")} title="What changed since the last deploy, before and after">
              Review changes {!!waiting && <span className="duet-term-count">{waiting}</span>}
            </button>
            <button type="button" disabled={running} onClick={() => void run("commit")}>
              Commit
            </button>
            <button type="button" onClick={() => void run("history")}>
              History
            </button>
            <button type="button" onClick={() => void run("status")}>
              Status
            </button>
            <span className="duet-code-spacer" />
            <button type="button" onClick={() => setLines([])} title="Clear the screen">
              Clear
            </button>
          </div>
        </>
      )}
    </aside>,
    portalRoot(),
  );
}

/** What changed since the last deploy: the files, and the one picked before and after. */
function Review({ host, first, onBack, onDeploy, running }: { host: string; first?: string; onBack(): void; onDeploy(host: string): void; running: boolean }) {
  const [changes, setChanges] = useState<DeployChanges>();
  const [file, setFile] = useState(first);
  const [diff, setDiff] = useState<DeployDiff | { problem: string }>();
  const [layout, setLayout] = useState<"split" | "unified">(() => (localStorage.getItem("duet-editor:diff-layout") === "unified" ? "unified" : "split"));
  const [open, setOpen] = useState<Set<number>>(new Set());
  useEffect(() => localStorage.setItem("duet-editor:diff-layout", layout), [layout]);

  useEffect(() => {
    deployChanges(host)
      .then((now) => {
        setChanges(now);
        setFile((picked) => picked ?? now.files[0]?.path);
      })
      .catch((failure: unknown) => setDiff({ problem: failure instanceof Error ? failure.message : String(failure) }));
  }, [host]);
  useEffect(() => {
    if (!file) return;
    // Another file picked before this one's answer came: that answer is dropped.
    let current = true;
    setDiff(undefined);
    setOpen(new Set());
    deployDiff(file, host)
      .then((answer) => current && setDiff(answer))
      .catch((failure: unknown) => current && setDiff({ problem: failure instanceof Error ? failure.message : String(failure) }));
    return () => {
      current = false;
    };
  }, [file, host]);

  const rows = useMemo<DiffRow[]>(() => {
    if (!diff || "problem" in diff || diff.binary || diff.tooLarge) return [];
    return layout === "split" ? splitRows(diff.before, diff.after) : unifiedRows(diff.before, diff.after);
  }, [diff, layout]);
  const shown = useMemo(() => fold(rows, open), [rows, open]);
  const tally = counts(rows);
  const index = changes?.files.findIndex((each) => each.path === file) ?? -1;
  const step = (by: number) => {
    const files = changes?.files ?? [];
    if (files.length) setFile(files[(index + by + files.length) % files.length].path);
  };
  const deployHost = changes?.host ?? (host || "vercel");

  return (
    <div className="duet-review">
      <div className="duet-review-bar">
        <button type="button" onClick={onBack} title="Back to the terminal (Esc)">
          <MdArrowBack aria-hidden="true" /> Terminal
        </button>
        <span className="duet-review-since">
          {changes?.deployed
            ? `Since the deploy to ${hostName(changes.host)}, ${ago(changes.when)}${changes.exact ? "" : " (compared with its commit)"}`
            : changes
              ? "Not deployed yet"
              : "Reading…"}
        </span>
        <span className="duet-code-spacer" />
        <div className="duet-review-layout" role="radiogroup" aria-label="Layout">
          {(["split", "unified"] as const).map((each) => (
            <button key={each} type="button" role="radio" aria-checked={layout === each} onClick={() => setLayout(each)}>
              {each === "split" ? "Side by side" : "Unified"}
            </button>
          ))}
        </div>
        <button type="button" className="is-primary" disabled={running} onClick={() => onDeploy(deployHost)}>
          <MdPlayArrow aria-hidden="true" /> Deploy to {hostName(deployHost)}
        </button>
      </div>
      <div className="duet-review-main">
        <ul className="duet-review-files" aria-label="Changed files">
          {changes?.files.map((each) => (
            <li key={each.path}>
              <button type="button" className={"is-" + each.state + (each.path === file ? " is-picked" : "")} onClick={() => setFile(each.path)} title={each.path}>
                <b>{MARK[each.state]}</b>
                <span>{each.path.slice(each.path.lastIndexOf("/") + 1)}</span>
                <small>{each.path.includes("/") ? each.path.slice(0, each.path.lastIndexOf("/")) : ""}</small>
              </button>
            </li>
          ))}
          {changes && !changes.files.length && <li className="duet-review-none">Nothing changed.</li>}
        </ul>
        <section className="duet-review-diff" aria-label={file ? `${file}, before and after` : "A file"}>
          {file && (
            <div className="duet-review-filehead">
              <button type="button" onClick={() => step(-1)} aria-label="The file before" title="The file before">
                ‹
              </button>
              <code>{file}</code>
              <button type="button" onClick={() => step(1)} aria-label="The file after" title="The file after">
                ›
              </button>
              <span className="duet-code-spacer" />
              {rows.length > 0 && (
                <span className="duet-review-tally">
                  <i className="is-added">+{tally.added}</i> <i className="is-removed">−{tally.removed}</i>
                </span>
              )}
            </div>
          )}
          {layout === "split" && rows.length > 0 && (
            <div className="duet-review-cols">
              <span>Deployed</span>
              <span>Now</span>
            </div>
          )}
          <div className="duet-review-body">
            {!diff ? (
              <p className="duet-review-note">{file ? "Reading…" : ""}</p>
            ) : "problem" in diff ? (
              <p className="duet-review-note">{diff.problem}</p>
            ) : diff.binary ? (
              <p className="duet-review-note">{diff.added ? "Added" : diff.removed ? "Removed" : "Changed"}: not text, so there's no line-by-line comparison.</p>
            ) : diff.tooLarge ? (
              <p className="duet-review-note">Too large to compare here.</p>
            ) : rows.length === 0 ? (
              <p className="duet-review-note">The same, apart from line endings.</p>
            ) : (
              <table className={"duet-diff is-" + layout}>
                {layout === "split" ? (
                  <colgroup>
                    <col style={{ width: 48 }} />
                    <col />
                    <col style={{ width: 48 }} />
                    <col />
                  </colgroup>
                ) : (
                  <colgroup>
                    <col style={{ width: 48 }} />
                    <col style={{ width: 48 }} />
                    <col />
                  </colgroup>
                )}
                <tbody>
                  {shown.map((row, at) =>
                    row.kind === "fold" ? (
                      <tr key={"fold" + row.start} className="is-fold">
                        <td colSpan={layout === "split" ? 4 : 3}>
                          <button type="button" onClick={() => setOpen((all) => new Set(all).add(row.start!))}>
                            ⋯ {row.hidden} unchanged {row.hidden === 1 ? "line" : "lines"}
                          </button>
                        </td>
                      </tr>
                    ) : layout === "split" ? (
                      <tr key={at} className={"is-" + row.kind}>
                        <td className="duet-diff-no">{row.left?.no}</td>
                        <td className={"duet-diff-text" + (row.left && row.kind !== "same" ? " is-old" : row.left ? "" : " is-empty")}>{row.left?.text}</td>
                        <td className="duet-diff-no">{row.right?.no}</td>
                        <td className={"duet-diff-text" + (row.right && row.kind !== "same" ? " is-new" : row.right ? "" : " is-empty")}>{row.right?.text}</td>
                      </tr>
                    ) : (
                      <tr key={at} className={"is-" + row.kind}>
                        <td className="duet-diff-no">{row.left?.no}</td>
                        <td className="duet-diff-no">{row.right?.no}</td>
                        <td className={"duet-diff-text" + (row.kind === "removed" ? " is-old" : row.kind === "added" ? " is-new" : "")}>
                          <span className="duet-diff-sign">{row.kind === "removed" ? "−" : row.kind === "added" ? "+" : " "}</span>
                          {(row.left ?? row.right)?.text}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
