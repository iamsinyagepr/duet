import { Skeleton } from "./Skeleton";

/** The right-hand filters panel: its header, a search, and option groups. */
export function FilterPanelShape() {
  return (
    <div className="hidden h-fit rounded-2xl border border-hairline bg-surface lg:block">
      <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <Skeleton className="h-4 w-4" />
        <Skeleton className="h-3.5 w-14" />
      </div>
      <div className="p-3">
        <Skeleton className="h-9 w-full rounded-lg" />
      </div>
      {[3, 4].map((options, group) => (
        <div key={group} className="space-y-2 border-t border-hairline p-4">
          <Skeleton className="h-2.5 w-20" />
          {Array.from({ length: options }, (_, index) => (
            <div key={index} className="flex items-center gap-2">
              <Skeleton className="h-3.5 w-3.5 rounded-full" />
              <Skeleton className={`h-3 ${['w-16', 'w-20', 'w-12', 'w-24'][index]}`} />
              <Skeleton className="ml-auto h-3 w-4" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
