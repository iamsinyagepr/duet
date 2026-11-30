import type { ReactNode } from 'react';

/**
 * The shared pieces, so the brand rules live in one place rather than being
 * retyped per page. Everything here obeys two of them: hairline borders instead
 * of shadows, and the accent reserved for a primary action or a live state.
 */

export function Container({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    // The site's one gutter. Pages don't override it, so the header, footer
    // and every section's content share a left edge at every width.
    <div className={`mx-auto w-full max-w-6xl px-6 lg:px-10 ${className}`}>
      {children}
    </div>
  );
}
