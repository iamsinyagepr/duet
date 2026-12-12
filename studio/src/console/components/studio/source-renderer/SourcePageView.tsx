import { type ReactNode, useRef, useState } from "react";

/** PageView in the preview: pages as wide as it is, snapping one at a time (the website's W.PageView). */
export function SourcePageView({ pages, showDots, onPage, vertical = false }: { pages: ReactNode[]; showDots: boolean; onPage(page: number): void; vertical?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const go = (next: number) => {
    const el = track.current;
    const at = Math.max(0, Math.min(pages.length - 1, next));
    if (el) el.scrollTo(vertical ? { top: at * el.clientHeight, behavior: "smooth" } : { left: at * el.clientWidth, behavior: "smooth" });
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minWidth: 0 }}>
      <div
        ref={track}
        style={
          vertical
            ? { flex: 1, display: "flex", flexDirection: "column", overflowY: "auto", scrollSnapType: "y mandatory", scrollbarWidth: "none", overscrollBehaviorY: "contain", minHeight: 0 }
            : { flex: 1, display: "flex", overflowX: "auto", scrollSnapType: "x mandatory", scrollbarWidth: "none", overscrollBehaviorX: "contain" }
        }
        onScroll={(event) => {
          const el = event.currentTarget;
          const [offset, size] = vertical ? [el.scrollTop, el.clientHeight] : [el.scrollLeft, el.clientWidth];
          const at = Math.round(offset / (size || 1));
          if (at !== index && Math.abs(offset - at * size) < 2) {
            setIndex(at);
            onPage(at);
          }
        }}
      >
        {pages.map((page, i) => (
          <div key={i} aria-roledescription="page" aria-label={`${i + 1} of ${pages.length}`} style={{ flex: "0 0 100%", minWidth: 0, minHeight: 0, scrollSnapAlign: "start", scrollSnapStop: "always" }}>
            {page}
          </div>
        ))}
      </div>
      {showDots && pages.length > 1 && (
        <div style={{ display: "flex", justifyContent: "center", gap: 6, paddingTop: 8 }}>
          {pages.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Page ${i + 1}`}
              aria-current={i === index}
              onClick={() => go(i)}
              style={{ width: i === index ? 18 : 8, height: 8, padding: 0, border: 0, borderRadius: 4, cursor: "pointer", background: i === index ? "var(--color-primary)" : "var(--color-border)", transition: "width 200ms ease-out" }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
