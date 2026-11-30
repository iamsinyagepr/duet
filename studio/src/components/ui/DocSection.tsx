import type { ReactNode } from 'react';

/** One titled block of a hand-written guide — the docs pages' own prose
 *  rhythm, shared so a second guide (the SDK, say) reads like the same
 *  document as the first rather than inventing its own spacing. */
export function DocSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mb-14">
      <h2 className="mb-4 text-2xl font-semibold">{title}</h2>
      <div className="space-y-4 leading-relaxed text-steel [&_code]:rounded [&_code]:bg-surface [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_code]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-inherit [&_strong]:text-ink [&_ul]:space-y-2">
        {children}
      </div>
    </section>
  );
}
