import { useRef, useState, useEffect } from "react";
import { releasePreviewTurn, requestPreviewTurn } from "../../../../lib/studio/previewQueue";
import type { PreviewDocument } from "../../../../components/studio/StudioCardPreview";
import { built } from "../../../functions/studio/studio-card-preview/index";
import { CardContent } from "./CardContent";
import { PreviewPlaceholder } from "./PreviewPlaceholder";

export function StudioCardPreview({
  example,
}: {
  example: PreviewDocument;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  // In view, a preview still waits its turn to build (lib/studio/previewQueue).
  const [ready, setReady] = useState(() => built.has(example));
  // Whether this card holds a turn it must hand back once it has drawn.
  const holding = useRef(false);
  const handBack = () => {
    if (!holding.current) return;
    holding.current = false;
    releasePreviewTurn();
  };
  useEffect(() => {
    if (!visible || ready) return;
    const cancel = requestPreviewTurn(() => {
      holding.current = true;
      setReady(true);
    });
    return cancel;
  }, [visible, ready]);
  // Gone while holding a turn: pass it on.
  useEffect(() => handBack, []);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    element.inert = true;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={host}
      className="studio-thumbnail pointer-events-none select-none"
      aria-hidden="true"
      data-studio-card-preview
    >
      {visible && ready ? <CardContent example={example} host={host} onDrawn={handBack} /> : <PreviewPlaceholder />}
    </div>
  );
}

export default StudioCardPreview;
