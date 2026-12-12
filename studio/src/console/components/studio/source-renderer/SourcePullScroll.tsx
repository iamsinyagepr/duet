import { type CSSProperties, type ReactNode, useRef, useState } from "react";

/**
 * A ScrollView with onRefresh in the preview: dragged down from its top
 * (mouse or touch) 64px, it runs onRefresh and a spinner shows for a moment
 * (the website's pull, and Flutter's RefreshIndicator).
 */
export function SourcePullScroll({
  label,
  style,
  onRefresh,
  children,
}: {
  label: string;
  style: CSSProperties;
  onRefresh(): void;
  children: ReactNode;
}) {
  const start = useRef<number | null>(null);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  return (
    <div
      className="source-scrollview"
      role="region"
      aria-label={label}
      aria-busy={busy || undefined}
      tabIndex={0}
      style={style}
      onPointerDown={(event) => {
        if (!busy && event.currentTarget.scrollTop <= 0) start.current = event.clientY;
      }}
      onPointerMove={(event) => {
        if (start.current == null) return;
        const d = event.clientY - start.current;
        if (d > 8 && pull === 0) event.currentTarget.setPointerCapture(event.pointerId);
        setPull(d <= 0 || event.currentTarget.scrollTop > 0 ? 0 : Math.min(96, d / 2));
      }}
      onPointerUp={() => {
        if (start.current == null) return;
        start.current = null;
        // Half the pointer's travel shows: 64px of it pulls far enough.
        if (pull >= 32) {
          setBusy(true);
          onRefresh();
          window.setTimeout(() => setBusy(false), 600);
        }
        setPull(0);
      }}
      onPointerCancel={() => {
        start.current = null;
        setPull(0);
      }}
    >
      {(pull > 0 || busy) && (
        <div style={{ height: busy ? 48 : pull, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }} aria-hidden="true">
          <span className="source-spinner" style={{ width: 24, height: 24, borderWidth: 2.4, opacity: busy ? 1 : Math.min(1, pull / 32) }} />
        </div>
      )}
      <div className="source-scrollview-content" style={{ minWidth: 0 }}>
        {children}
      </div>
    </div>
  );
}
