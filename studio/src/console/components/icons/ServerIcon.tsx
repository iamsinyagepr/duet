import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Instance — the machine it all runs on. */
export function ServerIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="18" height="7" rx="1.8" stroke="currentColor" />
      <rect x="3" y="13" width="18" height="7" rx="1.8" stroke="currentColor" />
      <path d="M7 7.5h.01M7 16.5h.01" stroke="currentColor" />
    </Svg>
  );
}
