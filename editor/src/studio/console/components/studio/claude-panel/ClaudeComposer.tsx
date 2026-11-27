// Synced from Upskale Studio (upskaleapp/src/console/components/studio/claude-panel/ClaudeComposer.tsx). Edit it there, then npm run sync.
import { useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { MdArrowUpward, MdStop, MdExpandMore, MdAttachFile, MdClose, MdInsertDriveFile } from "react-icons/md";
import type { ClaudeTurnOptions } from "../../../../platform/types";
import StudioContextMenu, { type MenuItem } from "../../../../components/studio/StudioContextMenu";
import { CLAUDE_MODELS, DEFAULT_MODEL, FAMILY_HINTS, modelLabel } from "../../../../lib/studio/claudeModels";

const MODES: { id: ClaudeTurnOptions["mode"]; label: string; short: string; mark: string; hint: string }[] = [
  { id: "edit", label: "Edit automatically", short: "auto", mark: "⏵⏵", hint: "Claude changes the project as it goes." },
  { id: "plan", label: "Plan mode", short: "plan", mark: "⏸", hint: "Claude proposes a plan first and changes nothing until you say go." },
];

const EFFORTS: { id: ClaudeTurnOptions["effort"]; label: string; hint: string }[] = [
  { id: "low", label: "Low", hint: "Quick answers, no extended thinking." },
  { id: "medium", label: "Medium", hint: "Some thinking first: a good default." },
  { id: "high", label: "High", hint: "Thinks longer: for bigger changes." },
  { id: "max", label: "Max", hint: "Thinks the longest: slowest, most careful." },
];

/** The effort as Claude Code draws it: bars that fill up to the level. */
function EffortBars({ level }: { level: number }) {
  return (
    <span aria-hidden="true" className="flex h-3 items-end gap-[2px]">
      {EFFORTS.map((item, index) => (
        <span
          key={item.id}
          className={`w-[3px] rounded-sm ${index <= level ? "bg-ink" : "bg-hairline"}`}
          style={{ height: `${4 + index * 2.5}px` }}
        />
      ))}
    </span>
  );
}

/** A file attached to the next message: its name, and where Claude reads it (or that it's still being kept). */
export interface Attachment {
  name: string;
  path?: string;
  error?: string;
}

/** What can be attached: a menu, a price list, pictures. */
const ATTACH_ACCEPT = "image/*,application/pdf,text/plain,text/csv,.csv,.txt,.md,.json,.xlsx,.xls,.docx";

/**
 * The message box, after Claude Code's own: the message, then the mode and
 * the effort, each a dropdown (Shift+Tab still cycles the mode, as in Claude
 * Code), and send / stop. With [onFiles], files can be attached to it too:
 * the paperclip, dropped on the box, or pasted.
 */
export function ClaudeComposer({
  text,
  onText,
  onSubmit,
  onStop,
  running,
  ready,
  options,
  onOptions,
  footer,
  attachments = [],
  onFiles,
  onRemoveAttachment,
}: {
  attachments?: Attachment[];
  /** Files chosen, dropped or pasted. Absent: nothing can be attached. */
  onFiles?: (files: File[]) => void;
  onRemoveAttachment?: (index: number) => void;
  text: string;
  onText: (text: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  running: boolean;
  ready: boolean;
  options: ClaudeTurnOptions;
  onOptions: (patch: Partial<ClaudeTurnOptions>) => void;
  /** Under the box, where Claude Code shows its own status (the plan's usage). */
  footer?: ReactNode;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const drop = onFiles
    ? {
        onDragOver: (event: DragEvent) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDropping(true);
        },
        onDragLeave: () => setDropping(false),
        onDrop: (event: DragEvent) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          setDropping(false);
          onFiles([...event.dataTransfer.files]);
        },
      }
    : {};
  const mode = MODES.find((item) => item.id === options.mode) ?? MODES[0];
  const effortIndex = Math.max(0, EFFORTS.findIndex((item) => item.id === options.effort));
  const effort = EFFORTS[effortIndex];
  const nextMode = () => onOptions({ mode: MODES[(MODES.indexOf(mode) + 1) % MODES.length].id });
  const model = modelLabel(options.model);
  const [menu, setMenu] = useState<{ kind: "mode" | "effort" | "model"; x: number; y: number }>();
  // Above the button: the composer sits at the bottom of the window.
  const openMenu = (kind: "mode" | "effort" | "model", event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const rows = kind === "mode" ? MODES.length : kind === "model" ? 1 + CLAUDE_MODELS.length : EFFORTS.length;
    // The models' list runs long: the menu keeps itself on screen.
    setMenu(menu?.kind === kind ? undefined : { kind, x: box.left, y: box.top - 6 - (rows * 34 + 34) });
  };
  const menuItems: MenuItem[] =
    menu?.kind === "mode"
      ? MODES.map((item, index) => ({
          section: index === 0 ? "Mode · Shift+Tab" : undefined,
          label: item.label,
          icon: <span className="font-mono text-[10px] tracking-tighter">{item.mark}</span>,
          hint: item.id === options.mode ? "✓" : undefined,
          title: item.hint,
          onSelect: () => onOptions({ mode: item.id }),
        }))
      : menu?.kind === "model"
        ? [
            {
              section: "Model",
              label: "Default",
              hint: options.model === DEFAULT_MODEL ? "✓" : "Your Claude Code setting",
              title: "Whichever model you've set in Claude Code.",
              onSelect: () => onOptions({ model: DEFAULT_MODEL }),
            },
            // Each family, newest version first.
            ...CLAUDE_MODELS.map((item, index) => ({
              section: CLAUDE_MODELS[index - 1]?.family === item.family ? undefined : item.family,
              label: `${item.family} ${item.version}${item.latest ? " · latest" : ""}`,
              hint: item.id === options.model ? "✓" : item.use,
              title: `${item.use}. ${FAMILY_HINTS[item.family]} (${item.id})`,
              onSelect: () => onOptions({ model: item.id }),
            })),
          ]
      : EFFORTS.map((item, index) => ({
          section: index === 0 ? "Effort" : undefined,
          label: item.label,
          icon: <EffortBars level={index} />,
          hint: item.id === options.effort ? "✓" : undefined,
          title: item.hint,
          onSelect: () => onOptions({ effort: item.id }),
        }));

  return (
    <div>
      <div
        {...drop}
        className={`rounded-[10px] border bg-surface transition-colors focus-within:border-steel ${
          dropping ? "border-dashed border-claude" : options.mode === "plan" ? "border-claude/60" : "border-hairline"
        } ${ready ? "" : "opacity-60"}`}
      >
        {attachments.length > 0 && (
          <ul aria-label="Attached" className="flex flex-wrap gap-1.5 px-2 pt-2">
            {attachments.map((file, index) => (
              <li
                key={file.name + index}
                title={file.error ?? (file.path ? `On this computer: ${file.path}` : "Keeping it…")}
                className={`flex max-w-[14rem] items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] ${
                  file.error ? "border-danger/50 text-danger" : "border-hairline text-steel"
                } ${file.path || file.error ? "" : "opacity-60"}`}
              >
                <MdInsertDriveFile aria-hidden="true" className="shrink-0" />
                <span className="truncate">{file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onRemoveAttachment?.(index)} className="shrink-0 hover:text-ink">
                  <MdClose aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={input}
          value={text}
          onChange={(event) => onText(event.target.value)}
          onPaste={(event) => {
            if (!onFiles || !event.clipboardData.files.length) return;
            event.preventDefault();
            onFiles([...event.clipboardData.files]);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSubmit();
            } else if (event.key === "Tab" && event.shiftKey) {
              event.preventDefault();
              nextMode();
            }
          }}
          rows={Math.min(8, Math.max(2, text.split("\n").length))}
          placeholder={ready ? (options.mode === "plan" ? "Describe a change to plan…" : "Ask Claude to change something…") : "Claude mode isn't set up yet"}
          disabled={!ready}
          aria-label="Message to Claude"
          className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1 font-mono text-xs leading-relaxed outline-none placeholder:text-steel disabled:cursor-not-allowed"
        />
        {/* The message above, its options below: a hairline between. */}
        <div className="mx-2 flex items-center gap-1.5 border-t border-hairline pt-1.5 pb-2">
          {onFiles && (
            <>
              <button
                type="button"
                onClick={() => picker.current?.click()}
                disabled={!ready}
                title="Attach files: a menu, a logo, pictures. They're copied to this computer for Claude to read, not uploaded."
                aria-label="Attach files"
                className="flex h-6 w-6 items-center justify-center rounded-md text-steel hover:bg-canvas hover:text-ink disabled:opacity-50"
              >
                <MdAttachFile aria-hidden="true" />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                accept={ATTACH_ACCEPT}
                hidden
                onChange={(event) => {
                  if (event.target.files?.length) onFiles([...event.target.files]);
                  event.target.value = "";
                }}
              />
            </>
          )}
          <button
            type="button"
            onClick={(event) => openMenu("mode", event)}
            disabled={!ready}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === "mode"}
            title={`${mode.hint} Shift+Tab to switch.`}
            aria-label={`Mode: ${mode.label}`}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 font-mono text-[11px] hover:bg-canvas disabled:opacity-50 ${
              options.mode === "plan" ? "text-claude" : "text-steel"
            }`}
          >
            <span aria-hidden="true" className="text-[10px] tracking-tighter">
              {mode.mark}
            </span>
            {mode.short}
            <MdExpandMore aria-hidden="true" className="-ml-0.5" />
          </button>
          <button
            type="button"
            onClick={(event) => openMenu("effort", event)}
            disabled={!ready}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === "effort"}
            title={`Effort: ${effort.label}. ${effort.hint}`}
            aria-label={`Effort: ${effort.label}`}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 font-mono text-[11px] text-steel hover:bg-canvas disabled:opacity-50"
          >
            <EffortBars level={effortIndex} />
            {effort.label.toLowerCase()}
            <MdExpandMore aria-hidden="true" className="-ml-0.5" />
          </button>
          <button
            type="button"
            onClick={(event) => openMenu("model", event)}
            disabled={!ready}
            aria-haspopup="menu"
            aria-expanded={menu?.kind === "model"}
            title={`Model: ${model}${options.model === DEFAULT_MODEL ? " (Claude Code's default)" : ` (${options.model})`}`}
            aria-label={`Model: ${model}`}
            className="flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 font-mono text-[11px] text-steel hover:bg-canvas disabled:opacity-50"
          >
            {model.toLowerCase()}
            <MdExpandMore aria-hidden="true" />
          </button>
          {menu && (
            <StudioContextMenu
              label={menu.kind === "mode" ? "Mode" : menu.kind === "model" ? "Model" : "Effort"}
              x={menu.x}
              y={menu.y}
              items={menuItems}
              onClose={() => setMenu(undefined)}
            />
          )}
          <span className="flex-1" />
          {running ? (
            <button
              type="button"
              onClick={onStop}
              title="Stop Claude"
              aria-label="Stop Claude"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-hairline text-ink hover:border-steel"
            >
              <MdStop />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubmit}
              disabled={!ready || !text.trim()}
              title="Send (Enter)"
              aria-label="Send"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-surface disabled:opacity-30"
            >
              <MdArrowUpward />
            </button>
          )}
        </div>
      </div>
      {footer && <div className="mt-2">{footer}</div>}
    </div>
  );
}
