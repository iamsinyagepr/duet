import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

export function LibraryIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4" width="5" height="16" rx="1" stroke="currentColor" />
      <rect x="9" y="4" width="5" height="16" rx="1" stroke="currentColor" />
      <path
        d="m16 5 3-1 3 15-3 1-3-15ZM5.5 8v1M11.5 8v1"
        stroke="currentColor"
      />
    </Svg>
  );
}
