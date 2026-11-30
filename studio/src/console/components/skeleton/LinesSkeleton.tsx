import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** A few lines of a detail: label and value pairs. */
export function LinesSkeleton({ label, lines = 3 }: { label: string; lines?: number; className?: string }) {
  return (
    <Loading label={label} small>
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-4">
          <Skeleton className={`h-3 ${['w-24', 'w-16', 'w-20', 'w-28'][index % 4]}`} />
          <Skeleton className={`h-3 ${['w-16', 'w-12', 'w-20', 'w-10'][index % 4]}`} />
        </div>
      ))}
    </Loading>
  );
}
