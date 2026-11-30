import { Loader } from "../../skeleton/Loader";

/** While a preview waits for its turn: the loading animation, small. */
export function PreviewPlaceholder() {
  return (
    <div className="absolute inset-4 flex items-center justify-center rounded-lg bg-surface/60">
      <Loader small />
    </div>
  );
}
