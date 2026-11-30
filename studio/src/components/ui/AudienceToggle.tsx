import { useAudience } from "../../lib/audienceContext";

/**
 * Plain or technical, in one control.
 *
 * A segmented pair rather than a single icon button: unlike light/dark there
 * is no shared symbol for "explains this with jargon" versus "explains this
 * without it", so the two states are named rather than drawn. Requires an
 * `AudienceProvider` above it in the tree — only the marketing shell mounts
 * one, since /app is for somebody who has already signed up.
 */
export function AudienceToggle({ className = '' }: { className?: string }) {
  const [audience, setAudience] = useAudience();

  return (
    <div
      role="group"
      aria-label="Show this site in plain or technical language"
      className={`flex items-center gap-0.5 rounded-lg border border-hairline p-0.5 text-xs ${className}`}
    >
      {(['basic', 'technical'] as const).map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setAudience(option)}
          aria-pressed={audience === option}
          className={`rounded px-2.5 py-1 font-medium transition-colors ${
            audience === option
              ? 'bg-ink text-on-ink'
              : 'text-steel hover:text-ink'
          }`}
        >
          {option === 'basic' ? 'Plain' : 'Technical'}
        </button>
      ))}
    </div>
  );
}
