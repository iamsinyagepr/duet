import { type ReactNode, useState } from "react";
import { PageMenuRegistry } from "../../../components/pageMenu";
import { Registry } from "../../constants/page-menu/index";

/** Around the desktop app's pages and title bar (DesktopFrame). */
export function PageMenuProvider({ children }: { children: ReactNode }) {
  const [registry] = useState(() => new PageMenuRegistry());
  return <Registry.Provider value={registry}>{children}</Registry.Provider>;
}
