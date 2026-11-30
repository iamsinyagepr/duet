import { useState, useEffect, useRef } from "react";

/** A state's or option's name, edited in place: Enter or leaving renames, Escape reverts. */
export function NameField({
  value,
  label,
  readOnly,
  onCommit,
  className = "studio-canvas-name",
  autoFocus,
  onDone,
}: {
  value: string;
  label: string;
  readOnly: boolean;
  onCommit: (name: string) => void;
  className?: string;
  autoFocus?: boolean;
  /** After committing or cancelling (leaving a rename mode). */
  onDone?: () => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  // Escape blurs too; the blur must not rename with the abandoned draft.
  const cancelled = useRef(false);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(value);
    } else {
      const next = draft.trim();
      if (next && next !== value) onCommit(next);
      else setDraft(value);
    }
    onDone?.();
  };
  return (
    <input
      className={className}
      aria-label={label}
      autoFocus={autoFocus}
      onFocus={(event) => autoFocus && event.currentTarget.select()}
      value={draft}
      size={Math.max(3, draft.length)}
      readOnly={readOnly}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}
