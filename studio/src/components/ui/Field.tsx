import type { ReactNode } from 'react';
import { fieldLabelClass, fieldInputClass, fieldErrorClass, fieldOkClass } from "../ui";

/**
 * One text input's worth of chrome, in one place.
 *
 * Here rather than beside the first form that needed it: sign-up, sign-in and
 * the dashboard all take typed input, and three copies of the same border and
 * padding is three chances for one screen's fields to end up a pixel off the
 * next one's.
 */
export function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  hint,
  note,
  autoFocus,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  /** The server's complaint about this field. Turns the border red. */
  hint?: string;
  /** A quiet aside under the input — not an error. */
  note?: ReactNode;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className={fieldLabelClass}>{label}</span>
      <input
        type={type}
        value={value}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`${fieldInputClass} ${hint ? fieldErrorClass : fieldOkClass}`}
      />
      {hint && <span className="mt-1 block text-xs text-danger">{hint}</span>}
      {!hint && note && (
        <span className="mt-1 block text-xs text-steel">{note}</span>
      )}
    </label>
  );
}
