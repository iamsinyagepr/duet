import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Modules — discrete pieces that can be switched on or off. */
export function ModuleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" />
      <rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" />
      <rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5" stroke="currentColor" />
      <rect x="13" y="13" width="7.5" height="7.5" rx="1.5" stroke="currentColor" />
    </Svg>
  );
}
