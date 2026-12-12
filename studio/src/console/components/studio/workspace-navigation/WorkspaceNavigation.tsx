import type { NavigationProps } from "../../../../components/studio/WorkspaceNavigation";
import { PillNavigation } from "./PillNavigation";
import { RailNavigation } from "./RailNavigation";

/**
 * The editor's navigation: the pill (PillNavigation) from sm, on the web and
 * in the desktop app; below sm, RailNavigation as a drawer its menu button
 * opens. Studio's other pages have the same pill (StudioSideMenu).
 */
export function WorkspaceNavigation(props: NavigationProps) {
  return (
    <>
      <PillNavigation {...props} />
      {/* Its own box ignored, so the drawer's button and panel sit where they did. */}
      <div className="contents sm:hidden">
        <RailNavigation {...props} />
      </div>
    </>
  );
}

export default WorkspaceNavigation;
