import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/**
 * A dialog over the page.
 *
 * **Escape and the backdrop both close it**, because a dialog somebody cannot
 * dismiss without finding the right button is a trap. The backdrop listens on
 * mousedown rather than click so that selecting text inside the panel and
 * releasing outside it does not throw the form away mid-sentence.
 *
 * The page behind is locked while it is open — a modal over a list that still
 * scrolls underneath is how somebody loses their place.
 */
export function Modal({
  title,
  description,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  // At the page's root, so no column's own stacking (a sticky side panel, a
  // map's layers) can put the page above it.
  return createPortal(
    <div
      className="fixed inset-0 z-90 overflow-y-auto bg-slate/50 p-4 backdrop-blur-[2px] sm:p-8"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`mx-auto w-full rounded-xl border border-hairline bg-surface p-6 ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <div className="flex items-start gap-4">
          <div className="min-w-0">
            <h2 className="font-semibold">{title}</h2>
            {description && (
              <p className="mt-1 text-sm leading-relaxed text-steel">
                {description}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-steel transition-colors hover:bg-canvas hover:text-ink"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-4 w-4">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="mt-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
