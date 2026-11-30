import { useState, useEffect } from 'react';

/**
 * A value somebody has to paste somewhere else — an address, an id.
 *
 * The value stays selectable text and the button is an accelerant, not the
 * only way to get it: `navigator.clipboard` is refused outright on an insecure
 * origin and in some embedded browsers, and a copy button that silently does
 * nothing is worse than no button.
 */
export function Copyable({
  value,
  className = '',
}: {
  value: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      <code className="min-w-0 truncate font-mono text-xs text-steel">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard
            ?.writeText(value)
            .then(() => setCopied(true))
            .catch(() => {
              /* Blocked. The value is on screen and can be selected. */
            });
        }}
        className="shrink-0 rounded-md border border-hairline px-2 py-0.5 text-[11px] text-steel transition-colors hover:border-steel hover:text-ink"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}
