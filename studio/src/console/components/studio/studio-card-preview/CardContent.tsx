import { useRef, useState, useMemo, useEffect } from "react";
import { previewDevices } from "../../../../lib/studio/devices";
import { defaultPreview } from "../../../../lib/studio/types";
import { LivePreviewDataProvider } from "../../../../components/studio/LivePreviewData";
import { StorefrontPreviewProvider } from "../../../../components/studio/StorefrontPreview";
import SourceRenderer from "../../../../components/studio/SourceRenderer";
import type { PreviewDocument } from "../../../../components/studio/StudioCardPreview";
import { build } from "../../../functions/studio/studio-card-preview/index";

export function CardContent({
  example,
  host,
  onDrawn,
}: {
  example: PreviewDocument;
  host: { current: HTMLDivElement | null };
  /** Called once it has drawn: the next preview may build. */
  onDrawn: () => void;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const page =
    example.pages?.find((item) => item.id === example.entryPageId) ??
    example.pages?.[0];
  const source = page?.source ?? example.source;
  const { analysis, components, shell } = useMemo(() => build(example, source), [example, source]);
  // Drawn: the next preview in line may build.
  useEffect(() => {
    const frame = requestAnimationFrame(onDrawn);
    return () => cancelAnimationFrame(frame);
  }, []);
  const settings = "preview" in example ? example.preview : defaultPreview();
  const width = previewDevices[settings.device].width;
  const height = previewDevices[settings.device].height;
  useEffect(() => {
    const element = host.current,
      content = canvas.current;
    if (!element || !content) return;
    const measure = () =>
      setScale(
        Math.max(
          0,
          Math.min(
            (element.clientWidth - 24) / width,
            (element.clientHeight - 20) / Math.max(content.offsetHeight, 1),
            1,
          ),
        ),
      );
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(content);
    measure();
    return () => observer.disconnect();
  }, [host, width, analysis]);
  if (analysis.diagnostics.some((issue) => issue.severity === "error"))
    return (
      <p className="px-4 text-center text-xs text-steel">
        Preview unavailable until source issues are fixed.
      </p>
    );
  return (
    <div
      ref={canvas}
      className="studio-source-stage absolute top-1/2 left-1/2 overflow-hidden"
      style={{
        width,
        maxHeight: height,
        transform: `translate(-50%, -50%) scale(${scale})`,
        transformOrigin: "center",
      }}
    >
      <LivePreviewDataProvider>
        <StorefrontPreviewProvider
          navigate={() => {}}
          currentPage={page}
          pages={example.pages}
        >
          {shell && (
            <SourceRenderer
              analysis={shell}
              settings={settings}
              width={width}
              height={height}
              components={components}
              config={example.config}
            />
          )}
          <SourceRenderer
            analysis={analysis}
            settings={settings}
            width={width}
            height={height}
            components={components}
            config={example.config}
          />
        </StorefrontPreviewProvider>
      </LivePreviewDataProvider>
    </div>
  );
}
