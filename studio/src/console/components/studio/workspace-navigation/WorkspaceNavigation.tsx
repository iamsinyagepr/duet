import type { NavigationProps } from "../../../../components/studio/WorkspaceNavigation";
import { RailNavigation } from "./RailNavigation";

/**
 * The editor's side menu: a named column down the left, on the web and in the
 * desktop app alike. (The desktop app had a pill of icons that widened on
 * hover, PillNavigation; one menu shape everywhere replaced it.)
 */
export function WorkspaceNavigation(props: NavigationProps) {
  return <RailNavigation {...props} />;
}

export default WorkspaceNavigation;
