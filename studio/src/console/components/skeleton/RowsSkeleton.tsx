import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** Rows of a list: a mark, a name and a detail, and a control on the right. */
export function RowsSkeleton({ label, rows = 5 }: { label: string; rows?: number; className?: string }) {
  return (
    <Loading label={label} small>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-3">
          <Skeleton tone="mark" className="h-9 w-9 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className={`h-3.5 ${['w-1/2', 'w-2/5', 'w-3/5'][index % 3]}`} />
            <Skeleton className={`h-2.5 ${['w-1/3', 'w-1/4', 'w-2/5'][index % 3]}`} />
          </div>
          <Skeleton tone="accent" className="h-5 w-9 rounded-full" />
          <Skeleton className="h-4 w-1.5 rounded-full" />
        </div>
      ))}
    </Loading>
  );
}
