import { type RefObject } from "react";
import type { MobileWorkspaceAction } from "./MobileWorkspaceMenu";


export type NavigationProps = {
  actions: MobileWorkspaceAction[];
  status: string;
  /** Unsaved or saving: the dot leaves the accent, which means "saved/live". */
  pending?: boolean;
  triggerRef: RefObject<HTMLButtonElement>;
};

export { default } from "../../console/components/studio/workspace-navigation/WorkspaceNavigation";
