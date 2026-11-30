import { useState, useId, useRef, useEffect } from "react";
import { MdErrorOutline, MdCheckCircle, MdOpenInNew } from "react-icons/md";
import type { StudioDiagnostic } from "../../../../lib/studio/languageService";

/**
 * The local checks: a pill like the canvas's page checklist, whose problems
 * open in a list right above it. A problem shows its line; choosing one goes
 * to it. The full Problems panel is one click further.
 */
export function ChecksDropdown({
  problems,
  source,
  align = "left",
  onReveal,
  onOpenPanel,
}: {
  problems: StudioDiagnostic[];
  source: string;
  /** Which edge of the pill the list lines up with (right, in the status bar). */
  align?: "left" | "right";
  onReveal: (range: { from: number; to: number }) => void;
  onOpenPanel: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const count = problems.length;
  const lineOf = (offset: number) => source.slice(0, offset).split("\n").length;
  return (
    <div ref={root} className={"studio-page-checklist studio-checks" + (align === "right" ? " is-right" : "")}>
      <button
        type="button"
        className={"studio-checklist-pill studio-checks-pill " + (count ? "is-missing" : "is-met")}
        aria-expanded={open}
        aria-controls={id}
        aria-label={count ? `${count} source ${count === 1 ? "problem" : "problems"}` : "Local checks passed"}
        title={count ? "Show the problems" : "Every local check passed"}
        onClick={() => setOpen((value) => !value)}
      >
        {count ? <MdErrorOutline aria-hidden="true" /> : <MdCheckCircle aria-hidden="true" />}
        <span>Local checks</span>
        <small>{count ? `${count} ${count === 1 ? "problem" : "problems"}` : "Passed"}</small>
      </button>
      {open && (
        <div id={id} className="studio-checklist-panel" role="region" aria-label="Local checks">
          {count ? (
            <ul>
              {problems.map((issue, index) => (
                <li key={index} className="is-missing">
                  <MdErrorOutline aria-hidden="true" />
                  <button
                    type="button"
                    className="studio-checks-item"
                    onClick={() => {
                      setOpen(false);
                      onReveal({ from: issue.from, to: issue.to });
                    }}
                  >
                    <strong>{issue.message}</strong>
                    <small>Line {lineOf(issue.from)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="studio-checks-empty">
              <MdCheckCircle aria-hidden="true" /> Every local check passed.
            </p>
          )}
          <footer className="studio-checks-footer">
            <button
              type="button"
              className="studio-text-button"
              onClick={() => {
                setOpen(false);
                onOpenPanel();
              }}
            >
              <MdOpenInNew aria-hidden="true" /> Open the Problems panel
            </button>
          </footer>
        </div>
      )}
    </div>
  );
}

export default ChecksDropdown;
