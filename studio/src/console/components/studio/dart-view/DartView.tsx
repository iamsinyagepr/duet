import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal } from "../../../../components/ui";

/**
 * Converting a project to Dart, for good (dartMode.ts): what it means, and
 * the button. Opened from the file tree's Project group.
 */
export function DartView({
  readOnly,
  onClose,
  onConvert,
}: {
  readOnly?: boolean;
  onClose: () => void;
  /** Converts the project to Dart, for good; its Duet is kept as a revision first. */
  onConvert: () => Promise<void>;
}) {
  // Escape goes back to the editor, as Config and Docs do (a dialog open here handles its own).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <section aria-label="Convert to Dart" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-canvas text-ink">
      {readOnly ? (
        <PaneHeader title="Convert to Dart" note="Converting a project needs Studio on a wider screen." />
      ) : (
        <ConvertPane changed={false} onConvert={onConvert} />
      )}
    </section>
  );
}

function PaneHeader({ title, note, actions }: { title: ReactNode; note?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start gap-3 border-b border-hairline px-4 py-3">
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {note && <p className="mt-0.5 text-xs text-steel">{note}</p>}
      </div>
      {actions}
    </header>
  );
}

function ConvertPane({ changed, onConvert }: { changed: boolean; onConvert: () => Promise<void> }) {
  const [asking, setAsking] = useState<"ask" | "working">();
  const [error, setError] = useState("");
  return (
    <>
      <PaneHeader title="Convert to Dart" note="Make the whole project its Flutter code, to edit as Dart." />
      <div className="max-w-xl space-y-3 p-4 text-sm">
        <p>
          The project becomes the Flutter code its Duet builds to, and from then on you edit that Dart: builds and Run on device use it exactly
          as you write it. <strong>It can never be turned back into Duet.</strong>
        </p>
        <Button variant="danger" disabled={changed} onClick={() => setAsking("ask")}>
          Convert to Dart…
        </Button>
        {changed && <p className="text-xs text-steel">Apply or discard your changes here first.</p>}
      </div>
      {asking && (
        <Modal title="Convert this project to Dart?" onClose={() => asking === "ask" && setAsking(undefined)}>
          <div className="space-y-3 text-sm">
            <p>
              <strong>This can't be undone.</strong> The project becomes the Flutter code its Duet builds to, and from then on you edit that Dart:
              builds and Run on device use it exactly as you write it.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-steel">
              <li>No more visual editor, Duet or preview for this project: Run on device shows it.</li>
              <li>Studio's fixes and new features no longer reach it on their own: its Dart, Studio's runtime included, is yours.</li>
              <li>The Duet as it is now is kept as a revision, to copy from, but never to convert back.</li>
            </ul>
            {error && <p className="text-danger">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={asking === "working"} onClick={() => setAsking(undefined)}>
                Keep Duet
              </Button>
              <Button
                variant="danger"
                disabled={asking === "working"}
                onClick={() => {
                  setAsking("working");
                  setError("");
                  onConvert().catch((failure: unknown) => {
                    setError(failure instanceof Error ? failure.message : String(failure));
                    setAsking("ask");
                  });
                }}
              >
                {asking === "working" ? "Converting…" : "Convert to Dart for good"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
