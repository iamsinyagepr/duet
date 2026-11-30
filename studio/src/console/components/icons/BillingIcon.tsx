import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

export function BillingIcon(props: IconProps) {
  return <Svg {...props}><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" /><path d="M3 10h18M7 15h4" stroke="currentColor" /></Svg>;
}
