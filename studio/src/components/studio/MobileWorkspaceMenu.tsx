import { type ReactNode } from "react";


export interface MobileWorkspaceAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  checked?: boolean;
}

export { default } from "../../console/components/studio/mobile-workspace-menu/MobileWorkspaceMenu";
