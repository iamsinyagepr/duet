import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Drivers — something on the move. */
export function DriverIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="6" cy="17.5" r="2.5" stroke="currentColor" />
      <circle cx="18" cy="17.5" r="2.5" stroke="currentColor" />
      <path d="M8.5 17.5h7M6 15V9.5h6l3 4h3.5" stroke="currentColor" />
      <path d="M12 9.5 10 6H7" stroke="currentColor" />
    </Svg>
  );
}
