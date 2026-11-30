import type { ReactNode } from 'react';

/**
 * A section of a page: a title bar, then what's in it — the panels the store
 * editor and the overview are made of. `flush` drops the body's padding, for
 * a list that runs edge to edge.
 */
export function Panel({
  title,
  action,
  flush = false,
  className = '',
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-2xl border border-hairline bg-surface ${className}`}>
      <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <h2 className="min-w-0 truncate text-sm font-semibold">{title}</h2>
        {action && <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}
