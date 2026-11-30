import { MdCode, MdOutlineWidgets, MdOutlineExtension, MdOutlineDescription } from "react-icons/md";
import type { SwitcherDocument } from "../../../../components/studio/DocumentSwitcher";

export const GROUPS: { key: string; title: string; kinds: SwitcherDocument["kind"][]; folded?: boolean }[] = [
  { key: "pages", title: "Pages", kinds: ["page"] },
  { key: "components", title: "Components", kinds: ["component"] },
  // Many, and opened less often: folded until asked for (or searched).
  { key: "builtins", title: "Built-in", kinds: ["builtin"], folded: true },
  { key: "project", title: "Project", kinds: ["metadata"] },
];

export const ICONS: Record<SwitcherDocument["kind"], typeof MdCode> = {
  page: MdCode,
  component: MdOutlineWidgets,
  builtin: MdOutlineExtension,
  metadata: MdOutlineDescription,
};
