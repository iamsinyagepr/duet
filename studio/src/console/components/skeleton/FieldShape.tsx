import { Skeleton } from "./Skeleton";

/** A label over a field, as in a form. */
export function FieldShape({ wide = true }: { wide?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Skeleton className="h-2.5 w-16" />
      <Skeleton className={`h-8 rounded-lg ${wide ? 'w-full' : 'w-2/3'}`} />
    </div>
  );
}
