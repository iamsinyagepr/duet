// One property of one widget, on a card beside it on the page: Studio's own
// field for it (PropertyField, as Studio's properties panel draws each one).
// Changes are made on a draft of the source, and saved together with Done;
// Cancel (or Esc) leaves the file as it was.
import { portalWindow, bothWindows, isElement } from "../host/portal";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PropertyField, fieldContextFor } from "../studio/components/studio/VisualFields";
import { parseSource, type CallExpr } from "../studio/lib/studio/parser";
import type { StudioConfig } from "../studio/lib/studio/projectConfig";
import type { ReferenceEntry } from "../studio/lib/studio/registry";
import { callLocations, definitionOf, editArguments, removeArgument, setArgument, type SourceEdit } from "../studio/lib/studio/sourceEdits";
import { propertyDefault, propertyRows } from "../studio/lib/studio/visualModel";
import type { Box } from "./marks";
import { VisualControl } from "./VisualControls";
import { MdHelpOutline } from "react-icons/md";
import { openDocs } from "../studio/lib/studio/docsMarkdown";
import { VIEWPORT_STEP_LABEL, lockEntries, stepExpr, type ViewportStep } from "../studio/lib/studio/viewportLock";

export interface PropertyCardRequest {
  documentId: string;
  /** Where the widget is written: its call's start and end. */
  from: number;
  to: number;
  name: string;
  /** Adding a property the widget doesn't have yet: it starts at its default. */
  adding: boolean;
}

const WIDTH = 340;
const ALIASES: Record<string, string> = { align: "crossAxisAlignment", justify: "mainAxisAlignment" };
const GAP = 10;
const MARGIN = 12;

/** The widget's call in a source, by where it starts (an edit inside it moves only its end). */
function callAt(source: string, from: number): { node: CallExpr; root: CallExpr } | undefined {
  try {
    const root = parseSource(source).root;
    const node = root && callLocations(root).find((location) => location.node.from === from)?.node;
    return root && node ? { node, root } : undefined;
  } catch {
    return undefined;
  }
}

export function PropertyCard({
  request,
  source,
  file,
  box,
  point,
  components,
  currentComponent,
  config,
  pagePaths,
  lock,
  onDone,
  onCancel,
}: {
  /** Edits locked to the device's size: a value set changes it there only (Responsive). */
  lock?: ViewportStep;
  request: PropertyCardRequest;
  /** The widget's source as it is on disk. */
  source: string;
  /** Its file, for the card's header. */
  file: string;
  /** The element on the page: without `point`, the card sits beside its top-right corner. */
  box: Box | undefined;
  /** Where the card was asked for (the menu's place): it opens there. */
  point?: { x: number; y: number };
  components: ReadonlyMap<string, ReferenceEntry>;
  currentComponent?: string;
  config?: StudioConfig;
  pagePaths: string[];
  onDone(edit: SourceEdit): void;
  onCancel(): void;
}) {
  const context = { components, currentComponent };
  // The draft: the source with the card's changes, saved by Done.
  const [draft, setDraft] = useState(() => {
    const at = callAt(source, request.from);
    if (!request.adding || !at || Object.hasOwn(at.node.args, request.name)) return source;
    const available = propertyRows(source, at.node, definitionOf(at.node, context)).available.find((item) => item.name === request.name);
    if (!available) return source;
    try {
      return setArgument(source, { from: at.node.from, to: at.node.to }, request.name, propertyDefault(available.name, available.type, config)).source;
    } catch {
      return source;
    }
  });
  const [problem, setProblem] = useState("");
  const at = useMemo(() => callAt(draft, request.from), [draft, request.from]);
  // Locked to a size, the card shows (and edits) what that size shows: a
  // Responsive's value at the step, as if it were the only one.
  const view = useMemo(() => {
    if (!at || !lock) return at && { source: draft, ...at };
    let shown = draft;
    const args = Object.values(at.node.args)
      .filter((arg) => arg.type === "call" && arg.name === "Responsive")
      .sort((a, b) => b.from - a.from);
    for (const arg of args) {
      const value = stepExpr(arg, lock);
      shown = shown.slice(0, arg.from) + (value ? draft.slice(value.from, value.to) : "null") + shown.slice(arg.to);
    }
    const found = callAt(shown, request.from);
    return found ? { source: shown, ...found } : { source: draft, ...at };
  }, [draft, at, lock, request.from]);
  const row = useMemo(() => {
    if (!view) return undefined;
    const rows = propertyRows(view.source, view.node, definitionOf(view.node, context)).rows;
    // align and justify, written as crossAxisAlignment and mainAxisAlignment by the
    // alignment grid: the card goes on with the property that says it now.
    const written = ALIASES[request.name];
    return rows.find((item) => item.name === request.name) ?? (written ? rows.find((item) => item.name === written) : undefined);
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, request.name, components, currentComponent],
  );
  const fieldContext = useMemo(
    () => view && fieldContextFor({ source: view.source, root: view.root, at: view.node.from, config, pagePaths, readOnly: false }),
    [view, config, pagePaths],
  );
  /** Values set on the widget: locked to the size, each its Responsive. */
  const setMany = (entries: [string, string | null][]) =>
    edit((text0, range) => {
      if (!lock || !at) return editArguments(text0, range, entries);
      const fallback = (name: string) => {
        const found = propertyRows(text0, at.node, definitionOf(at.node, context)).available.find((item) => item.name === name);
        return found ? propertyDefault(found.name, found.type, config) : "null";
      };
      const locked = lockEntries(text0, at.node.args, entries, lock, fallback);
      if (locked.unlocked.length)
        setTimeout(() => setProblem(`Set on every size: ${locked.unlocked.join(", ")} is worked out from data, so it can't change on ${VIEWPORT_STEP_LABEL[lock]} alone.`));
      return editArguments(text0, range, locked.entries);
    });
  const changed = draft !== source;
  const edit = (make: (text: string, range: { from: number; to: number }) => SourceEdit) => {
    if (!at) return;
    try {
      setDraft(make(draft, { from: at.node.from, to: at.node.to }).source);
      setProblem("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That value couldn't be set.");
    }
  };
  const done = () => {
    if (!at) return onCancel();
    if (!changed) return onCancel();
    onDone({ source: draft, selection: { from: at.node.from, to: at.node.to } });
  };

  /**
   * Done, once the field being typed in has had its say: leaving it commits
   * what's typed (a code field saves on blur), so it's left first and Done
   * runs a moment later, on the draft that includes it. A value that isn't
   * Duet stays in its field with what's wrong, and the card stays open.
   */
  const finish = () => {
    const root = card.current?.getRootNode() as Document | ShadowRoot | undefined;
    const active = root?.activeElement;
    if (isElement(active) && card.current?.contains(active)) active.blur();
    setTimeout(() => {
      if (card.current?.querySelector(".studio-visual-error, .is-invalid")) return;
      latest.current.done();
    });
  };

  // Esc cancels, Ctrl+Enter is Done.
  const latest = useRef({ done, onCancel });
  latest.current = { done, onCancel };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // In a code field, Esc is the field's: it closes the suggestions,
        // then puts the field back. Out of one, it cancels the card.
        if (event.composedPath().some((node) => isElement(node) && node.classList.contains("cm-editor"))) return;
        // A card opened from this one (the icon picker) closes on its own Esc; this one stays.
        if (event.composedPath().some((node) => isElement(node) && node.classList.contains("studio-value-card"))) return;
        event.stopPropagation();
        latest.current.onCancel();
      } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        finish();
      }
    };
    bothWindows.addEventListener("keydown", onKey, true);
    return () => bothWindows.removeEventListener("keydown", onKey, true);
  }, []);

  // Next to the element, never over it: beside its top-right corner; else
  // beside its top-left; else under it, or over it, lined up with its right
  // edge (an element as wide as the page). Always on screen.
  const card = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (card.current) setHeight(card.current.offsetHeight);
  });
  const width = Math.min(WIDTH, portalWindow().innerWidth - 2 * MARGIN);
  const tall = Math.max(height, 120);
  const fitsX = (x: number) => x >= MARGIN && x + width <= portalWindow().innerWidth - MARGIN;
  const fitsY = (y: number) => y >= MARGIN && y + tall <= portalWindow().innerHeight - MARGIN;
  let left = portalWindow().innerWidth - width - MARGIN;
  let top = MARGIN;
  if (point) {
    // Where it was asked for: its corner at the pointer, turned to the
    // left or upward where the window runs out.
    left = fitsX(point.x + 4) ? point.x + 4 : point.x - width - 4;
    top = fitsY(point.y) ? point.y : point.y - tall;
  } else if (box) {
    const right = box.left + box.width;
    const bottom = box.top + box.height;
    const alignedRight = Math.min(Math.max(right - width, MARGIN), portalWindow().innerWidth - width - MARGIN);
    if (fitsX(right + GAP)) [left, top] = [right + GAP, box.top];
    else if (fitsX(box.left - width - GAP)) [left, top] = [box.left - width - GAP, box.top];
    else if (fitsY(bottom + GAP)) [left, top] = [alignedRight, bottom + GAP];
    else if (fitsY(box.top - tall - GAP)) [left, top] = [alignedRight, box.top - tall - GAP];
    else [left, top] = [alignedRight, bottom + GAP];
  }
  left = Math.max(MARGIN, Math.min(left, portalWindow().innerWidth - width - MARGIN));
  top = Math.max(MARGIN, Math.min(top, portalWindow().innerHeight - tall - MARGIN));

  return (
    <div
      ref={card}
      className="duet-card"
      role="dialog"
      aria-label={`${request.adding ? "Add" : "Edit"} ${request.name}${at ? " on " + at.node.name : ""}`}
      style={{ left, top, width }}
    >
      <header className="duet-card-head">
        <div>
          <strong>
            {request.adding ? "Add " : ""}
            {request.name}
          </strong>
          <small>
            {at?.node.name ?? "Widget"} · {file}
          </small>
        </div>
        {at && !components.get(at.node.name)?.variants && (
          <button
            type="button"
            className="duet-card-docs"
            aria-label={`${at.node.name} in Docs`}
            title={`${at.node.name} in Docs: its ${request.name} and every other property`}
            onClick={() => openDocs({ search: at.node.name })}
          >
            <MdHelpOutline aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="duet-card-body">
        {!at && <p className="duet-card-note">This widget isn't in its file any more: it was changed elsewhere.</p>}
        {at && !row && <p className="duet-card-note">{at.node.name} has no {request.name} now.</p>}
        {lock && at && row && (
          <p className="duet-card-lock">
            Locked to {VIEWPORT_STEP_LABEL[lock]}: changes here apply on {VIEWPORT_STEP_LABEL[lock].toLowerCase()} screens only.
          </p>
        )}
        {at && view && row && fieldContext && (
          <PropertyField
            key={row.name + ":" + at.node.from}
            layout={(row.spec.kind === "color" || row.spec.kind === "token") && row.value.mode !== "expression" ? "card" : "form"}
            row={row}
            expr={view.node.args[row.name]}
            context={fieldContext}
            error={problem || undefined}
            onSet={(text) => setMany([[row.name, text]])}
            onRemove={() => edit((text0, range) => removeArgument(text0, range, row.name))}
            // The drawn control (the padding box, the alignment grid…) in
            // place of the plain field: one editor for the value, not two.
            visual={VisualControl({
              node: view.node,
              row,
              context: fieldContext,
              onSet: (text) => setMany([[row.name, text]]),
              onSetMany: setMany,
            })}
          />
        )}
      </div>
      <footer className="duet-card-foot">
        <span className="duet-card-state">{changed ? "Not saved yet" : request.adding ? "" : "No changes"}</span>
        <button type="button" className="duet-card-button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="duet-card-button is-primary" onClick={() => finish()} disabled={!at}>
          Done
        </button>
      </footer>
    </div>
  );
}
