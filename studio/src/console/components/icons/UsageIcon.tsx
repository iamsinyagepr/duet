import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

export function UsageIcon(props: IconProps) {
  return <Svg {...props}><path d="M4 4v16h16M8 16v-4M12 16V7M16 16v-6M20 16V4" stroke="currentColor" /></Svg>;
}
