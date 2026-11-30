import { LogoMark } from "./LogoMark";

/** `full`: the name at every width (by default a phone gets the mark alone). */
export function Wordmark({ className = '', full = false }: { className?: string; full?: boolean }) {
  const name = full ? '' : 'max-md:hidden';
  return (
    <span className={`wordmark inline-flex items-center gap-1.5 text-[1.05rem] normal-case ${className}`}>
      <LogoMark className="h-[1.45em] w-[1.45em]" />
      <span className={name}>
        <span className="font-bold">Upskale</span> <span className="font-medium text-accent">Labs</span>
      </span>
    </span>
  );
}
