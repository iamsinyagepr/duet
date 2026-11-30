import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** An image library: square thumbnails, each with its date under it. */
export function TilesSkeleton({ label, count = 12 }: { label: string; count?: number }) {
  return (
    <Loading label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border border-hairline bg-surface">
            <Skeleton tone="mark" className="absolute inset-0 rounded-none" />
            <svg viewBox="0 0 24 24" className="skeleton-drawn relative h-7 w-7 text-accent/40" aria-hidden="true">
              <path fill="currentColor" d="M5 21q-.82 0-1.41-.59T3 19V5q0-.82.59-1.41T5 3h14q.82 0 1.41.59T21 5v14q0 .82-.59 1.41T19 21zm1-4h12l-3.75-5-3 4L9 13z" />
            </svg>
          </div>
          <Skeleton className="mt-1.5 h-2.5 w-2/3" />
        </div>
      ))}
    </Loading>
  );
}
