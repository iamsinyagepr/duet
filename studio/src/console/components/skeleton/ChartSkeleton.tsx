import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** A line chart: its gridlines, the line's rough outline, and the axis labels. */
export function ChartSkeleton({ label, className = 'h-56' }: { label: string; className?: string }) {
  return (
    <Loading label={label} className={`relative w-full ${className}`}>
      <div className="absolute inset-y-0 left-0 flex w-10 flex-col justify-between py-1">
        {[0, 1, 2, 3].map((tick) => (
          <Skeleton key={tick} className="h-2 w-7" />
        ))}
      </div>
      <div className="absolute inset-y-0 right-0 left-12 bottom-6">
        {[0, 1, 2, 3].map((line) => (
          <span key={line} aria-hidden="true" className="absolute right-0 left-0 border-t border-dashed border-hairline" style={{ top: `${line * 33}%` }} />
        ))}
        {/* The line draws itself across, holds, and draws again; the area under it breathes. */}
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
          <path d="M0 32 L12 28 L24 30 L36 20 L48 24 L60 14 L72 18 L84 9 L100 12 L100 40 L0 40 Z" className="skeleton-drawn fill-accent/10" />
          <path
            d="M0 32 L12 28 L24 30 L36 20 L48 24 L60 14 L72 18 L84 9 L100 12"
            pathLength="1"
            className="skeleton-trace fill-none stroke-accent/70"
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <div className="absolute right-0 bottom-0 left-12 flex justify-between">
        {[0, 1, 2, 3, 4, 5].map((tick) => (
          <Skeleton key={tick} className="h-2 w-8" />
        ))}
      </div>
    </Loading>
  );
}
