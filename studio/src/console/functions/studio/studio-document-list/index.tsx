import { type ReactNode } from "react";

/** `text` with what matches `term` marked. */
export function marked(text: string, term: string): ReactNode {
  const at = term ? text.toLowerCase().indexOf(term) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + term.length)}</mark>
      {text.slice(at + term.length)}
    </>
  );
}
