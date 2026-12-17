// What a widget in the preview can be done to with the pointer while
// Inspect is on, as duet code's editor does on the page itself:
//
//   Ctrl (Cmd) + drag    moves the selected widget before, after or inside
//                        the one under the pointer (moveSourceBlock)
//   its handles          the selected widget's right edge, bottom edge and
//                        corner resize it: its width and height, else the
//                        SizedBox or Positioned around it, else a new SizedBox
//   drag a Positioned    one placed in a Stack follows the pointer; its left
//                        and top (or right and bottom) are written on release
//   drop an image        an image's address dragged from a web page, onto an
//                        Image, becomes its src
//
// Each draws as it goes (the element itself, restyled for the gesture) and
// writes one edit when it's let go; Esc puts it back. The preview is scaled
// to fit: distances on screen are divided by its scale.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { ReferenceEntry } from "../../../../lib/studio/registry";
import type { SourceSelection } from "../../../../lib/studio/sourceTree";
import { moveSourceBlock, type DropPlacement } from "../../../../lib/studio/sourceMoves";
import { callLocations, definitionOf, locateCall, setArguments, widgetSlots, wrapNode, type SourceEdit } from "../../../../lib/studio/sourceEdits";
import { parseSource } from "../../../../lib/studio/parser";
import { propertyRows } from "../../../../lib/studio/visualModel";
import { RESIZE_UNIT_LABEL, isScreenSize, sizeLabel, sizeText, useResizeUnit, type ResizeUnit } from "../../../../lib/studio/resizeUnit";

const MARK = "[data-studio-source]";

interface Mark {
  documentId: string;
  from: number;
  to: number;
}

function markOf(element: Element | null): Mark | undefined {
  const target = element?.closest<HTMLElement>(MARK);
  if (!target) return undefined;
  return { documentId: target.dataset.studioSource ?? "", from: Number(target.dataset.studioFrom), to: Number(target.dataset.studioTo) };
}

/** A number as written (12, or -12), null when it isn't written, undefined when it's worked out. */
function writtenNumber(arg: { type: string; value?: unknown; op?: string; child?: { type: string; value?: unknown } } | undefined): number | null | undefined {
  if (!arg) return null;
  if (arg.type === "literal" && typeof arg.value === "number") return arg.value;
  if (arg.type === "unary" && arg.op === "-" && arg.child?.type === "literal" && typeof arg.child.value === "number") return -arg.child.value;
  return undefined;
}

/** How much the preview is scaled: a CSS pixel of the page is this many on screen. */
const scaleOf = (element: HTMLElement) => (element.offsetWidth ? element.getBoundingClientRect().width / element.offsetWidth : 1);

/** Where a widget's size is written: its own width and height, the SizedBox or Positioned around it, or a new SizedBox. */
type Sizer = { kind: "self" | "parent" | "wrap"; mark: Mark; width: boolean; height: boolean };

type Drop = { mark: Mark; placement: DropPlacement; box: DOMRect; horizontal: boolean };

export function PreviewGestures({
  viewport,
  enabled,
  selected,
  sourceOf,
  components,
  currentComponent,
  onEdit,
  onSelect,
  onNotice,
}: {
  /** The preview's scrolling region: what's marked in it is what's moved. */
  viewport: RefObject<HTMLElement>;
  /** Inspect is on, and the project can be edited. */
  enabled: boolean;
  selected?: SourceSelection;
  /** A document's source as it is now. */
  sourceOf: (documentId: string) => string | undefined;
  components?: ReadonlyMap<string, ReferenceEntry>;
  /** The component a document is, when it's one. */
  currentComponent: (documentId: string) => string | undefined;
  onEdit: (documentId: string, edit: SourceEdit) => void;
  onSelect: (selection: SourceSelection) => void;
  /** Why something couldn't be done, or what was done instead. */
  onNotice: (message: string) => void;
}) {
  // Redrawn as the preview scrolls or changes: the handles follow the widget.
  const [, setTick] = useState(0);
  const [drop, setDrop] = useState<Drop>();
  const [imageTarget, setImageTarget] = useState<DOMRect>();
  const [label, setLabel] = useState<{ x: number; y: number; text: string }>();
  const [busy, setBusy] = useState(false);
  // What a resize writes: pixels, or the screen's share (viewport.width * 0.6).
  const [unit, setUnit] = useResizeUnit();
  const latest = useRef({ selected, sourceOf, components, currentComponent, onEdit, onSelect, onNotice, unit });
  latest.current = { selected, sourceOf, components, currentComponent, onEdit, onSelect, onNotice, unit };
  /** The device's screen, as viewport.width and viewport.height read it. */
  const screen = () => ({ width: viewport.current?.clientWidth || 1, height: viewport.current?.clientHeight || 1 });

  const contextFor = (documentId: string) => ({ components: latest.current.components, currentComponent: latest.current.currentComponent(documentId) });
  const elementFor = (mark: Mark | undefined) =>
    mark
      ? (viewport.current?.querySelector<HTMLElement>(
          `[data-studio-source="${CSS.escape(mark.documentId)}"][data-studio-from="${mark.from}"][data-studio-to="${mark.to}"]`,
        ) ?? undefined)
      : undefined;

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !enabled) return;
    const redraw = () => setTick((n) => n + 1);
    const observer = new ResizeObserver(redraw);
    observer.observe(element);
    element.addEventListener("scroll", redraw, true);
    window.addEventListener("resize", redraw);
    // The preview re-renders as sources change: a light watch keeps the handles on it.
    const timer = window.setInterval(redraw, 400);
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", redraw, true);
      window.removeEventListener("resize", redraw);
      window.clearInterval(timer);
    };
  }, [viewport, enabled]);

  /** Where a widget's size is written, or undefined when it can't be. */
  function sizerFor(mark: Mark): Sizer | undefined {
    const source = latest.current.sourceOf(mark.documentId);
    const root = source !== undefined ? parseSource(source).root : undefined;
    const node = source !== undefined ? locateCall(source, mark)?.node : undefined;
    if (!root || !node || source === undefined) return undefined;
    const { rows, available } = propertyRows(source, node, definitionOf(node, contextFor(mark.documentId)));
    const names = new Set([...rows, ...available].map((row) => row.name));
    if (names.has("width") || names.has("height")) return { kind: "self", mark, width: names.has("width"), height: names.has("height") };
    const holder = callLocations(root)
      .map(({ node: call }) => call)
      .find((call) => (call.name === "SizedBox" || call.name === "Positioned") && call.args.child?.from === mark.from && call.args.child?.to === mark.to);
    if (holder) return { kind: "parent", mark: { documentId: mark.documentId, from: holder.from, to: holder.to }, width: true, height: true };
    const wrappable = callLocations(root).some(({ node: call }) => call !== node && call.from <= mark.from && mark.to <= call.to);
    return wrappable ? { kind: "wrap", mark, width: true, height: true } : undefined;
  }

  /** A size, written where the sizer says, as one edit. */
  function writeSizes(mark: Mark, sizer: Sizer, sized: [string, number][]) {
    const source = latest.current.sourceOf(mark.documentId);
    if (source === undefined || !sized.length) return;
    const wanted = sized.map(([key, px]): [string, string] => [key, sizeText(key as "width" | "height", px, latest.current.unit, screen())]);
    try {
      if (sizer.kind === "wrap") {
        const wrapped = wrapNode(source, mark, "SizedBox");
        const root = parseSource(wrapped.source).root;
        const box = root && callLocations(root).find(({ node }) => node.name === "SizedBox" && node.from === mark.from)?.node;
        if (!box) throw new Error("The SizedBox around it couldn't be found: try again.");
        latest.current.onEdit(mark.documentId, setArguments(wrapped.source, box, wanted.map(([key, value]) => [key, String(value)])));
        latest.current.onNotice(`Sized in a new SizedBox (${wanted.map(([key, value]) => `${key} ${value}`).join(", ")}): it takes no width or height of its own.`);
        return;
      }
      const node = locateCall(source, sizer.mark)?.node;
      if (!node) throw new Error("Select it again and retry.");
      const entries: [string, string][] = [];
      const skipped: string[] = [];
      for (const [key, value] of wanted) {
        // A number, or a share of the screen a resize wrote, is written over; anything else is worked out.
        if (writtenNumber(node.args[key] as Parameters<typeof writtenNumber>[0]) === undefined && !isScreenSize(node.args[key]))
          skipped.push(`its ${key} is ${source.slice(node.args[key].from, node.args[key].to)}, worked out`);
        else entries.push([key, value]);
      }
      if (skipped.length) latest.current.onNotice(`Not resized all the way: ${skipped.join("; ")}. Change that in its properties.`);
      if (entries.length) latest.current.onEdit(mark.documentId, setArguments(source, sizer.mark, entries));
    } catch (problem) {
      latest.current.onNotice(problem instanceof Error ? problem.message : "It couldn't be resized.");
    }
  }

  /** Dragging a handle: the widget drawn at its new size as it goes, written on release. */
  function startResize(event: React.PointerEvent, edges: { x: boolean; y: boolean }) {
    const mark = latest.current.selected;
    const element = elementFor(mark);
    const sizer = mark && sizerFor(mark);
    if (event.button !== 0 || !mark || !element || !sizer) {
      if (mark && element && !sizer) latest.current.onNotice("This widget's size can't be set here: it's the outermost one, or in another file (open that file to size it).");
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const scale = scaleOf(element);
    const start = { x: event.clientX, y: event.clientY, width: element.offsetWidth, height: element.offsetHeight };
    const was = element.getAttribute("style");
    let width = start.width;
    let height = start.height;
    setBusy(true);
    const move = (moved: PointerEvent) => {
      moved.preventDefault();
      if (edges.x) {
        width = Math.max(4, start.width + (moved.clientX - start.x) / scale);
        element.style.setProperty("width", width + "px", "important");
        element.style.setProperty("max-width", "none", "important");
        element.style.setProperty("flex", "none", "important");
      }
      if (edges.y) {
        height = Math.max(4, start.height + (moved.clientY - start.y) / scale);
        element.style.setProperty("height", height + "px", "important");
        element.style.setProperty("max-height", "none", "important");
      }
      const unitNow = latest.current.unit;
      const shown = [edges.x ? sizeLabel("width", width, unitNow, screen()) : "auto", edges.y ? sizeLabel("height", height, unitNow, screen()) : "auto"].join(" × ");
      setLabel({ x: moved.clientX, y: moved.clientY, text: shown + (unitNow === "screen" ? " of the screen" : "") + (sizer.kind === "wrap" ? " · in a SizedBox" : "") });
      setTick((n) => n + 1);
    };
    const finish = (save: boolean) => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("keydown", key, true);
      if (was === null) element.removeAttribute("style");
      else element.setAttribute("style", was);
      setLabel(undefined);
      setBusy(false);
      if (!save) return;
      const wanted: [string, number][] = [];
      if (edges.x && sizer.width && Math.round(width) !== Math.round(start.width)) wanted.push(["width", Math.round(width)]);
      if (edges.y && sizer.height && Math.round(height) !== Math.round(start.height)) wanted.push(["height", Math.round(height)]);
      writeSizes(mark, sizer, wanted);
    };
    const up = () => finish(true);
    const key = (pressed: KeyboardEvent) => {
      if (pressed.key !== "Escape") return;
      pressed.preventDefault();
      pressed.stopPropagation();
      finish(false);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("keydown", key, true);
  }

  /** Where a widget dragged over an element would go: before, after or inside it. */
  function dropAt(element: Element | null, x: number, y: number, dragged: Mark): Drop | undefined {
    const target = element?.closest<HTMLElement>(MARK);
    const mark = markOf(target ?? null);
    if (!target || !mark || mark.documentId !== dragged.documentId || !viewport.current?.contains(target)) return undefined;
    if (mark.from >= dragged.from && mark.to <= dragged.to) return undefined;
    const source = latest.current.sourceOf(mark.documentId);
    const root = source !== undefined ? parseSource(source).root : undefined;
    const location = root && callLocations(root).find(({ node }) => node.from === mark.from && node.to === mark.to);
    if (!location) return undefined;
    const box = target.getBoundingClientRect();
    const horizontal = !!location.parent && ["Row", "Wrap"].includes(location.parent.name);
    const takesChildren = widgetSlots(location.node, contextFor(mark.documentId)).some((slot) => slot.list);
    const inMiddle = x > box.left + box.width * 0.25 && x < box.right - box.width * 0.25 && y > box.top + box.height * 0.25 && y < box.bottom - box.height * 0.25;
    let placement: DropPlacement;
    if (takesChildren && (inMiddle || !location.list)) placement = "inside";
    else if (!location.list) return undefined;
    else if (horizontal) placement = x < box.left + box.width / 2 ? "before" : "after";
    else placement = y < box.top + box.height / 2 ? "before" : "after";
    return { mark, placement, box, horizontal };
  }

  /** The Positioned a widget is placed by, and the box it's drawn in. */
  function positionedFor(mark: Mark): { mark: Mark; element: HTMLElement } | undefined {
    const source = latest.current.sourceOf(mark.documentId);
    const root = source !== undefined ? parseSource(source).root : undefined;
    const positioned =
      root &&
      callLocations(root)
        .map(({ node }) => node)
        .find((node) => node.name === "Positioned" && node.args.child?.from === mark.from && node.args.child?.to === mark.to);
    const element = positioned ? elementFor(mark)?.closest<HTMLElement>(".source-positioned") : undefined;
    return positioned && element?.offsetParent ? { mark: { documentId: mark.documentId, from: positioned.from, to: positioned.to }, element } : undefined;
  }

  /** A Positioned moved by (dx, dy) CSS pixels: each side it's written with moved by as much, else a left and a top where it was put. */
  function placementOf(mark: Mark, element: HTMLElement, dx: number, dy: number): { entries: [string, string][]; problems: string[] } {
    const source = latest.current.sourceOf(mark.documentId);
    const node = source !== undefined ? locateCall(source, mark)?.node : undefined;
    if (!node || source === undefined) return { entries: [], problems: ["It isn't in its file any more: select it again."] };
    const frame = element.offsetParent as HTMLElement;
    const from = { left: element.offsetLeft, top: element.offsetTop, right: frame.clientWidth - element.offsetLeft - element.offsetWidth, bottom: frame.clientHeight - element.offsetTop - element.offsetHeight };
    const entries: [string, string][] = [];
    const problems: string[] = [];
    const whole = (value: number) => String(Math.round(value));
    const axis = (start: "left" | "top", end: "right" | "bottom", by: number) => {
      if (Math.round(by) === 0) return;
      const [a, b] = [start, end].map((key) => writtenNumber(node.args[key] as Parameters<typeof writtenNumber>[0]));
      if (a === undefined || b === undefined) {
        const key = a === undefined ? start : end;
        problems.push(`its ${key} is ${source.slice(node.args[key].from, node.args[key].to)}, worked out: change that in its properties`);
        return;
      }
      if (a !== null) entries.push([start, whole(a + by)]);
      if (b !== null) entries.push([end, whole(b - by)]);
      if (a === null && b === null) entries.push([start, whole(from[start] + by)]);
    };
    axis("left", "right", dx);
    axis("top", "bottom", dy);
    return { entries, problems };
  }

  // Ctrl+drag (move) and a Positioned's drag, from a press on the preview.
  useEffect(() => {
    const element = viewport.current;
    if (!element || !enabled) return;
    let swallowClick = false;
    const down = (event: PointerEvent) => {
      const { selected: mark } = latest.current;
      if (event.button !== 0 || !mark) return;
      const ctrl = event.ctrlKey || event.metaKey;
      const pressed = markOf(event.target as Element);
      const positioned = !ctrl && pressed && pressed.documentId === mark.documentId && pressed.from === mark.from && pressed.to === mark.to ? positionedFor(mark) : undefined;
      if (!ctrl && !positioned) return;
      event.preventDefault();
      event.stopPropagation();
      const start = { x: event.clientX, y: event.clientY };
      let moved = false;
      setBusy(true);
      if (positioned) {
        // The Positioned follows the pointer.
        const box = positioned.element;
        const scale = scaleOf(box);
        const was = box.style.translate;
        let dx = 0;
        let dy = 0;
        const move = (at: PointerEvent) => {
          dx = (at.clientX - start.x) / scale;
          dy = (at.clientY - start.y) / scale;
          moved = moved || Math.abs(at.clientX - start.x) + Math.abs(at.clientY - start.y) > 3;
          box.style.translate = `${dx}px ${dy}px`;
          setLabel({ x: at.clientX, y: at.clientY, text: `${Math.round(dx) >= 0 ? "+" : ""}${Math.round(dx)}, ${Math.round(dy) >= 0 ? "+" : ""}${Math.round(dy)}` });
          setTick((n) => n + 1);
        };
        const finish = (save: boolean) => {
          window.removeEventListener("pointermove", move, true);
          window.removeEventListener("pointerup", up, true);
          window.removeEventListener("keydown", key, true);
          box.style.translate = was;
          setLabel(undefined);
          setBusy(false);
          if (!save || !moved) return;
          swallowClick = true;
          const source = latest.current.sourceOf(positioned.mark.documentId);
          const { entries, problems } = placementOf(positioned.mark, box, dx, dy);
          if (problems.length) latest.current.onNotice(`Not moved all the way: ${problems.join("; ")}.`);
          if (!entries.length || source === undefined) return;
          try {
            latest.current.onEdit(positioned.mark.documentId, setArguments(source, positioned.mark, entries));
          } catch (problem) {
            latest.current.onNotice(problem instanceof Error ? problem.message : "It couldn't be moved.");
          }
        };
        const up = () => finish(true);
        const key = (pressed: KeyboardEvent) => {
          if (pressed.key !== "Escape") return;
          pressed.preventDefault();
          pressed.stopPropagation();
          finish(false);
        };
        window.addEventListener("pointermove", move, true);
        window.addEventListener("pointerup", up, true);
        window.addEventListener("keydown", key, true);
        return;
      }
      // Ctrl+drag: the selected widget goes before, after or inside another.
      const dragged = elementFor(mark);
      let target: Drop | undefined;
      const move = (at: PointerEvent) => {
        moved = moved || Math.abs(at.clientX - start.x) + Math.abs(at.clientY - start.y) > 3;
        if (!moved) return;
        if (dragged) dragged.style.opacity = "0.45";
        target = dropAt(document.elementFromPoint(at.clientX, at.clientY), at.clientX, at.clientY, mark);
        setDrop(target);
        setLabel({ x: at.clientX, y: at.clientY, text: target ? (target.placement === "inside" ? "Into it" : target.placement === "before" ? "Before it" : "After it") : "Not here" });
      };
      const finish = (save: boolean) => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("keydown", key, true);
        if (dragged) dragged.style.opacity = "";
        setDrop(undefined);
        setLabel(undefined);
        setBusy(false);
        if (!moved) return;
        swallowClick = true;
        if (!save || !target) return;
        const source = latest.current.sourceOf(mark.documentId);
        if (source === undefined) return;
        try {
          const context = contextFor(mark.documentId);
          const next = moveSourceBlock(source, mark, target.mark, target.placement, context.components, context.currentComponent);
          latest.current.onEdit(mark.documentId, next);
          latest.current.onSelect({ documentId: mark.documentId, ...next.selection });
        } catch (problem) {
          latest.current.onNotice(problem instanceof Error ? problem.message : "It can't go there.");
        }
      };
      const up = () => finish(true);
      const key = (pressed: KeyboardEvent) => {
        if (pressed.key !== "Escape") return;
        pressed.preventDefault();
        pressed.stopPropagation();
        finish(false);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("keydown", key, true);
    };
    // The click a drag ends with isn't a selection.
    const click = (event: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
    };
    element.addEventListener("pointerdown", down, true);
    // On the window, capturing: before the preview's own click selects.
    window.addEventListener("click", click, true);
    return () => {
      element.removeEventListener("pointerdown", down, true);
      window.removeEventListener("click", click, true);
    };
  }, [viewport, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // An image dropped onto an Image: its address dragged from a web page becomes its src.
  useEffect(() => {
    const element = viewport.current;
    if (!element || !enabled) return;
    const imageAt = (event: DragEvent) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>(MARK);
      const mark = markOf(target ?? null);
      const source = mark && latest.current.sourceOf(mark.documentId);
      const node = mark && source !== undefined ? locateCall(source, mark)?.node : undefined;
      return target && mark && node?.name === "Image" && source !== undefined ? { target, mark, source } : undefined;
    };
    const over = (event: DragEvent) => {
      const found = imageAt(event);
      if (!found) return setImageTarget(undefined);
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setImageTarget(found.target.getBoundingClientRect());
    };
    const leave = () => setImageTarget(undefined);
    const dropped = (event: DragEvent) => {
      const found = imageAt(event);
      setImageTarget(undefined);
      if (!found || !event.dataTransfer) return;
      event.preventDefault();
      event.stopPropagation();
      const url = (event.dataTransfer.getData("text/uri-list").split("\n").find((line) => line && !line.startsWith("#")) ?? event.dataTransfer.getData("text/plain")).trim();
      if (!/^https:\/\//.test(url)) {
        latest.current.onNotice(
          event.dataTransfer.files.length
            ? "Studio doesn't keep image files yet: put it in the project's public/ folder and set the Image's src, or drag an image from a web page (its https address is used). duet code takes files dropped on the page."
            : "Drop an image from a web page: its https address becomes the Image's src.",
        );
        return;
      }
      try {
        latest.current.onEdit(found.mark.documentId, setArguments(found.source, found.mark, [["src", JSON.stringify(url)]]));
        latest.current.onNotice("The Image shows the dropped image now, from its address.");
      } catch (problem) {
        latest.current.onNotice(problem instanceof Error ? problem.message : "The image couldn't be set.");
      }
    };
    element.addEventListener("dragover", over, true);
    element.addEventListener("dragleave", leave, true);
    element.addEventListener("drop", dropped, true);
    return () => {
      element.removeEventListener("dragover", over, true);
      element.removeEventListener("dragleave", leave, true);
      element.removeEventListener("drop", dropped, true);
    };
  }, [viewport, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!enabled) return null;
  const chosen = elementFor(selected);
  const box = chosen?.getBoundingClientRect();
  const area = viewport.current?.getBoundingClientRect();
  const visible = box && area && box.bottom > area.top && box.top < area.bottom && box.width > 0;
  return createPortal(
    <div className="studio-gestures" data-busy={busy || undefined}>
      {visible && !drop && (
        <>
          <span
            className="studio-gesture-handle is-x"
            style={{ left: box.right - 4, top: box.top + box.height / 2 - 10 }}
            title="Drag to set its width"
            onPointerDown={(event) => startResize(event, { x: true, y: false })}
          />
          <span
            className="studio-gesture-handle is-y"
            style={{ left: box.left + box.width / 2 - 10, top: box.bottom - 4 }}
            title="Drag to set its height"
            onPointerDown={(event) => startResize(event, { x: false, y: true })}
          />
          <span
            className="studio-gesture-handle is-xy"
            style={{ left: box.right - 6, top: box.bottom - 6 }}
            title="Drag to set its width and height"
            onPointerDown={(event) => startResize(event, { x: true, y: true })}
          />
          <ResizeUnitSwitch unit={unit} onChange={setUnit} style={{ right: Math.max(8, window.innerWidth - box.right), top: box.bottom + 10 }} />
        </>
      )}
      {drop && (
        <span
          className={"studio-gesture-drop is-" + drop.placement + (drop.horizontal ? " is-horizontal" : "")}
          style={
            drop.placement === "inside"
              ? { left: drop.box.left, top: drop.box.top, width: drop.box.width, height: drop.box.height }
              : drop.horizontal
                ? { left: drop.placement === "before" ? drop.box.left - 2 : drop.box.right - 1, top: drop.box.top, width: 3, height: drop.box.height }
                : { left: drop.box.left, top: drop.placement === "before" ? drop.box.top - 2 : drop.box.bottom - 1, width: drop.box.width, height: 3 }
          }
        />
      )}
      {imageTarget && (
        <span className="studio-gesture-drop is-inside" style={{ left: imageTarget.left, top: imageTarget.top, width: imageTarget.width, height: imageTarget.height }} />
      )}
      {label && (
        <span className="studio-gesture-label" style={{ left: label.x + 14, top: label.y + 14 }}>
          {label.text}
        </span>
      )}
    </div>,
    document.body,
  );
}

/** Pixels or a share of the screen: what the handles' resize writes. */
export function ResizeUnitSwitch({ unit, onChange, style }: { unit: ResizeUnit; onChange: (unit: ResizeUnit) => void; style?: React.CSSProperties }) {
  return (
    <span className="studio-resize-unit" role="group" aria-label="Resize in" style={style}>
      {(["px", "screen"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={unit === option}
          title={option === "px" ? "Resizing writes pixels: width: 240" : "Resizing writes a share of the screen: width: viewport.width * 0.6, the same share on every device"}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onChange(option)}
        >
          {RESIZE_UNIT_LABEL[option]}
        </button>
      ))}
    </span>
  );
}
