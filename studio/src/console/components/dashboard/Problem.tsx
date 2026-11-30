import type { ReactNode } from 'react';

/** Something the server refused, in its own words. */
export function Problem({ children }: { children: ReactNode }) {
  return <p className="text-sm text-danger">{children}</p>;
}
