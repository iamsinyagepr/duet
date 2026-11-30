import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Devices — a handheld terminal. */
export function DeviceIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="6" y="2.5" width="12" height="19" rx="2.2" stroke="currentColor" />
      <path d="M6 6h12M6 17.5h12" stroke="currentColor" />
      <path d="M11.5 19.7h1" stroke="currentColor" />
    </Svg>
  );
}
