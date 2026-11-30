

/** The upward vector from the logo — the one graphic motif. */
export function Arrow({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`inline-block h-[1em] w-[1em] ${className}`}
    >
      <path
        d="M5 19 19 5M19 5h-9M19 5v9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
