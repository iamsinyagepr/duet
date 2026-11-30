import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Storefront — a phone with a shop's awning. */
export function StorefrontIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="6" y="2.8" width="12" height="18.4" rx="2.4" stroke="currentColor" />
      <path d="M8.6 8.2h6.8l.8 2.2a1.7 1.7 0 0 1-3.2.8 1.7 1.7 0 0 1-2 0 1.7 1.7 0 0 1-3.2-.8z" stroke="currentColor" />
      <path d="M9.2 12.4v3.4h5.6v-3.4M10.8 18.4h2.4" stroke="currentColor" />
    </Svg>
  );
}
