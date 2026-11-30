import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** A map: faint streets, and a few pins. */
export function MapSkeleton({ label, className = '' }: { label: string; className?: string }) {
  return (
    <Loading label={label} className={`relative w-full overflow-hidden bg-canvas ${className}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="skeleton-drawn absolute inset-0 h-full w-full">
        <g className="stroke-hairline" fill="none" vectorEffect="non-scaling-stroke">
          <path d="M0 22 C30 18 55 30 100 24" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
          <path d="M0 64 C25 70 60 56 100 62" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
          <path d="M28 0 C24 30 36 60 30 100" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          <path d="M70 0 C74 40 64 70 72 100" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          <path d="M0 42 L100 46 M48 0 L52 100 M0 84 L100 80 M12 0 L16 100 M88 0 L84 100" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
        </g>
        <rect x="56" y="30" width="12" height="9" rx="1.5" className="fill-hairline/50" />
        <rect x="8" y="48" width="14" height="11" rx="1.5" className="fill-hairline/50" />
      </svg>
      {[
        [32, 26],
        [60, 52],
        [44, 72],
      ].map(([x, y]) => (
        <span key={x} aria-hidden="true" className="absolute flex -translate-x-1/2 -translate-y-full flex-col items-center" style={{ left: `${x}%`, top: `${y}%` }}>
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="-mt-1 h-2.5 w-2.5 rotate-45 rounded-none" />
        </span>
      ))}
    </Loading>
  );
}
