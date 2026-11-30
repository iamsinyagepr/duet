/**
 * A frameless window's resize corner (the detached preview and output panel
 * have no OS frame to drag). It sets the window's size itself: the OS resize
 * loop does nothing for a frameless window on Windows.
 */
export function WindowResizeCorner({
  resizeTo,
  className = "studio-preview-float-resize",
}: {
  resizeTo(width: number, height: number): Promise<void>;
  className?: string;
}) {
  return (
    <div
      className={className}
      role="presentation"
      title="Drag to resize"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // Screen coordinates, which hold still while the window changes size;
        // the captured pointer keeps reporting outside the window too.
        const start = { x: event.screenX, y: event.screenY, width: window.innerWidth, height: window.innerHeight };
        const corner = event.currentTarget;
        corner.setPointerCapture(event.pointerId);
        let pending = 0;
        const move = (moved: PointerEvent) => {
          cancelAnimationFrame(pending);
          pending = requestAnimationFrame(() => {
            void resizeTo(
              Math.max(240, start.width + moved.screenX - start.x),
              Math.max(320, start.height + moved.screenY - start.y),
            );
          });
        };
        const end = () => {
          corner.removeEventListener("pointermove", move);
          corner.removeEventListener("pointerup", end);
          corner.removeEventListener("pointercancel", end);
        };
        corner.addEventListener("pointermove", move);
        corner.addEventListener("pointerup", end);
        corner.addEventListener("pointercancel", end);
      }}
    />
  );
}
