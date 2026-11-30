import { platform } from "../../../../platform";
import type { NavigationProps } from "../../../../components/studio/WorkspaceNavigation";
import { PillNavigation } from "./PillNavigation";
import { RailNavigation } from "./RailNavigation";

/** The desktop app gets the pill; the web keeps its rail. */
export function WorkspaceNavigation(props: NavigationProps) {
  return platform().windowFrame ? <PillNavigation {...props} /> : <RailNavigation {...props} />;
}

export default WorkspaceNavigation;
