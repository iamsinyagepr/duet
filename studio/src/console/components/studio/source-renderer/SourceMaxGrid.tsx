import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

/**
 * A Grid with maxItemWidth in the preview: as many columns as it takes for
 * none to be wider than that, as Flutter's maxCrossAxisExtent counts them
 * (the website's W.Grid).
 */
export function SourceMaxGrid({ max, gap, style, children }: { max: number; gap: number; style: CSSProperties; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const width = el.clientWidth;
      if (width) setCols(Math.min(100, Math.max(1, Math.ceil(width / (max + gap)))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [max, gap]);
  return (
    <div
      ref={box}
      className="source-grid"
      style={{ ...style, gridTemplateColumns: cols ? `repeat(${cols}, minmax(0, 1fr))` : `repeat(auto-fill, minmax(min(100%, ${max}px), 1fr))` }}
    >
      {children}
    </div>
  );
}
