import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { MdHelpOutline } from "react-icons/md";
import { useTitleBarSlot } from "../../functions/desktop-title-bar/index";

/**
 * A page's help (its keyboard shortcuts), as a "?" in the desktop app's title
 * bar beside the page's other controls. Where there is no title bar (the
 * web), the page's own button (children) stays where it was, or nothing
 * when it has none: the page's keys still open it.
 */
export function TitleBarHelp({
  onOpen,
  keys,
  portal = true,
  children,
}: {
  onOpen(): void;
  keys?: string;
  /** False: another part of the page puts the title bar's "?" there (Studio's
   *  workspace, for its canvas); this one only shows without a title bar. */
  portal?: boolean;
  children?: ReactNode;
}) {
  const slot = useTitleBarSlot();
  if (!slot) return <>{children}</>;
  if (!portal) return null;
  return createPortal(
    <button
      type="button"
      className="studio-format-button"
      aria-label="Keyboard shortcuts"
      title={"Keyboard shortcuts" + (keys ? ` (${keys})` : "")}
      onClick={onOpen}
    >
      <MdHelpOutline aria-hidden="true" /> Help
    </button>,
    slot,
  );
}
