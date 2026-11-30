import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MdExpandMore, MdPlayArrow } from "react-icons/md";
import { useFlutterRun } from "../../../../lib/studio/flutterRuns";
import type { StudioProject } from "../../../../lib/studio/types";
import { platform } from "../../../../platform";
import { active } from "../../../functions/studio/flutter-run-panel/index";
import { PHASE_TEXT } from "../../../constants/studio/flutter-run-panel/index";
import { RunControls } from "./RunControls";

/**
 * Running on a device, as one button in the preview's header: its dropdown
 * has the device, Run or Stop, hot reload and the output. The button says
 * whether the app is running. Nothing on the web.
 */
export function RunMenu({ project, onOutput }: { project: StudioProject; onOutput(): void }) {
  const run = useFlutterRun(project.id);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const box = button.current.getBoundingClientRect();
    const width = panel.current?.offsetWidth ?? 300;
    setPosition({ left: Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8)), top: box.bottom + 6 });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      // The device list is a dropdown of its own, portalled outside the panel.
      if (panel.current?.contains(target) || button.current?.contains(target) || target.closest?.('[role="listbox"]')) return;
      setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  if (!platform().flutter) return null;
  const running = active(run.phase);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={"studio-run-menu-button" + (running ? " is-running" : "")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={running ? PHASE_TEXT[run.phase] : "Run on a device"}
        onClick={() => setOpen(!open)}
      >
        {running ? <i className="studio-run-dot" data-phase={run.phase} aria-hidden="true" /> : <MdPlayArrow aria-hidden="true" />}
        <span>{running ? "Running" : "Run"}</span>
        <MdExpandMore aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div ref={panel} role="dialog" aria-label="Run on a device" className="studio-run-menu" style={position}>
            <p className="studio-run-menu-title">Run on a device</p>
            <RunControls
              project={project}
              onOutput={() => {
                setOpen(false);
                onOutput();
              }}
            />
            <p className="studio-run-menu-note">{PHASE_TEXT[run.phase]}</p>
          </div>,
          document.body,
        )}
    </>
  );
}
