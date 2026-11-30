// Synced from Upskale Studio (upskaleapp/src/console/components/studio/prompt-at-card/PromptAtCard.tsx). Edit it there, then npm run sync.
import { portalRoot, portalWindow, bothWindows, insideOf } from "../../../../../host/portal";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MdClose, MdSend } from "react-icons/md";

/**
 * "Prompt at…": a small box where the menu was, for a request about the
 * widget that was right-clicked. Enter sends (Shift+Enter is a new line),
 * Escape, ✕ or a click elsewhere closes it. What it's about (the file, line
 * and widget) goes with the request: the person only says what they want.
 */
export function PromptAtCard({
  x,
  y,
  target,
  onSend,
  onClose,
}: {
  x: number;
  y: number;
  /** "pages/menu.duet:24 · Text". */
  target: string;
  /** Sends it; answers who has it ("foreman" or "claude"). */
  onSend(text: string): Promise<"foreman" | "claude">;
  onClose(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  // Kept on screen, like the menu it replaces.
  useLayoutEffect(() => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      left: Math.max(8, Math.min(x, portalWindow().innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(y, portalWindow().innerHeight - rect.height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const outside = (event: PointerEvent) => {
      if (!insideOf(box.current, event)) setTimeout(onClose);
    };
    bothWindows.addEventListener("keydown", key);
    bothWindows.addEventListener("pointerdown", outside, true);
    return () => {
      bothWindows.removeEventListener("keydown", key);
      bothWindows.removeEventListener("pointerdown", outside, true);
    };
  }, [onClose]);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    setProblem(undefined);
    try {
      await onSend(text);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setSending(false);
    }
  };

  return createPortal(
    <div ref={box} role="dialog" aria-label="Prompt at" className="studio-add-property-card studio-prompt-at" style={position}>
      <div className="studio-add-property-head">
        <strong title={target}>Prompt at {target}</strong>
        <button type="button" className="studio-icon-button" aria-label="Cancel" title="Cancel" onClick={onClose}>
          <MdClose />
        </button>
      </div>
      <textarea
        autoFocus
        rows={3}
        value={text}
        disabled={sending}
        placeholder="What should change here?"
        aria-label="What should change here?"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void send();
          }
        }}
      />
      {problem && (
        <p className="studio-error" role="alert">
          {problem}
        </p>
      )}
      <div className="studio-prompt-at-actions">
        <span>Goes to foreman if it's installed, else Claude here.</span>
        <button type="button" className="studio-icon-button" aria-label="Send" title="Send (Enter)" disabled={!text.trim() || sending} onClick={() => void send()}>
          <MdSend />
        </button>
      </div>
    </div>,
    portalRoot(),
  );
}

export default PromptAtCard;
