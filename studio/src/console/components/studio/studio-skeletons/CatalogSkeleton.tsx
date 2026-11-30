import { Skeleton } from "../../../../components/Skeleton";
import { Loading } from "./Loading";
import { ComponentCardShape } from "./ComponentCardShape";

/** A grid of templates: its heading, then cards. */
export function CatalogSkeleton({ label = "components", count = 9 }: { label?: string; count?: number }) {
  return (
    <Loading label={label} className="space-y-5 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-64 rounded-lg" />
        <div className="flex gap-1 rounded-lg border border-hairline p-0.5">
          {["w-12", "w-20", "w-16", "w-14"].map((width) => (
            <Skeleton key={width} className={`h-7 rounded-md ${width}`} />
          ))}
        </div>
        <Skeleton className="ml-auto h-9 w-36 rounded-lg" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: count }, (_, index) => (
          <ComponentCardShape key={index} index={index} />
        ))}
      </div>
    </Loading>
  );
}
