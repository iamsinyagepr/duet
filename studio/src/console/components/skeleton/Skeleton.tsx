import type { CSSProperties } from 'react';

/**
 * Retired: loading states are the one animation now (Loading, Loader), not
 * shapes of what's coming. Kept as nothing so the few places that still
 * place one render no stray grey box.
 */
export function Skeleton(_props: { className?: string; style?: CSSProperties; tone?: 'mark' | 'accent' }) {
  return null;
}
