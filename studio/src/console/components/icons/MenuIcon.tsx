import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Menu — a list with prices beside it. */
export function MenuIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 6h10M4 12h10M4 18h6" stroke="currentColor" />
      <path d="M18 6h2M18 12h2" stroke="currentColor" />
    </Svg>
  );
}
