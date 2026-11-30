import { type ReactNode } from "react";
import { PageMenuProvider } from "../../../components/pageMenu";
import type { Frame } from "../../../components/DesktopTitleBar";
import { DesktopTitleBar } from "./DesktopTitleBar";

/**
 * The desktop app's title bar, in place of the OS frame: the app's icon, the menus
 * (File, View, the page's own, Window, Help; src/platform/menuModel.ts), and
 * minimize, maximize and close. Its empty space moves the window; a double
 * click there maximizes it. Only in the desktop app's own windows.
 */
export function DesktopFrame({ frame, children }: { frame: Frame; children: ReactNode }) {
  return (
    <PageMenuProvider>
      <div className="desktop-frame">
        <DesktopTitleBar frame={frame} />
        <div className="desktop-viewport">{children}</div>
      </div>
    </PageMenuProvider>
  );
}
