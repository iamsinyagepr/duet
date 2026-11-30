import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Theme — light and dark on one face. */
export function ThemeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" />
      <path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor" stroke="currentColor" />
    </Svg>
  );
}
