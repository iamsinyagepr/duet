import { Skeleton } from "../../../../components/Skeleton";
import { Loading } from "./Loading";
import { ComponentCardShape } from "./ComponentCardShape";

/** The hub: its heading and New project, the starter banner, then your projects. */
export function HubSkeleton() {
  return (
    <Loading label="your projects" className="space-y-8 p-6 lg:p-9">
      <div className="flex items-end gap-4">
        <div className="flex-1 space-y-3">
          <Skeleton className="h-2.5 w-40" />
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
        </div>
        <Skeleton tone="accent" className="h-11 w-36 rounded-lg" />
      </div>
      <div className="grid gap-6 rounded-2xl border border-hairline bg-surface p-8 md:grid-cols-2">
        <div className="space-y-4">
          <Skeleton className="h-5 w-28 rounded-md" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3.5 w-28" />
        </div>
        <div className="hidden items-center justify-center gap-6 md:flex">
          <Skeleton tone="mark" className="h-36 w-64 -rotate-3 rounded-xl" />
          <Skeleton tone="mark" className="h-40 w-32 rotate-6 rounded-xl" />
        </div>
      </div>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-3 w-4" />
          <Skeleton className="ml-auto h-3 w-28" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-64 rounded-lg" />
          <Skeleton className="h-9 w-60 rounded-lg" />
          <Skeleton className="ml-auto h-9 w-32 rounded-lg" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <ComponentCardShape key={index} index={index} />
          ))}
        </div>
      </div>
    </Loading>
  );
}
