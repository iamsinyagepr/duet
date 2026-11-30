import { Skeleton } from "./Skeleton";

/** One profile card: avatar or title, status, two figures, a footer control. */
export function CardShape({ avatar, index }: { avatar: boolean; index: number }) {
  return (
    <div className="rounded-2xl border border-hairline bg-surface">
      {avatar && index % 3 === 0 && <Skeleton tone="mark" className="h-16 rounded-t-2xl rounded-b-none" />}
      <div className={`px-4 ${avatar && index % 3 === 0 ? '-mt-6' : 'pt-4'}`}>
        <div className="flex items-start gap-3">
          {avatar ? (
            <Skeleton tone="mark" className="h-12 w-12 rounded-xl ring-2 ring-surface" />
          ) : (
            <div className="flex-1 space-y-1.5">
              <Skeleton className={`h-4 ${index % 2 ? 'w-1/2' : 'w-2/3'}`} />
              <Skeleton className="h-2.5 w-2/5" />
            </div>
          )}
          <div className={`ml-auto flex items-center gap-1.5 ${avatar && index % 3 === 0 ? 'mt-7' : ''}`}>
            <Skeleton tone="accent" className="h-5 w-14 rounded-full" />
            <Skeleton className="h-5 w-2 rounded-full" />
          </div>
        </div>
        {avatar && (
          <div className="mt-2 space-y-1.5">
            <Skeleton className={`h-4 ${index % 2 ? 'w-2/5' : 'w-1/2'}`} />
            <Skeleton className="h-2.5 w-1/3" />
          </div>
        )}
      </div>
      <div className="mx-4 mt-3 grid grid-cols-2 overflow-hidden rounded-xl border border-hairline">
        {[0, 1].map((cell) => (
          <div key={cell} className={`space-y-1.5 p-3 ${cell ? 'border-l border-hairline' : ''}`}>
            <Skeleton className="h-2 w-14" />
            <Skeleton className={`h-4 ${cell ? 'w-16' : 'w-8'}`} />
          </div>
        ))}
      </div>
      <div className="mx-4 mt-3 flex items-center gap-2 border-t border-hairline py-3">
        <Skeleton className="h-5 w-9 rounded-full" />
        <Skeleton className="h-3 w-12" />
      </div>
    </div>
  );
}
