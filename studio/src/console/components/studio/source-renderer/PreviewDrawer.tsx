import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A Drawer, opened in the preview as the app would show it: a panel sliding
 * in from its side over the device's screen, in the app's own theme, with a
 * scrim behind it that closes it (as Escape does). Drawn into the device
 * screen (host), never over the Studio around it.
 */
export function PreviewDrawer({
  host,
  side,
  width,
  theme,
  style,
  onClose,
  children,
}: {
  /** Where it opens: the device's screen, or the preview itself without one. */
  host: HTMLElement;
  /** bottom: a sheet up from the bottom, as wide as the screen. */
  side: "left" | "right" | "bottom";
  width: number;
  theme: string;
  /** The app's colours and sizes (configVariables). */
  style: CSSProperties;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return createPortal(
    <div className={`source-drawer-layer fixture-content fixture-theme-${theme}`} style={style}>
      <button type="button" className="source-drawer-scrim" aria-label="Close menu" onClick={onClose} />
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        className={`source-drawer source-drawer-${side}`}
        style={side === "bottom" ? undefined : { width }}
      >
        {children}
      </aside>
    </div>,
    host,
  );
}

/** A Drawer's side token as the preview draws it: Side.left, Side.right or Side.bottom. */
export function drawerSide(side: unknown): "left" | "right" | "bottom" {
  const name = String(side ?? "");
  return name.endsWith("right") ? "right" : name.endsWith("bottom") ? "bottom" : "left";
}
