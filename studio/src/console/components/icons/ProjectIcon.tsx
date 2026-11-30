import type { IconProps } from "../../../components/icons";
import { Svg } from "./Svg";

/** Project navigation uses the same outline grid as the rest of the rail. */
export function ProjectIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"
        stroke="currentColor"
      />
    </Svg>
  );
}
