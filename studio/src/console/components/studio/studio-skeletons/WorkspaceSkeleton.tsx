import { Skeleton } from "../../../../components/Skeleton";
import { Loading } from "./Loading";

/** The editor: the explorer (variants, the widget tree, options, states), the canvas with its cards, and the phone. */
export function WorkspaceSkeleton() {
  return (
    <Loading label="the editor" className="grid h-[var(--app-height)] min-h-[520px] grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_440px]">
      <div className="hidden space-y-5 border-r border-hairline p-4 md:block">
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-3" />
        </div>
        {[
          ["w-16", 1],
          ["w-14", 0],
          ["w-12", 4],
        ].map(([width, rows], section) => (
          <div key={section} className="space-y-2.5 border-t border-hairline pt-4">
            <div className="flex items-center gap-2">
              <Skeleton className="h-2 w-2 rounded-full" />
              <Skeleton className={`h-2.5 ${width}`} />
              <Skeleton className="ml-auto h-3 w-3" />
            </div>
            {Array.from({ length: Number(rows) }, (_, row) => (
              <div key={row} className="flex items-center gap-2">
                <span className="h-4 w-0.5 rounded bg-hairline" aria-hidden="true" />
                <Skeleton className={`h-3 ${["w-14", "w-10", "w-12", "w-16"][row]}`} />
                <Skeleton className="h-2.5 w-10" />
                <Skeleton className="h-2.5 w-8" />
              </div>
            ))}
            {rows === 0 && <Skeleton className="h-3 w-16" />}
          </div>
        ))}
        <div className="space-y-2 border-t border-hairline pt-4">
          <Skeleton className="h-3 w-24" />
          {["w-20", "w-24", "w-28"].map((width, index) => (
            <div key={index} className="flex items-center gap-2 pl-3">
              <span className="h-px w-3 bg-hairline" aria-hidden="true" />
              <Skeleton className={`h-3 ${width}`} />
            </div>
          ))}
        </div>
      </div>

      {/* The canvas: dotted, with the floating header, a few cards, and the zoom bar. */}
      <div
        className="relative overflow-hidden"
        style={{ backgroundImage: "radial-gradient(color-mix(in srgb, var(--color-steel) 28%, transparent) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
      >
        <div className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-hairline bg-surface px-2 py-1.5">
          <Skeleton tone="mark" className="h-7 w-7 rounded-lg" />
          <div className="space-y-1 px-1">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-2 w-12" />
          </div>
          <div className="flex gap-1 rounded-lg border border-hairline p-0.5">
            <Skeleton className="h-6 w-14 rounded-md" />
            <Skeleton className="h-6 w-10 rounded-md" />
            <Skeleton className="h-6 w-10 rounded-md" />
          </div>
          <Skeleton className="h-7 w-7 rounded-lg" />
        </div>
        <div className="absolute top-24 left-10 grid grid-cols-2 gap-x-12 gap-y-5">
          {[0, 1, 2, 3].map((card) => (
            <div key={card} className={`w-52 space-y-3 rounded-xl border border-hairline bg-surface p-4 ${card % 2 ? "border-l-4" : "border-l-4"}`}>
              <div className="flex items-center gap-2">
                <Skeleton className="h-3 w-2" />
                <Skeleton className={`h-3 ${card % 2 ? "w-12" : "w-10"}`} />
                <Skeleton className="h-3 w-10" />
                <Skeleton className="ml-auto h-3.5 w-3.5" />
              </div>
              {card % 2 ? (
                <>
                  <Skeleton tone="accent" className="h-7 w-28 rounded-full" />
                  <div className="flex items-center gap-2">
                    <Skeleton tone="accent" className="h-4 w-7 rounded-full" />
                    <Skeleton className="h-2.5 w-6" />
                  </div>
                </>
              ) : (
                <Skeleton className="h-8 w-full rounded-lg" />
              )}
            </div>
          ))}
        </div>
        <div className="absolute bottom-3 left-4 flex items-center gap-2 rounded-xl border border-hairline bg-surface px-3 py-2">
          <Skeleton className="h-3 w-3" />
          <Skeleton className="h-3 w-9" />
          <Skeleton className="h-3 w-3" />
          <span className="mx-1 h-4 w-px bg-hairline" aria-hidden="true" />
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      </div>

      {/* The phone: its toolbar, the device, a screen of content. */}
      <div className="hidden flex-col items-center gap-4 p-4 xl:flex">
        <div className="flex items-center gap-2 rounded-xl border border-hairline bg-surface px-2 py-1.5">
          <Skeleton tone="mark" className="h-6 w-16 rounded-lg" />
          <Skeleton className="h-6 w-20 rounded-lg" />
          <Skeleton className="h-6 w-6 rounded-lg" />
          <Skeleton className="h-6 w-6 rounded-lg" />
        </div>
        <div className="w-[340px] flex-1 rounded-[44px] border-[10px] border-hairline bg-surface p-5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-8" />
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-3 w-10" />
          </div>
          <Skeleton className="mt-8 h-6 w-28" />
          <Skeleton tone="accent" className="mt-5 h-24 w-full rounded-2xl" />
          <Skeleton className="mt-3 h-11 w-full rounded-lg" />
          <div className="mt-6 grid grid-cols-2 gap-3">
            <Skeleton tone="mark" className="h-24 rounded-xl" />
            <Skeleton tone="mark" className="h-24 rounded-xl" />
          </div>
        </div>
      </div>
    </Loading>
  );
}
