import type React from "react";
import type { ReactNode } from "react";
import { MdOpenInNew, MdClose, MdInfoOutline, MdCheckCircleOutline } from "react-icons/md";
import type { SourceAnalysis } from "../../../../lib/studio/languageService";
import { type StudioProject, sourceBytes, MAX_SOURCE_BYTES } from "../../../../lib/studio/types";
import type { SourceRange } from "../../../../components/studio/CdslEditor";
import type { StudioPage } from "../../../../lib/studio/types";
import { usePreviewData } from "../../../../lib/studio/previewDataStatus";
import { DataPanel } from "./DataPanel";

export function ProblemsPanel({
  tab,
  project,
  analysis,
  onReveal,
  onTab,
  onClose,
  run,
  onDetach,
  closeLabel = "Close output panel",
  windowBar,
  page,
}: {
  tab: "problems" | "data" | "checks" | "revisions" | "run";
  project: StudioProject;
  /** Only its diagnostics are shown (a detached panel gets just those). */
  analysis: Pick<SourceAnalysis, "diagnostics">;
  onReveal: (range: SourceRange) => void;
  onTab: (tab: "problems" | "data" | "checks" | "revisions" | "run") => void;
  /** The page in the preview: its Data, for the Data tab. */
  page?: StudioPage;
  /** Its close (✕); none where the window's own close does it. */
  onClose?: () => void;
  /** The desktop app's Run tab: running the project on a device. */
  run?: ReactNode;
  /** Open the panel in its own window (DetachedPanel.tsx). */
  onDetach?: () => void;
  closeLabel?: string;
  /** In its own window: the tab bar is the window's header (it moves the
   *  window), with these buttons at its end. */
  windowBar?: { controls?: ReactNode; start?: ReactNode; onPointerDown(event: React.PointerEvent<HTMLElement>): void; onDoubleClick?(): void };
}) {
  // Data that failed in the preview is a problem too.
  const data = usePreviewData();
  const failed = page && data.pageId === page.id ? data.entries.filter((entry) => entry.state === "failed") : [];
  return (
    <div className="studio-bottom-drawer studio-side-panel">
      <div
        className={"studio-bottom-tabs" + (windowBar ? " is-window-bar" : "")}
        role="group"
        aria-label="Output panel"
        onPointerDown={windowBar?.onPointerDown}
        onDoubleClick={(event) => {
          if (windowBar?.onDoubleClick && !(event.target as Element).closest("button, select, input")) windowBar.onDoubleClick();
        }}
      >
        {windowBar?.start}
        {(run ? (["problems", "data", "checks", "revisions", "run"] as const) : (["problems", "data", "checks", "revisions"] as const)).map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={tab === value}
            onClick={() => onTab(value)}
          >
            {value}
          </button>
        ))}
        {onDetach && (
          <button
            type="button"
            className="studio-icon-button studio-panel-detach"
            aria-label="Open the panel in its own window"
            title="Open in its own window"
            onClick={onDetach}
          >
            <MdOpenInNew />
          </button>
        )}
        {onClose && (
          <button
            type="button"
            className="studio-icon-button"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <MdClose />
          </button>
        )}
        {windowBar?.controls && <span className="studio-window-bar-space" />}
        {windowBar?.controls}
      </div>
      {/* The Run tab's log runs edge to edge, like a terminal. */}
      <div className={"studio-bottom-content" + (tab === "run" ? " is-run" : "")}>
        {tab === "run" ? (
          run
        ) : tab === "data" ? (
          <DataPanel page={page} />
        ) : tab === "problems" ? (
          analysis.diagnostics.length || failed.length ? (
            <>
            {failed.map((entry) => (
              <button type="button" className="studio-diagnostic" key={"data-" + entry.name} onClick={() => onTab("data")}>
                <MdInfoOutline />
                <span>
                  Data {entry.name} didn't load: {entry.detail ?? "it failed."}
                </span>
              </button>
            ))}
            {analysis.diagnostics.map((issue, index) => (
              <button
                type="button"
                className="studio-diagnostic"
                key={index}
                onClick={() =>
                  onReveal({
                    from: issue.from,
                    to: issue.to,
                    nonce: Date.now(),
                  })
                }
              >
                <MdInfoOutline />
                <span>
                  Line {project.source.slice(0, issue.from).split("\n").length}:{" "}
                  {issue.message}
                </span>
              </button>
            ))}
            </>
          ) : (
            <p>
              <MdCheckCircleOutline />
              No local syntax or preview issues found.
            </p>
          )
        ) : tab === "checks" ? (
          <>
            <p>
              <MdCheckCircleOutline />
              Source size: {sourceBytes(project.source).toLocaleString()} /{" "}
              {MAX_SOURCE_BYTES.toLocaleString()} bytes
            </p>
            <p>
              <MdInfoOutline />
              {analysis.diagnostics.length
                ? "Fix the source diagnostics before previewing."
                : "Syntax, constructor and local scope checks passed."}
            </p>
            <p>
              <MdInfoOutline />
              Authoritative compile, full type and accessibility checks remain
              part of server review.
            </p>
          </>
        ) : (
          project.revisions
            .slice(-4)
            .reverse()
            .map((revision) => (
              <p key={revision.id}>
                <span className="studio-revision-dot" />
                {revision.label}
                <time>
                  {new Date(revision.createdAt).toLocaleTimeString("en-ZA", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </p>
            ))
        )}
      </div>
    </div>
  );
}

export default ProblemsPanel;
