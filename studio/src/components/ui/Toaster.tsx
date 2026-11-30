import { useState, useEffect } from 'react';
import type { ToastRecord } from '../../lib/toast';
import { currentToasts, watchToasts, dismissToast } from '../../lib/toast';
import { Dot } from "./Dot";

/**
 * The notification snackbar — one stack, bottom-right, for whatever
 * `lib/toast.ts` is holding.
 *
 * **Mounted once, at the root.** Every mutation in the app reports here
 * through `main.tsx`'s global `MutationCache` callbacks, so a click that
 * goes quiet — a slow connection, a dropped request — still tells the person
 * who made it that something is happening, even on a screen that has no
 * pending-state UI of its own.
 *
 * `z-[60]`: above `Modal`'s `z-50`, since a save inside a dialog should still
 * surface here rather than behind the backdrop.
 */
export function Toaster() {
  const [toasts, setToasts] = useState<ToastRecord[]>(currentToasts);
  useEffect(() => watchToasts(setToasts), []);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:items-end"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="lift pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-hairline bg-surface px-4 py-3 text-sm"
        >
          {t.kind === 'loading' ? (
            <span
              aria-hidden="true"
              className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-hairline border-t-steel"
            />
          ) : (
            <Dot tone={t.kind === 'success' ? 'live' : 'stopped'} />
          )}
          <p className="min-w-0 flex-1 leading-relaxed">{t.message}</p>
          {t.kind !== 'loading' && (
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss"
              className="shrink-0 leading-none text-steel transition-colors hover:text-ink"
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
