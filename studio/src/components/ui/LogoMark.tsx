import { LOGO_VIEWBOX, LOGO_BODY, LOGO_FOLD, LOGO_BACK, LOGO_HEAD } from "../ui";

/** The U-and-arrow mark alone, flat in the accent. Sized by its font: 1em tall unless told otherwise. */
export function LogoMark({ className = 'h-[1em] w-[1em]' }: { className?: string }) {
  return (
    <svg viewBox={LOGO_VIEWBOX} aria-hidden="true" className={`inline-block shrink-0 ${className}`}>
      <path d={LOGO_BODY} fill="var(--color-accent)" />
      <path d={LOGO_FOLD} fill="black" opacity="0.22" />
      <path d={LOGO_BACK} fill="black" opacity="0.12" />
      <path d={LOGO_HEAD} fill="var(--color-accent)" />
    </svg>
  );
}
