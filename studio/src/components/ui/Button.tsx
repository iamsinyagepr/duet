import { Link } from '@tanstack/react-router';
import type { ButtonProps } from "../ui";

/**
 * **Charcoal fills the primary action, not the teal.** The branding notes are
 * explicit that the CTA is the dark charcoal against the white canvas for
 * maximum contrast, and that the teal is kept for the arrow and for live state
 * — a page whose every button is teal has nothing left to point with.
 */
export function Button({
  children,
  to,
  href,
  onClick,
  type = 'button',
  variant = 'primary',
  disabled,
  className = '',
}: ButtonProps) {
  // One size for every button (the store editor's tabs'); only the look varies.
  const base =
    'lift inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 ' +
    'text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ' +
    'disabled:hover:translate-y-0';

  const look = {
    primary: 'bg-ink text-on-ink hover:bg-ink-hover',
    secondary: 'border border-hairline bg-surface text-ink hover:border-steel',
    quiet: 'text-steel hover:text-ink',
    danger: 'border border-danger/40 bg-danger/10 text-danger hover:bg-danger/15',
  }[variant];

  const cls = `${base} ${look} ${className}`;

  if (to) {
    return (
      <Link to={to} className={cls}>
        {children}
      </Link>
    );
  }
  if (href) {
    return (
      <a href={href} className={cls}>
        {children}
      </a>
    );
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cls}>
      {children}
    </button>
  );
}
