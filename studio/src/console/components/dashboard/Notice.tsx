import type { ReactNode } from 'react';

/**
 * A quiet, non-blocking notice.
 *
 * Used for the one thing a dashboard cannot work out from its own data: that
 * this control plane has no Railway token, so a queued instance is not slow,
 * it is not being built at all.
 */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mt-8 rounded-xl border border-hairline bg-surface p-4 text-sm text-steel">
      {children}
    </div>
  );
}
