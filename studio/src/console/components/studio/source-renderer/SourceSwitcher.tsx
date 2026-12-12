import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

/** Switcher's effect: where the new child starts and the old one ends (the website's SWITCH_EFFECTS). */
const EFFECTS: Record<string, [opacity: number, x: string, y: string, scale: number]> = {
  fade: [0, "0", "0", 1],
  scale: [1, "0", "0", 0],
  pop: [0, "0", "0", 0],
  slideLeft: [1, "100%", "0", 1],
  slideRight: [1, "-100%", "0", 1],
  slideUp: [1, "0", "100%", 1],
  slideDown: [1, "0", "-100%", 1],
};

/**
 * Switcher in the preview: when value changes, the child it showed fades
 * out over the new one fading in (the website's W.Switcher).
 */
export function SourceSwitcher({ value, duration, effect = "fade", children }: { value: string; duration: number; effect?: string; children: ReactNode }) {
  // What it showed last, to fade out when value changes.
  const latest = useRef<{ key: string; node: ReactNode }>({ key: value, node: children });
  const [shown, setShown] = useState(value);
  const [leaving, setLeaving] = useState<{ key: string; node: ReactNode } | null>(null);
  if (shown !== value) {
    setShown(value);
    setLeaving(latest.current);
  }
  useEffect(() => {
    latest.current = { key: value, node: children };
  });
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), duration);
    return () => window.clearTimeout(timer);
  }, [leaving, duration]);
  const timing = { animationDuration: `${duration}ms` };
  const [o, x, y, s] = EFFECTS[effect] ?? EFFECTS.fade;
  const look = { "--source-switch-o": o, "--source-switch-x": x, "--source-switch-y": y, "--source-switch-s": s } as CSSProperties;
  return (
    <div className="source-switcher" style={look}>
      {leaving && (
        <div key={"out:" + leaving.key} className="source-switcher-leaving" style={timing} aria-hidden="true">
          {leaving.node}
        </div>
      )}
      <div key={"in:" + value} className={leaving ? "source-switcher-entering" : undefined} style={timing}>
        {children}
      </div>
    </div>
  );
}
