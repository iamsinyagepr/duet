import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Ordering — two sliders: how the business takes orders. */
export function OrderingIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 8h2.75M11.25 8H20M4 16h8.75M17.25 16H20" stroke="currentColor" />
      <circle cx="9" cy="8" r="2.25" stroke="currentColor" />
      <circle cx="15" cy="16" r="2.25" stroke="currentColor" />
    </Svg>
  );
}
