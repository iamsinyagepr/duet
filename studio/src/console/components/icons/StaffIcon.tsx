import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Staff — people. */
export function StaffIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="9" cy="8" r="3.2" stroke="currentColor" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" stroke="currentColor" />
      <path d="M16 5.5a3.2 3.2 0 0 1 0 5M17.5 14.6a5.5 5.5 0 0 1 3 4.9" stroke="currentColor" />
    </Svg>
  );
}
