import { Skeleton } from "./Skeleton";

/** A switch row: name, detail, and the toggle. */
export function SwitchShape() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 space-y-1">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-2.5 w-32" />
      </div>
      <Skeleton className="h-5 w-9 rounded-full" />
    </div>
  );
}
