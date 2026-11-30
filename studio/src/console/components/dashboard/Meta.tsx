import type { ReactNode } from 'react';

/** A labelled fact. Mono value, because most of these are machine strings. */
export function Meta({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-steel">
        {label}
      </p>
      <div className="mt-1 text-sm">{children}</div>
    </div>
  );
}
