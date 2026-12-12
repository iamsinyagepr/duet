import { type ReactNode, useRef, useState } from "react";

/**
 * Dismissible in the preview: dragged sideways past 40% of its width it
 * slides out and onDismiss runs; short of that it springs back. Its
 * background shows behind it as it moves (the website's W.Dismissible).
 */
export function SourceDismissible({
  direction,
  background,
  endBackground,
  onDismiss,
  children,
}: {
  direction: string;
  background?: ReactNode;
  /** Shown instead as it's swiped toward the start. */
  endBackground?: ReactNode;
  onDismiss(): void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moving: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const [settling, setSettling] = useState(false);
  const allowed = (d: number) => (direction === "endToStart" ? Math.min(0, d) : direction === "startToEnd" ? Math.max(0, d) : d);
  const settle = (to: number, then?: () => void) => {
    setSettling(true);
    setDx(to);
    window.setTimeout(() => {
      then?.();
      setSettling(false);
      setDx(0);
    }, 200);
  };
  return (
    <div
      ref={box}
      className="source-dismissible"
      style={{ position: "relative", overflow: "hidden", touchAction: "pan-y" }}
      onPointerDown={(event) => {
        if (!settling) drag.current = { x: event.clientX, y: event.clientY, moving: false };
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d) return;
        const x = event.clientX - d.x;
        if (!d.moving) {
          if (Math.abs(x) < 8 || Math.abs(x) < Math.abs(event.clientY - d.y)) return;
          d.moving = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        setDx(allowed(x));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d?.moving) return;
        const width = box.current?.offsetWidth || 1;
        if (Math.abs(dx) > width * 0.4) settle(Math.sign(dx) * width, onDismiss);
        else settle(0);
      }}
      onPointerCancel={() => {
        drag.current = null;
        settle(0);
      }}
      // The tap that ends a swipe isn't a tap on what's inside.
      onClickCapture={(event) => {
        if (dx !== 0 || settling) event.stopPropagation();
      }}
    >
      {dx !== 0 && (dx < 0 && endBackground ? endBackground : background) && (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>{dx < 0 && endBackground ? endBackground : background}</div>
        </div>
      )}
      <div style={{ position: "relative", transform: dx ? `translateX(${dx}px)` : undefined, transition: settling ? "transform 200ms ease-out" : undefined }}>
        {children}
      </div>
    </div>
  );
}
