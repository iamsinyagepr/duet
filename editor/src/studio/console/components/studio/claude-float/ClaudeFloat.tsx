// Synced from Upskale Studio (upskaleapp/src/console/components/studio/claude-float/ClaudeFloat.tsx). Edit it there, then npm run sync.
import { portalWindow, bothWindows } from "../../../../../host/portal";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { MdDragIndicator } from "react-icons/md";
import { storage } from "../../../../platform";

type Rect = { x: number; y: number; w: number; h: number };
const KEY = "upskale.studio.claude-float";
const MIN_W = 320,
  MIN_H = 360;

/** Inside the window, at least its minimum size. */
function fit(rect: Rect): Rect {
  const w = Math.round(Math.max(MIN_W, Math.min(portalWindow().innerWidth - 16, rect.w)));
  const h = Math.round(Math.max(MIN_H, Math.min(portalWindow().innerHeight - 16, rect.h)));
  return {
    w,
    h,
    x: Math.round(Math.max(8, Math.min(portalWindow().innerWidth - w - 8, rect.x))),
    y: Math.round(Math.max(8, Math.min(portalWindow().innerHeight - h - 8, rect.y))),
  };
}

function initial(): Rect {
  try {
    const saved = JSON.parse(storage.get(KEY) ?? "null");
    if (saved && ["x", "y", "w", "h"].every((key) => typeof saved[key] === "number")) return fit(saved);
  } catch {
    // A convenience only.
  }
  // First time: on the right, below the app bar, as tall as fits.
  return fit({ w: 400, h: portalWindow().innerHeight - 96, x: portalWindow().innerWidth - 416, y: 72 });
}

/**
 * Claude in Studio, floating over the workspace so the preview keeps the
 * room: moved by its grip or the empty part of its header, resized from its
 * corner, and where it was left the next time.
 */
export function ClaudeFloat({ children }: { children: ReactNode }) {
  const [rect, setRect] = useState<Rect>(initial);
  const drag = useRef<{ mode: "move" | "resize"; x: number; y: number; origin: Rect } | null>(null);

  // Kept inside the window when it's resized.
  useEffect(() => {
    const onResize = () => setRect((current) => fit(current));
    bothWindows.addEventListener("resize", onResize);
    return () => bothWindows.removeEventListener("resize", onResize);
  }, []);

  const start = (mode: "move" | "resize", event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { mode, x: event.clientX, y: event.clientY, origin: rect };
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
  };
  const move = (event: ReactPointerEvent) => {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.x,
      dy = event.clientY - current.y;
    setRect(
      fit(
        current.mode === "move"
          ? { ...current.origin, x: current.origin.x + dx, y: current.origin.y + dy }
          : { ...current.origin, w: current.origin.w + dx, h: current.origin.h + dy },
      ),
    );
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    setRect((current) => {
      try {
        storage.set(KEY, JSON.stringify(current));
      } catch {
        // A convenience only.
      }
      return current;
    });
  };

  return (
    <div
      className="studio-claude-float"
      role="dialog"
      aria-label="Claude"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      // The panel's header moves it too, where it has no control.
      onPointerDown={(event) => {
        const target = event.target as Element;
        if (target.closest(".studio-bottom-tabs") && !target.closest("button, input, select, textarea, a")) start("move", event);
      }}
    >
      <div
        className="studio-claude-float-grip"
        title="Drag to move Claude"
        aria-hidden="true"
        onPointerDown={(event) => {
          event.stopPropagation();
          start("move", event);
        }}
      >
        <MdDragIndicator />
      </div>
      {children}
      <div
        className="studio-claude-float-resize"
        title="Drag to resize"
        aria-hidden="true"
        onPointerDown={(event) => {
          event.stopPropagation();
          start("resize", event);
        }}
      />
    </div>
  );
}

export default ClaudeFloat;
