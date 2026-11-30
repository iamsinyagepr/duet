import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";
import { FieldShape } from "./FieldShape";

/** The brand editor: the explorer, the floating header, the item and its options on the canvas, the details panel. */
export function BrandEditorSkeleton() {
  return (
    <Loading label="brand" className="grid h-[var(--app-height)] min-h-[480px] lg:grid-cols-[300px_minmax(0,1fr)]">
      <div className="hidden space-y-3 border-r border-hairline p-3 lg:block">
        <Skeleton className="h-9 w-full rounded-lg" />
        <div className="flex gap-1">
          {['w-10', 'w-16', 'w-20', 'w-16'].map((width, index) => (
            <Skeleton key={index} className={`h-5 rounded-full ${width}`} />
          ))}
        </div>
        <div className="flex items-center justify-between pt-3">
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="h-3 w-3" />
        </div>
        {[3, 2, 4].map((items, section) => (
          <div key={section} className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-3 w-3" />
              <Skeleton className={`h-3.5 ${['w-24', 'w-16', 'w-20'][section]}`} />
              <Skeleton className="ml-auto h-3 w-4" />
            </div>
            <div className="ml-4 space-y-2 border-l border-hairline pl-2">
              {Array.from({ length: items }, (_, item) => (
                <div key={item} className="flex items-center gap-2">
                  <Skeleton tone="mark" className="h-6 w-6 rounded" />
                  <Skeleton className={`h-3 ${['w-24', 'w-32', 'w-20', 'w-28'][item]}`} />
                  <Skeleton className="ml-auto h-3 w-12" />
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="border-t border-hairline pt-3">
          <Skeleton className="h-2.5 w-24" />
          {[0, 1].map((group) => (
            <div key={group} className="mt-2 flex items-center justify-between">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-10" />
            </div>
          ))}
        </div>
      </div>

      <div className="relative overflow-hidden p-3">
        {/* The floating header: back, the brand, counts, Stores, Stock, + Add. */}
        <div className="mx-auto flex w-fit items-center gap-2 rounded-xl border border-hairline bg-surface px-2 py-1.5">
          <Skeleton tone="mark" className="h-8 w-8 rounded-lg" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-3 w-24" />
          <span className="mx-1 h-5 w-px bg-hairline" />
          <Skeleton className="h-6 w-16 rounded-lg" />
          <Skeleton className="h-6 w-14 rounded-lg" />
          <Skeleton className="h-7 w-14 rounded-lg" />
        </div>

        <div className="mt-8 ml-6 w-64 space-y-10">
          {/* The item: picture, name and price, its switches, its stock. */}
          <div className="rounded-[14px] border border-dashed border-hairline p-3">
            <Skeleton className="mb-3 h-2.5 w-16" />
            <div className="space-y-3 rounded-xl border border-hairline bg-surface p-4">
              <div className="flex gap-3">
                <Skeleton tone="mark" className="h-14 w-14 rounded-xl" />
                <div className="flex-1 space-y-1.5 pt-1">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
              {['w-14', 'w-16', 'w-14'].map((width, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Skeleton tone="accent" className="h-4 w-7 rounded-full" />
                  <Skeleton className={`h-2.5 ${width}`} />
                </div>
              ))}
              <div className="space-y-1 rounded-lg border border-hairline p-2">
                <Skeleton className="h-2 w-10" />
                <Skeleton className="h-2.5 w-28" />
              </div>
            </div>
          </div>
          {/* A linked option group with its options. */}
          <div className="rounded-[14px] border border-dashed border-hairline p-3">
            <Skeleton className="mb-3 h-2.5 w-12" />
            <div className="space-y-2 rounded-xl border border-hairline bg-surface p-4">
              <div className="flex items-center gap-2">
                <Skeleton className="h-2.5 w-14" />
                <Skeleton className="ml-auto h-2.5 w-20" />
              </div>
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-6 w-full rounded-lg" />
            </div>
            <div className="mt-3 space-y-2 rounded-xl border border-hairline bg-surface p-3">
              <div className="flex items-center gap-2">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="ml-auto h-3 w-12" />
              </div>
              <Skeleton className="h-8 w-full rounded-lg" />
            </div>
          </div>
        </div>

        {/* The details panel: a heading and the item's fields. */}
        <div className="absolute top-16 right-3 hidden w-[280px] space-y-3 rounded-2xl border border-hairline bg-surface p-3.5 xl:block">
          <Skeleton className="h-4 w-16" />
          <FieldShape />
          <FieldShape wide={false} />
          <FieldShape />
          <FieldShape />
          <Skeleton className="h-8 w-24 rounded-lg" />
        </div>
      </div>
    </Loading>
  );
}
