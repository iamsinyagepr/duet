import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

export function DocsIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M12 6v15M12 6C9 3.5 5.5 3 3 4v14c3-1 6-.5 9 2 3-2.5 6-3 9-2V4c-2.5-1-6-.5-9 2Z"
        stroke="currentColor"
      />
    </Svg>
  );
}
