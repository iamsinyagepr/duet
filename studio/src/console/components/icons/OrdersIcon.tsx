import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Orders — a docket. */
export function OrdersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" stroke="currentColor" />
      <path d="M9.5 8h5M9.5 12h5" stroke="currentColor" />
    </Svg>
  );
}
