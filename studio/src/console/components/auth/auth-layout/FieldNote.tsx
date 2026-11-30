import { type ReactNode } from "react";

/** Under a field: why it's invalid (the browser's words), else the quiet note. */
export function FieldNote({ id, note, error }: { id: string; note?: ReactNode; error?: string }) {
  if (!error && !note) return null;
  return (
    <p id={id} className={`mt-1 text-xs ${error ? "text-danger" : "text-steel"}`}>
      {error || note}
    </p>
  );
}
