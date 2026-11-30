import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** The shift calendar: its header, a row per day, hour columns, a few shifts. */
export function CalendarSkeleton({ label, className = '' }: { label: string; className?: string }) {
  const shifts: Record<number, [number, number][]> = { 1: [[18, 34]], 2: [[30, 52], [60, 72]], 4: [[12, 40]], 5: [[44, 70]] };
  return (
    <Loading label={label} className={`overflow-hidden rounded-2xl border border-hairline bg-surface ${className}`}>
      <div className="flex items-center gap-3 border-b border-hairline p-3">
        <Skeleton className="h-8 w-32 rounded-lg" />
        <Skeleton className="h-4 w-36" />
        <Skeleton className="ml-auto h-3 w-16" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-8 w-32 rounded-lg" />
      </div>
      <div className="grid grid-cols-[6rem_1fr] border-b border-hairline">
        <span />
        <div className="flex justify-between px-2 py-2">
          {Array.from({ length: 8 }, (_, hour) => (
            <Skeleton key={hour} className="h-2 w-8" />
          ))}
        </div>
      </div>
      {Array.from({ length: 7 }, (_, day) => (
        <div key={day} className="grid h-14 grid-cols-[6rem_1fr] border-b border-hairline last:border-0">
          <div className="flex items-center gap-2 border-r border-hairline px-3">
            <Skeleton className="h-2.5 w-7" />
            <Skeleton className="h-3.5 w-5" />
          </div>
          <div className="relative">
            {(shifts[day] ?? []).map(([from, to]) => (
              <Skeleton key={'s' + from} className="absolute top-2 bottom-2 rounded-lg" style={{ left: `${from}%`, width: `${to - from}%` }} />
            ))}
          </div>
        </div>
      ))}
    </Loading>
  );
}
