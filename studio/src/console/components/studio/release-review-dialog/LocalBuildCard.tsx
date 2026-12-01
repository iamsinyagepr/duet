import { useEffect, useRef } from "react";
import { MdCheckCircleOutline, MdErrorOutline, MdFolderOpen } from "react-icons/md";
import { dismissLocalBuild, type LocalBuild } from "../../../functions/studio/local-build/index";
import { BUILD_WORDS, ClaudeSpinner } from "../../claude-spinner/ClaudeSpinner";

/**
 * A build on this computer, in the Claude panel while it runs: what it's
 * doing, how far it's got, and its output as Flutter prints it, so a failure
 * can be asked about right there. Its files open in the file manager when
 * it's done (build.rs).
 */
export function LocalBuildCard({ build }: { build: LocalBuild }) {
  const log = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [build.lines.length]);
  const running = build.phase === "preparing" || build.phase === "building";
  const name = build.platform === "web" ? "Website" : "Android app";
  return (
    <section aria-label={`${name} build`} className="mx-2 my-2 rounded-xl border border-hairline bg-surface">
      <header className="flex items-center gap-2 border-b border-hairline px-3 py-2 text-xs">
        {running ? (
          <ClaudeSpinner words={BUILD_WORDS} label={`${name} is building`} glyphClassName="text-accent" />
        ) : build.phase === "succeeded" ? (
          <MdCheckCircleOutline className="text-accent" aria-hidden="true" />
        ) : (
          <MdErrorOutline className="text-danger" aria-hidden="true" />
        )}
        <strong className="font-semibold">{name}</strong>
        <span className="text-steel">· {build.step} · this computer</span>
        {!running && (
          <button type="button" onClick={dismissLocalBuild} className="ml-auto text-steel hover:text-ink">
            Dismiss
          </button>
        )}
      </header>
      <div className="px-3 pt-2">
        <div
          role="progressbar"
          aria-label="Build progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(build.progress * 100)}
          className="h-1.5 overflow-hidden rounded-full bg-hairline/60"
        >
          <span
            className={`block h-full rounded-full transition-[width] ${build.phase === "failed" ? "bg-danger" : "bg-accent"}`}
            style={{ width: `${Math.max(3, build.progress * 100)}%` }}
          />
        </div>
      </div>
      <pre ref={log} className="m-0 max-h-48 overflow-auto px-3 py-2 font-mono text-[10.5px] leading-relaxed text-steel">
        {build.lines.length ? build.lines.join("\n") : "Waiting for Flutter…"}
      </pre>
      {build.phase === "failed" && build.error && <p className="px-3 pb-2 text-xs text-danger">{build.error}</p>}
      {build.phase === "succeeded" && build.folder && (
        <p className="flex items-center gap-1.5 px-3 pb-3 text-xs text-steel">
          <MdFolderOpen aria-hidden="true" /> Opened in your file manager: <code className="break-all">{build.folder}</code>
        </p>
      )}
    </section>
  );
}
