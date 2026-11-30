import type { ReactNode } from 'react';
import { Loader } from './Loader';

/**
 * Something not here yet: announced once to a screen reader ("Loading
 * orders") and shown as the loading animation in the middle of the space it
 * will take. The shapes the skeletons used to draw as [children] are no
 * longer drawn — every loading state is the one animation now — so the
 * skeleton components can keep passing them while they're retired.
 */
export function Loading({
  label,
  small = false,
}: {
  label: string;
  className?: string;
  /** Retired with the skeletons' build order; accepted and ignored. */
  pace?: { step: number; last: number };
  /** A loader that fits inside a panel or a row rather than a page. */
  small?: boolean;
  children?: ReactNode;
}) {
  return (
    <div role="status" aria-label={'Loading ' + label} className={`loading-area ${small ? 'is-small' : ''}`}>
      <span className="sr-only">Loading {label}…</span>
      <Loader small={small} />
    </div>
  );
}
