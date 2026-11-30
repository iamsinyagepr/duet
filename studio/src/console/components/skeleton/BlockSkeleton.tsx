import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** Something without a more particular shape: a panel with a heading and its contents. */
export function BlockSkeleton({ label, className = 'h-80' }: { label: string; className?: string }) {
  return (
    <Loading label={label}>
      <div className={`flex w-full flex-col gap-3 rounded-2xl border border-hairline bg-surface p-4 ${className}`}>
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="ml-auto h-7 w-24 rounded-lg" />
        </div>
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="w-full flex-1 rounded-xl" />
      </div>
    </Loading>
  );
}
