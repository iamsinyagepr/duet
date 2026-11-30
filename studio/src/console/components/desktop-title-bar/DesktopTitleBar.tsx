import { useState } from "react";
import type { Frame } from "../../../components/DesktopTitleBar";
import {
  useMaximized,
  titleBarOs,
  moveWindowFrom,
  TITLE_BAR_ACCOUNT,
  TITLE_BAR_NAV,
  TITLE_BAR_SLOT,
} from "../../functions/desktop-title-bar/index";
import { UpdateButton } from "./UpdateButton";
import { WindowControls } from "./WindowControls";
import { EDITION } from "../../../platform/edition";

/**
 * The desktop app's title bar: the app's mark, its navigation (DesktopNav,
 * portalled in from the app so it has the app's data), the open page's own
 * controls and filters, the account, and the window's buttons. Its empty
 * space moves the window; a double click there maximises it.
 */
export function DesktopTitleBar({ frame }: { frame: Frame }) {
  const maximized = useMaximized(frame);
  const os = useState(titleBarOs)[0];

  return (
    <div
      className="desktop-titlebar"
      data-os={os}
      // Only its empty space moves the window; menus and buttons stay controls.
      onPointerDown={(event) => moveWindowFrom(event, frame)}
      onDoubleClick={(event) => {
        if (!(event.target as Element).closest("button, a, [role=menu], [role=group]")) void frame.toggleMaximize();
      }}
    >
      {/* Left: the app, then its navigation (Business, Studio, Usage, the theme). */}
      <div className="desktop-titlebar-start">
        {os === "mac" && <WindowControls os={os} frame={frame} maximized={maximized} />}
        <img className="desktop-titlebar-icon" src="/favicon.svg" alt="" aria-hidden="true" draggable={false} />
        <span className="desktop-titlebar-name">{EDITION === "studio" ? "Upskale Studio" : "Upskale Labs"}</span>
        <span className="desktop-titlebar-divider" aria-hidden="true" />
        <nav id={TITLE_BAR_NAV} aria-label="Main navigation" className="desktop-titlebar-nav" />
      </div>
      {/* Centre: room between the two sides (a page's search and filters are on the page itself). */}
      <div className="desktop-titlebar-search" aria-hidden="true" />
      {/* Right: the page's own controls (Studio's views, Claude, Run), its filters, the account, the window. */}
      <div className="desktop-titlebar-end">
        <div id={TITLE_BAR_SLOT} className="desktop-titlebar-slot" />
        <UpdateButton />
        <div id={TITLE_BAR_ACCOUNT} className="desktop-titlebar-account" />
        {os !== "mac" && <WindowControls os={os} frame={frame} maximized={maximized} />}
      </div>
    </div>
  );
}
