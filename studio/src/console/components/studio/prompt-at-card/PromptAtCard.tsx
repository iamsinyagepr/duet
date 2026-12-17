import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MdOpenInFull, MdSend } from "react-icons/md";

/**
 * "Prompt at…": a box to type in where the menu was, for a request about
 * the widget that was right-clicked: only the box (Claude's colour around
 * it), its placeholder naming the widget, and Send inside it. Enter sends
 * (Shift+Enter is a new line), Escape or a click elsewhere closes it. What
 * it's about (the file, line and widget) goes with the request: the person
 * only says what they want. The same box asks Claude from the editor's bar
 * (above its button, \`above\`), with a button to the whole conversation.
 */
export function PromptAtCard({
  x,
  y,
  target,
  onSend,
  onClose,
  placeholder,
  above = false,
  onExpand,
}: {
  x: number;
  y: number;
  /** "pages/menu.duet:24 · Text". */
  target: string;
  /** What it says while empty, in place of one naming the widget. */
  placeholder?: string;
  /** Above (x, y), centred on x: over the button that opened it. */
  above?: boolean;
  /** The whole conversation instead (an expand button in its corner). */
  onExpand?(): void;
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
    const left = above ? x - rect.width / 2 : x;
    const top = above ? y - rect.height - 10 : y;
    setPosition({
      left: Math.max(8, Math.min(left, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(top, window.innerHeight - rect.height - 8)),
    });
  }, [x, y, above]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setTimeout(onClose);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", outside, true);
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

  // "pages/menu.duet:24 · Text" → "Text": what the placeholder names.
  const widget = target.includes(" · ") ? target.slice(target.lastIndexOf(" · ") + 3) : "";
  const prompt = placeholder ?? (widget ? `Ask Claude to change ${widget}…` : "What should change here?");
  return createPortal(
    <div ref={box} role="dialog" aria-label={`Prompt at ${target}`} title={target} className="studio-prompt-at" style={position}>
      <textarea
        autoFocus
        rows={3}
        value={text}
        disabled={sending}
        placeholder={prompt}
        aria-label={prompt}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void send();
          }
        }}
      />
      {onExpand && (
        <button type="button" className="studio-prompt-at-expand" aria-label="Show the conversation" title="Show the conversation" onClick={onExpand}>
          <MdOpenInFull aria-hidden="true" />
        </button>
      )}
      <button type="button" className="studio-prompt-at-send" aria-label="Send" title="Send (Enter)" disabled={!text.trim() || sending} onClick={() => void send()}>
        <MdSend aria-hidden="true" />
      </button>
      {problem && (
        <p className="studio-error" role="alert">
          {problem}
        </p>
      )}
    </div>,
    document.body,
  );
}

export default PromptAtCard;
