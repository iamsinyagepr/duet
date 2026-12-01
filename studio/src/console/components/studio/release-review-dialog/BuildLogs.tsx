import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { MdCancel, MdCheckCircle, MdClose, MdRadioButtonUnchecked, MdRemoveCircleOutline } from "react-icons/md";
import { ApiError, api } from "../../../../api/client";
import type { RailwayLogLine, StorefrontBuild, StorefrontBuildJob } from "../../../../api/types";
import { Problem } from "../../../../components/dashboard";
import { ModalDrawer } from "../../drawer/ModalDrawer";
import { TabButton } from "../config-dialog/TabButton";

type Tab = "build" | "deploy";

/**
 * A build's logs, in a drawer: its jobs on GitHub with their steps and each
 * job's log (the part that failed first), and for a website, its deployment
 * on Railway with Railway's own build and deploy logs. Kept up to date while
 * the build runs.
 */
export function BuildLogs({ businessId, build, onClose }: { businessId: string; build: StorefrontBuild; onClose: () => void }) {
  const web = build.platform === "web" || build.platform === "all";
  const [tab, setTab] = useState<Tab>("build");
  return (
    <ModalDrawer label="Build logs" onClose={onClose} wide>
      <header className="flex items-center gap-3 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Build logs</h2>
          <p className="truncate text-xs text-steel">
            {build.app_name} · {new Date(build.created_at).toLocaleString()}
          </p>
        </div>
        {web && (
          <nav aria-label="Logs" className="ml-auto flex gap-1">
            <TabButton active={tab === "build"} onClick={() => setTab("build")}>
              Build
            </TabButton>
            <TabButton active={tab === "deploy"} onClick={() => setTab("deploy")}>
              Deploy
            </TabButton>
          </nav>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className={`${web ? "" : "ml-auto"} rounded-lg p-2 text-steel hover:bg-canvas hover:text-ink`}>
          <MdClose aria-hidden="true" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === "build" ? <BuildTab build={build} /> : <DeployTab businessId={businessId} running={build.status === "queued" || build.status === "building"} />}
      </div>
    </ModalDrawer>
  );
}

const running = (build: StorefrontBuild) => build.status === "queued" || build.status === "building";

function BuildTab({ build }: { build: StorefrontBuild }) {
  const logs = useQuery({
    queryKey: ["storefront-build-logs", build.id],
    queryFn: () => api.storefrontBuildLogs(build.id),
    refetchInterval: running(build) ? 5000 : false,
    retry: false,
  });
  const [picked, setPicked] = useState<number | null>(null);
  const jobs = logs.data?.jobs ?? [];
  // The job that failed, else the first.
  const job = jobs.find((j) => j.id === picked) ?? jobs.find((j) => j.conclusion === "failure") ?? jobs[0];

  if (logs.isPending) return <p className="p-4 text-xs text-steel">Reading the build's logs…</p>;
  if (logs.isError) return <div className="p-4"><Problem>{logs.error.message}</Problem></div>;
  if (logs.data.local) return <p className="p-4 text-sm text-steel">This build ran on your computer: its log is in the Claude panel there.</p>;
  if (!job) return <p className="p-4 text-sm text-steel">{running(build) ? "Waiting for GitHub to start the build…" : "This build has no logs."}</p>;

  return (
    <div className="grid min-h-0 flex-1 md:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="overflow-y-auto border-b border-hairline p-3 md:border-b-0 md:border-r">
        {jobs.map((j) => (
          <div key={j.id} className="mb-3">
            <button
              type="button"
              onClick={() => setPicked(j.id)}
              aria-pressed={j.id === job.id}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium ${j.id === job.id ? "bg-canvas" : "hover:bg-canvas"}`}
            >
              <StatusIcon status={j.status} conclusion={j.conclusion} />
              {j.name}
            </button>
            <ol className="mt-1 space-y-0.5 pl-3">
              {j.steps.map((step) => (
                <li key={step.number} className={`flex items-center gap-2 text-xs ${step.conclusion === "failure" ? "text-danger" : "text-steel"}`}>
                  <StatusIcon status={step.status} conclusion={step.conclusion} small />
                  <span className="truncate">{step.name}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </aside>
      <JobLog key={job.id} buildId={build.id} job={job} />
    </div>
  );
}

function JobLog({ buildId, job }: { buildId: string; job: StorefrontBuildJob }) {
  const done = job.status === "completed";
  const log = useQuery({
    queryKey: ["storefront-job-log", buildId, job.id, done],
    queryFn: () => api.storefrontJobLog(buildId, job.id),
    enabled: done,
    retry: (count, error) => error instanceof ApiError && error.code === "log_pending" && count < 6,
    retryDelay: 5000,
    staleTime: Infinity,
  });
  if (!done) return <p className="p-4 text-sm text-steel">{job.name} is still running. Its log is ready once it ends.</p>;
  if (log.isPending) return <p className="p-4 text-xs text-steel">Reading {job.name}'s log…</p>;
  if (log.isError) return <div className="p-4"><Problem>{log.error.message}</Problem></div>;
  return <LogView lines={parseGitHubLog(log.data.text)} />;
}

function DeployTab({ businessId, running }: { businessId: string; running: boolean }) {
  const deployment = useQuery({
    queryKey: ["storefront-web-deployment", businessId],
    queryFn: () => api.storefrontWebDeployment(businessId),
    refetchInterval: running ? 5000 : false,
    retry: false,
  });
  const [which, setWhich] = useState<"build" | "deploy">("build");
  if (deployment.isPending) return <p className="p-4 text-xs text-steel">Reading the website's deployment…</p>;
  if (deployment.isError) return <div className="p-4"><Problem>{deployment.error.message}</Problem></div>;
  const d = deployment.data.deployment;
  if (!d) return <p className="p-4 text-sm text-steel">The website hasn't been deployed to Railway yet. Its first successful build deploys it.</p>;
  const lines = (which === "build" ? deployment.data.build_logs : deployment.data.deploy_logs).map(railwayLine);
  const failed = d.status === "FAILED" || d.status === "CRASHED";
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-2 text-xs">
        <span className={`rounded-full px-2 py-0.5 ${d.status === "SUCCESS" ? "bg-accent/15" : failed ? "bg-danger/15 text-danger" : "bg-chart-amber/15"}`}>{deploymentStatus(d.status)}</span>
        <span className="text-steel">Latest deployment · {new Date(d.created_at).toLocaleString()}</span>
        <span className="ml-auto flex gap-1">
          <TabButton active={which === "build"} onClick={() => setWhich("build")}>
            Build logs
          </TabButton>
          <TabButton active={which === "deploy"} onClick={() => setWhich("deploy")}>
            Deploy logs
          </TabButton>
        </span>
      </div>
      {lines.length ? <LogView lines={lines} /> : <p className="p-4 text-sm text-steel">Nothing logged yet.</p>}
    </>
  );
}

const DEPLOYMENT_STATUS: Record<string, string> = {
  SUCCESS: "Live",
  FAILED: "Failed",
  CRASHED: "Crashed",
  BUILDING: "Building",
  DEPLOYING: "Deploying",
  INITIALIZING: "Starting",
  QUEUED: "Queued",
  WAITING: "Waiting",
  REMOVED: "Replaced",
  SLEEPING: "Sleeping",
};
const deploymentStatus = (status: string) => DEPLOYMENT_STATUS[status] ?? status.toLowerCase();

/** A line as the log view shows it. */
interface Line {
  time: string;
  text: string;
  kind: "plain" | "group" | "error" | "warning" | "command";
}

/**
 * GitHub's job log as lines: each starts with its timestamp, and markers say
 * which open a step (##[group]), fail (##[error]) or warn (##[warning]).
 */
export function parseGitHubLog(text: string): Line[] {
  const out: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = /^(\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)\.\d+Z) ?(.*)$/.exec(raw);
    const time = match ? match[2] : "";
    let body = match ? match[3] : raw;
    let kind: Line["kind"] = "plain";
    if (body.startsWith("##[endgroup]")) continue;
    if (body.startsWith("##[group]")) (kind = "group"), (body = body.slice(9));
    else if (body.startsWith("##[error]")) (kind = "error"), (body = body.slice(9));
    else if (body.startsWith("##[warning]")) (kind = "warning"), (body = body.slice(11));
    else if (body.startsWith("[command]")) (kind = "command"), (body = body.slice(9));
    if (!body && !time) continue;
    out.push({ time, text: body, kind });
  }
  return out;
}

function railwayLine(line: RailwayLogLine): Line {
  const at = new Date(line.timestamp);
  const time = Number.isNaN(at.getTime()) ? "" : at.toLocaleTimeString([], { hour12: false });
  const severity = (line.severity ?? "").toLowerCase();
  return { time, text: line.message, kind: severity === "error" ? "error" : severity === "warn" || severity === "warning" ? "warning" : "plain" };
}

const LINE_CLASS: Record<Line["kind"], string> = {
  plain: "",
  group: "mt-2 font-semibold text-ink",
  error: "bg-danger/10 text-danger",
  warning: "text-chart-amber",
  command: "text-accent",
};

/** A log, scrolled to its end (where a failure is), with its errors to jump to. */
function LogView({ lines }: { lines: Line[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [copied, setCopied] = useState(false);
  const errors = lines.filter((l) => l.kind === "error").length;
  const shown = onlyErrors ? lines.filter((l) => l.kind === "error" || l.kind === "warning") : lines;
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, onlyErrors]);
  const copy = () => {
    void navigator.clipboard.writeText(lines.map((l) => (l.time ? l.time + " " : "") + l.text).join("\n")).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-hairline px-4 py-2 text-xs">
        <span className="text-steel">
          {lines.length} lines{errors > 0 && <span className="text-danger"> · {errors} {errors === 1 ? "error" : "errors"}</span>}
        </span>
        <label className="ml-auto flex items-center gap-1.5">
          <input type="checkbox" checked={onlyErrors} onChange={(event) => setOnlyErrors(event.target.checked)} />
          Errors and warnings only
        </label>
        <button type="button" onClick={copy} className="text-accent hover:underline">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-auto bg-canvas px-4 py-3 font-mono text-[11px] leading-5">
        {shown.map((line, i) => (
          <div key={i} className={`flex gap-3 whitespace-pre-wrap break-all ${LINE_CLASS[line.kind]}`}>
            <span className="w-14 shrink-0 select-none text-steel/70">{line.time}</span>
            <span className="min-w-0">{line.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusIcon({ status, conclusion, small = false }: { status: string; conclusion: string; small?: boolean }) {
  const size = small ? "h-3 w-3" : "h-4 w-4";
  if (status !== "completed") return <MdRadioButtonUnchecked aria-label="Running" className={`${size} shrink-0 animate-pulse text-chart-amber`} />;
  if (conclusion === "success") return <MdCheckCircle aria-label="Done" className={`${size} shrink-0 text-accent`} />;
  if (conclusion === "failure") return <MdCancel aria-label="Failed" className={`${size} shrink-0 text-danger`} />;
  return <MdRemoveCircleOutline aria-label={conclusion || "Skipped"} className={`${size} shrink-0 text-steel`} />;
}
