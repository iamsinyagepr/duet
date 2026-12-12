import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * FittedBox in the preview: its child laid out at its own size, then scaled
 * to the space it's given, keeping its shape (the website's W.FittedBox).
 */
export function SourceFittedBox({ fit, alignment, children }: { fit: string; alignment: string; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const box = outer.current;
    const child = inner.current;
    if (!box || !child || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = child.offsetWidth;
      const h = child.offsetHeight;
      if (!w || !h) return setScale(1);
      const sx = box.clientWidth ? box.clientWidth / w : Infinity;
      const sy = box.clientHeight ? box.clientHeight / h : Infinity;
      const contain = Math.min(sx, sy);
      if (!Number.isFinite(contain)) return setScale(1);
      const cover = Math.max(sx, sy);
      setScale(fit === "cover" && Number.isFinite(cover) ? cover : fit === "scaleDown" ? Math.min(1, contain) : contain);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(child);
    measure();
    return () => observer.disconnect();
  }, [fit]);
  const x = /Left$|^left/.test(alignment) ? 0 : /Right$|^right/.test(alignment) ? 100 : 50;
  const y = /^top/.test(alignment) ? 0 : /^bottom/.test(alignment) ? 100 : 50;
  const place = (p: number) => (p === 0 ? "flex-start" : p === 100 ? "flex-end" : "center");
  return (
    <div ref={outer} style={{ display: "flex", width: "100%", height: "100%", minWidth: 0, overflow: "hidden", justifyContent: place(x), alignItems: place(y) }}>
      <div ref={inner} style={{ flex: "none", width: "max-content", transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: `${x}% ${y}%` }}>
        {children}
      </div>
    </div>
  );
}
