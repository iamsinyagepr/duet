import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";
import { ChartSkeleton } from "./ChartSkeleton";
import { FilterPanelShape } from "./FilterPanelShape";
import { platform } from "../../../platform";

/** The Overview: its controls, the four figures, the trend chart, and the breakdowns. */
export function OverviewSkeleton() {
  // The desktop app keeps filters in the title bar: no column for them.
  const rail = Boolean(platform().windowFrame);
  return (
    <Loading label="the overview" className={rail ? "" : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_272px] lg:items-start"}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-64 rounded-lg" />
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="ml-auto h-7 w-36 rounded-full" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {['w-16', 'w-20', 'w-14', 'w-24'].map((width, index) => (
            <div key={index} className="space-y-2 rounded-2xl border border-hairline bg-surface p-4">
              <Skeleton className={`h-2.5 ${width}`} />
              <Skeleton className="h-7 w-24" />
              <Skeleton tone="accent" className="h-4 w-20 rounded-full" />
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-hairline bg-surface p-4">
          <div className="mb-4 flex items-center gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="ml-auto h-7 w-36 rounded-lg" />
          </div>
          <ChartSkeleton label="the trend" className="h-56" />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {[0, 1].map((panel) => (
            <div key={panel} className="space-y-3 rounded-2xl border border-hairline bg-surface p-4">
              <Skeleton className="h-4 w-28" />
              {['w-4/5', 'w-3/5', 'w-2/5', 'w-1/4'].map((width) => (
                <div key={width} className="space-y-1">
                  <div className="flex justify-between">
                    <Skeleton className="h-2.5 w-20" />
                    <Skeleton className="h-2.5 w-10" />
                  </div>
                  <Skeleton tone="mark" className={`h-2 rounded-full ${width}`} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      {!rail && <FilterPanelShape />}
    </Loading>
  );
}
