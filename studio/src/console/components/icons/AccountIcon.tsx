import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Account — one person. */
export function AccountIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="3.5" stroke="currentColor" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" stroke="currentColor" />
    </Svg>
  );
}
