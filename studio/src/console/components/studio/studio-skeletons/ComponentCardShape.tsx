import { Skeleton } from "../../../../components/Skeleton";

/** One component in a catalogue: its preview, name, author, and a tag. */
export function ComponentCardShape({ index }: { index: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
      <div className="flex h-36 flex-col justify-center gap-2 bg-canvas p-5">
        {index % 3 === 0 ? (
          <>
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </>
        ) : index % 3 === 1 ? (
          <div className="flex gap-3">
            <Skeleton tone="mark" className="h-16 w-16 rounded-xl" />
            <div className="flex-1 space-y-2 pt-1">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton tone="accent" className="h-6 w-20 rounded-full" />
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            {[0, 1, 2].map((chip) => (
              <Skeleton key={chip} className="h-7 flex-1 rounded-full" />
            ))}
          </div>
        )}
      </div>
      <div className="space-y-2 p-4">
        <div className="flex items-center gap-2">
          <Skeleton className={`h-4 ${index % 2 ? "w-28" : "w-36"}`} />
          <Skeleton tone="accent" className="ml-auto h-5 w-12 rounded-full" />
        </div>
        <Skeleton className="h-3 w-2/3" />
        <div className="flex items-center gap-2 pt-1">
          <Skeleton tone="mark" className="h-5 w-5 rounded-full" />
          <Skeleton className="h-2.5 w-20" />
        </div>
      </div>
    </div>
  );
}
