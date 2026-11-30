import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** An invoice: who it's from and to, its lines, and the total at the foot. */
export function InvoiceSkeleton({ label = 'the invoice' }: { label?: string }) {
  return (
    <Loading label={label} className="rounded-2xl border border-hairline bg-surface p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <div className="ml-auto space-y-2 text-right">
          <Skeleton className="ml-auto h-6 w-32" />
          <Skeleton className="ml-auto h-3 w-24" />
        </div>
      </div>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {[0, 1].map((side) => (
          <div key={side} className="space-y-2">
            <Skeleton className="h-2.5 w-12" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="mt-8 divide-y divide-hairline border-y border-hairline">
        {['w-1/2', 'w-2/5', 'w-3/5'].map((width) => (
          <div key={width} className="flex items-center gap-4 py-3">
            <Skeleton className={`h-3.5 ${width}`} />
            <Skeleton className="ml-auto h-3.5 w-16" />
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-4">
        <Skeleton className="ml-auto h-3 w-12" />
        <Skeleton className="h-6 w-24" />
      </div>
    </Loading>
  );
}
