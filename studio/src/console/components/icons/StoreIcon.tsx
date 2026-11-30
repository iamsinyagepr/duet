import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Stores — a shopfront. */
export function StoreIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9" stroke="currentColor" />
      <path d="M3 6.5 4.5 3.8A1.5 1.5 0 0 1 5.8 3h12.4a1.5 1.5 0 0 1 1.3.8L21 6.5a2.6 2.6 0 0 1-4.5 2.4 2.6 2.6 0 0 1-4.5 0 2.6 2.6 0 0 1-4.5 0A2.6 2.6 0 0 1 3 6.5Z" stroke="currentColor" />
    </Svg>
  );
}
