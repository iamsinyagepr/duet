import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";

/**
 * How the bar moves as its ScrollView scrolls (the website's collapsingMotion):
 * how much of it shows (its natural place, a pinned bar's height at least, a
 * floating one shown again as it's scrolled back up), so its sticky top, how
 * far it's collapsed, its bar's place inside it and its picture's opacity.
 */
function collapsingMotion(tall: number, bar: number, pinned: boolean, floating: boolean) {
  const range = Math.max(0, tall - bar);
  const fadeStart = range > 0 ? Math.max(0, 1 - 56 / range) : 0;
  let last = 0;
  let revealed = tall;
  return (scrollTop: number) => {
    const top = Math.max(0, scrollTop);
    revealed = Math.min(tall, Math.max(0, revealed - (top - last)));
    last = top;
    const shown = Math.max(tall - top, floating ? revealed : 0, pinned ? bar : 0, 0);
    const shrunk = Math.min(range, tall - Math.min(tall, shown));
    const t = range > 0 ? shrunk / range : 1;
    return { top: Math.min(tall, shown) - tall, t, shrunk, fade: 1 - Math.min(1, Math.max(0, (t - fadeStart) / (1 - fadeStart || 1))) };
  };
}

/**
 * CollapsingBar in the preview: a ScrollView's header, height tall at the top
 * and shrinking to its bar as it's scrolled (the website's W.CollapsingBar,
 * Flutter's SliverAppBar with a FlexibleSpaceBar). It sits first in its
 * ScrollView (.source-scrollview), sticky with a top of minus what it shrinks by.
 */
export function SourceCollapsingBar({
  height,
  collapsedHeight,
  pinned,
  floating,
  color,
  title,
  background,
  leading,
  barTitle,
  actions,
}: {
  height: number;
  collapsedHeight: number;
  pinned: boolean;
  floating: boolean;
  color?: string;
  title?: ReactNode;
  background?: ReactNode;
  leading?: ReactNode;
  barTitle?: ReactNode;
  actions: ReactNode[];
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const scroller = el?.closest(".source-scrollview") as HTMLElement | null;
    if (!el || !scroller) return;
    const move = collapsingMotion(height, collapsedHeight, pinned, floating);
    const update = () => {
      const m = move(scroller.scrollTop);
      el.style.setProperty("--collapse-top", m.top + "px");
      el.style.setProperty("--collapse", String(m.t));
      el.style.setProperty("--collapse-px", m.shrunk + "px");
      el.style.setProperty("--collapse-fade", String(m.fade));
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    return () => scroller.removeEventListener("scroll", update);
  }, [height, collapsedHeight, pinned, floating]);
  return (
    <div
      ref={box}
      style={
        {
          position: "sticky",
          top: "var(--collapse-top, 0px)",
          zIndex: 2,
          height,
          overflow: "hidden",
          background: color ?? "var(--studio-color-surface, var(--fixture-paper))",
        } as CSSProperties
      }
    >
      {background != null && (
        <div style={{ position: "absolute", inset: 0, display: "flex", opacity: "var(--collapse-fade, 1)", transform: "translateY(calc(var(--collapse-px, 0px) * 0.75))" } as CSSProperties}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>{background}</div>
        </div>
      )}
      {title != null && (
        <div style={{ position: "absolute", left: leading != null ? 72 : 0, bottom: 16, fontSize: 22, transformOrigin: "left bottom", transform: "scale(calc(1.5 - 0.5 * var(--collapse, 0)))" } as CSSProperties}>{title}</div>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, top: "var(--collapse-px, 0px)", height: collapsedHeight, display: "flex", alignItems: "center", gap: 8, padding: "0 4px" } as CSSProperties}>
        {leading}
        <div style={{ flex: 1, minWidth: 0, paddingLeft: 12, fontSize: 22 }}>{barTitle}</div>
        {actions.length > 0 && <div style={{ display: "flex", alignItems: "center" }}>{actions}</div>}
      </div>
    </div>
  );
}
