import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Bucket — an uploaded photo. */
export function MediaIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="4.5" width="18" height="15" rx="2.2" stroke="currentColor" />
      <circle cx="8.5" cy="9.5" r="1.6" stroke="currentColor" />
      <path d="M4.2 16.8 9 12l3.2 3.2L15.5 11l5.3 6.5" stroke="currentColor" />
    </Svg>
  );
}
