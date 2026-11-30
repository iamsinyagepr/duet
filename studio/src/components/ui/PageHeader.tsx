import type { ReactNode } from 'react';

/** A panel. Hairline edge, no shadow — depth comes from the border. */
/**
 * A page's own header, the store editor's shape: what this is on the left
 * (and what state it's in), its actions on the right. Compact on purpose:
 * these are tools, and the screen belongs to what's under it.
 */
export function PageHeader({
  title,
  description,
  leading,
  meta,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Before the title: an avatar, a back link. */
  leading?: ReactNode;
  /** Beside the title: a status pill, a tier. */
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex min-w-0 items-center gap-3">
        {leading}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold">{title}</h1>
            {meta}
          </div>
          {description && <p className="mt-0.5 text-sm text-steel">{description}</p>}
        </div>
      </div>
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
