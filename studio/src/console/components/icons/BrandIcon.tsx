import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Franchises — one thing carried in several places. */
export function BrandIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="5" r="2.5" stroke="currentColor" />
      <circle cx="5" cy="18" r="2.5" stroke="currentColor" />
      <circle cx="19" cy="18" r="2.5" stroke="currentColor" />
      <path d="M12 7.5v3.5M12 11 6.5 15.8M12 11l5.5 4.8" stroke="currentColor" />
    </Svg>
  );
}
