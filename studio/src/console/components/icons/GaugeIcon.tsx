import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Overview — a small dashboard of panels. */
export function GaugeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" stroke="currentColor" />
      <rect x="13.5" y="3" width="7.5" height="4.5" rx="1.5" stroke="currentColor" />
      <rect x="13.5" y="10.5" width="7.5" height="10.5" rx="1.5" stroke="currentColor" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" />
    </Svg>
  );
}
