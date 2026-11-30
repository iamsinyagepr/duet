import type { Os, Frame } from "../../../components/DesktopTitleBar";

/**
 * Minimize, maximize and close, as the system draws them: Windows' flat
 * buttons at the right (close turns red), a Mac's three coloured circles at
 * the left (close, minimize, zoom; glyphs on hover), or GNOME's round
 * buttons at the right.
 */
export function WindowControls({ os, frame, maximized }: { os: Os; frame: Frame; maximized: boolean }) {
  const minimize = (
    <button key="minimize" type="button" className="is-minimize" aria-label="Minimize" title="Minimize" onClick={() => void frame.minimize()}>
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d="M1 5h8" />
      </svg>
    </button>
  );
  const maximize = (
    <button
      key="maximize"
      type="button"
      className="is-maximize"
      aria-label={maximized ? "Restore" : "Maximize"}
      title={maximized ? "Restore" : "Maximize"}
      onClick={() => void frame.toggleMaximize()}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true">
        {os === "mac" ? (
          <path d={maximized ? "M2 2h4L2 6zM8 8H4l4-4z" : "M2 2h5L2 7zM8 8H3l5-5z"} className="is-filled" />
        ) : maximized ? (
          <path d="M3 1h6v6M1 3h6v6H1z" />
        ) : (
          <path d="M1 1h8v8H1z" />
        )}
      </svg>
    </button>
  );
  const close = (
    <button key="close" type="button" className="is-close" aria-label="Close" title="Close" onClick={() => void frame.run("close-window")}>
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
      </svg>
    </button>
  );
  return (
    <div className={"desktop-titlebar-controls is-" + os}>
      {os === "mac" ? [close, minimize, maximize] : [minimize, maximize, close]}
    </div>
  );
}
