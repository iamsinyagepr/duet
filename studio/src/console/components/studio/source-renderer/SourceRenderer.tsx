import type { Props } from "../../../../components/studio/SourceRenderer";
import { RenderBoundary } from "../../../../components/studio/SourceRenderer";
import { SourceContent } from "./SourceContent";

export function SourceRenderer(props: Props) {
  return (
    <RenderBoundary
      key={
        props.analysis.source +
        ":" +
        JSON.stringify(props.settings) +
        ":" +
        Object.values(props.components ?? {})
          .map((component) => component.source)
          .join("\n")
      }
    >
      <SourceContent {...props} />
    </RenderBoundary>
  );
}

export default SourceRenderer;
