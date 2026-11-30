import { type ReactNode, useState, useEffect, useMemo, useRef, useLayoutEffect, type PointerEvent, type KeyboardEvent } from "react";
import { TitleBarHelp } from "../../desktop-title-bar/TitleBarHelp";
import { MdDragIndicator, MdHelpOutline, MdLinkOff, MdTune, MdCheck, MdAdd, MdRemove, MdCenterFocusStrong } from "react-icons/md";
import { useStudioCommand, emitStudioCommand } from "../../../functions/studio/studio-commands/index";
import { takeAnnounced } from "../../../../lib/studio/canvasPins";
import { storage } from "../../../../platform";
import type { CanvasCard, CanvasLink, CanvasLayout, Point } from "../../../../components/studio/PropertyCanvas";
import { readPositions, readZoom } from "../../../functions/studio/property-canvas/index";
import { ZOOM_KEY, ZOOMS, ORIGIN, PAD, MIN_CARD_WIDTH, CARD_WIDTH, LINK_GAP, GAP, LABELS } from "../../../constants/studio/property-canvas/index";

/**
 * Property cards on a pannable, zoomable canvas. Cards lay themselves out in
 * columns until moved; a moved card keeps its place (in this browser).
 * Arrows join an action to the state it sets, an expression to what it
 * reads, and a state or option to the properties it drives. Dropping a
 * property card on a state or option card links them.
 */
export function PropertyCanvas({
  storageKey,
  pinKey,
  cards: allCards,
  links,
  empty,
  footer,
  extras,
  corner,
  canLink,
  onLink,
  canUnlink,
  onUnlink,
  onBackgroundMenu,
  layout,
  focus,
  fixedCardWidth,
  containers,
  linkedContainers = false,
  rememberMoves = false,
  docks = [
    {
      label: "Unlinked states and options",
      groups: [
        { kind: "state", label: "States" },
        { kind: "option", label: "Options" },
      ],
    },
  ],
}: {
  /** Where moved positions are remembered (per document and widget). */
  storageKey: string;
  /** Where the parked cards added to the canvas are remembered (per document). */
  pinKey?: string;
  cards: CanvasCard[];
  links: CanvasLink[];
  empty?: ReactNode;
  /** After the zoom controls (the page checklist). */
  footer?: ReactNode;
  /** After [footer] (the local checks). */
  extras?: ReactNode;
  /** Bottom right, on the zoom bar's row (the editor's status). */
  corner?: ReactNode;
  /** Whether dropping card `from` on card `to` links them (either way round). */
  canLink?: (from: string, to: string) => boolean;
  onLink?: (from: string, to: string) => void;
  /** A linked card can be dragged to the Unlink zone. */
  canUnlink?: (id: string) => boolean;
  onUnlink?: (id: string) => void;
  /** Right-click on the empty canvas: the add menu, at the cursor. */
  onBackgroundMenu?: (point: { x: number; y: number }) => void;
  /** Place cards some other way than the property columns. */
  layout?: CanvasLayout;
  /** A card to keep in view (the selected widget, in the tree). */
  focus?: string;
  /** Every card this wide, whatever the pane's width (the tree). */
  fixedCardWidth?: number;
  /**
   * Where parked cards wait: one dock per entry, stacked on the left, each
   * holding the kinds its groups name ([tab] labels its button).
   */
  docks?: { label: string; tab?: string; groups: { kind: CanvasCard["kind"]; label: string }[] }[];
  /** Containers drawn behind sets of cards, labelled; they follow the cards. Drag a label to move its cards together. */
  containers?: { id: string; label: string; cards: string[] }[];
  /** Also contain each set of cards linked to one another (a property and the states it uses). */
  linkedContainers?: boolean;
  /** With a [layout] whose card ids are records (an item, its groups and
   *  options), not positions in source: cards moved by hand keep their place,
   *  remembered under [storageKey], however the cards around them change. */
  rememberMoves?: boolean;
}) {
  const key = "upskale.studio.canvas:" + storageKey;
  // Unlinked states and options wait in the dock until added.
  const pinStore = "upskale.studio.canvas-pins:" + (pinKey ?? storageKey);
  const readPins = () => {
    try {
      const saved = JSON.parse(storage.get(pinStore) ?? "[]");
      return new Set<string>(Array.isArray(saved) ? saved : []);
    } catch {
      return new Set<string>();
    }
  };
  const [pinned, setPinned] = useState(readPins);
  useEffect(() => setPinned(readPins()), [pinStore]);
  // Saved at once, not in a state update: the canvas may be replaced (a new
  // selection) before that update would run, and the next one reads this.
  const togglePin = (id: string) => {
    const next = new Set([...pinned, ...readPins()]);
    if (!next.delete(id)) next.add(id);
    try {
      storage.set(pinStore, JSON.stringify([...next]));
    } catch {
      // Convenience only.
    }
    setPinned(next);
  };
  const parked = allCards.filter((card) => card.parked);
  // A state or option that has just been added (not one that was here
  // already) shows on the canvas straight away, to be linked.
  useEffect(() => {
    for (const id of takeAnnounced(pinKey ?? storageKey, parked.map((card) => card.id))) if (!pinned.has(id)) togglePin(id);
  }, [allCards, pinStore]);
  const cards = useMemo(() => allCards.filter((card) => !card.parked || pinned.has(card.id)), [allCards, pinned]);
  // A [layout]'s cards (the tree) change with every edit, so where one was
  // moved isn't remembered: it would sit over the next layout. Unless its
  // cards are records ([rememberMoves]): then a moved card is still itself.
  const keepMoves = !layout || rememberMoves;
  const [moved, setMoved] = useState<Record<string, Point>>(() => (keepMoves ? readPositions(key) : {}));
  useEffect(() => setMoved(keepMoves ? readPositions(key) : {}), [key]);
  const cardSet = layout && !keepMoves ? cards.map((card) => card.id).join() : "";
  useEffect(() => {
    if (layout && !keepMoves) setMoved({});
  }, [cardSet]);
  const save = (next: Record<string, Point>) => {
    setMoved(next);
    if (!keepMoves) return;
    try {
      storage.set(key, JSON.stringify(next));
    } catch {
      // Positions are a convenience only.
    }
  };
  const [zoom, setZoomState] = useState(readZoom);
  const setZoom = (next: number) => {
    setZoomState(next);
    try {
      storage.set(ZOOM_KEY, String(next));
    } catch {
      // Convenience only.
    }
  };
  const step = (direction: 1 | -1) => {
    const index = ZOOMS.indexOf(zoom);
    setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, index + direction))]);
  };

  // Measure the viewport and each card (layout sizes, unaffected by zoom),
  // so the automatic layout and the arrows follow real sizes.
  const viewport = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [height, setHeight] = useState(400);
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  const elements = useRef(new Map<string, HTMLElement>());
  const observer = useMemo(
    () =>
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver((entries) => {
            setSizes((current) => {
              let next = current;
              for (const entry of entries) {
                const element = entry.target as HTMLElement;
                const id = element.dataset.canvasCard!;
                const size = { w: element.offsetWidth, h: element.offsetHeight };
                if (current[id]?.w !== size.w || current[id]?.h !== size.h) next = { ...next, [id]: size };
              }
              return next;
            });
          }),
    [],
  );
  useEffect(() => () => observer?.disconnect(), [observer]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      setWidth(element.clientWidth);
      setHeight(element.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  // Ctrl/Cmd + wheel zooms (passive listeners can't prevent the page zoom).
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoomState((current) => {
        const index = ZOOMS.indexOf(current);
        const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, index + (event.deltaY < 0 ? 1 : -1)))];
        try {
          storage.set(ZOOM_KEY, String(next));
        } catch {
          // Convenience only.
        }
        return next;
      });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  // (Browsers may return a promise from scrollTo; never hand it to React.)
  const recenter = (behavior: ScrollBehavior = "auto") => {
    viewport.current?.scrollTo({ left: (ORIGIN - PAD) * zoom, top: (ORIGIN - PAD) * zoom, behavior });
  };
  useLayoutEffect(() => {
    recenter();
  }, [key]);
  // Bring the focused card into view when it changes (once laid out).
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() =>
      elements.current.get(focus)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [focus, cards.length]);
  useStudioCommand(["recenter", "zoomIn", "zoomOut"], (command) =>
    command === "recenter" ? recenter("smooth") : step(command === "zoomIn" ? 1 : -1),
  );
  const lastZoom = useRef(zoom);
  useLayoutEffect(() => {
    const element = viewport.current;
    const previous = lastZoom.current;
    lastZoom.current = zoom;
    if (!element || previous === zoom) return;
    const cx = (element.scrollLeft + element.clientWidth / 2) / previous;
    const cy = (element.scrollTop + element.clientHeight / 2) / previous;
    element.scrollLeft = cx * zoom - element.clientWidth / 2;
    element.scrollTop = cy * zoom - element.clientHeight / 2;
  }, [zoom]);
  // Dragging the empty canvas pans it.
  const panning = useRef<{ x: number; y: number; left: number; top: number }>();
  const [panActive, setPanActive] = useState(false);
  const panHandlers = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      const target = event.target as Element;
      if (event.button !== 0 && event.button !== 1) return;
      if (target.closest("[data-canvas-card], button, input, select, textarea, a")) return;
      const element = viewport.current;
      if (!element) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      panning.current = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
      setPanActive(true);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const pan = panning.current;
      const element = viewport.current;
      if (!pan || !element) return;
      element.scrollLeft = pan.left - (event.clientX - pan.x);
      element.scrollTop = pan.top - (event.clientY - pan.y);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      if (!panning.current) return;
      panning.current = undefined;
      setPanActive(false);
      event.currentTarget.releasePointerCapture(event.pointerId);
    },
  };
  const register = (id: string) => (element: HTMLElement | null) => {
    const previous = elements.current.get(id);
    if (previous && previous !== element) observer?.unobserve(previous);
    if (element) {
      elements.current.set(id, element);
      observer?.observe(element);
    } else elements.current.delete(id);
  };

  // Automatic layout, measured at 100% so zooming never rearranges it.
  // Cards linked to each other form a group: its properties fill the
  // columns nearest the states/options column, its states and options sit
  // beside them, and the next group starts below the tallest. Unlinked cards
  // come last.
  const space = width;
  const side = cards.filter((card) => card.kind !== "property");
  // Narrow panes shrink the cards so a property column and the states fit.
  const cardWidth =
    fixedCardWidth ??
    Math.round(Math.max(MIN_CARD_WIDTH, Math.min(CARD_WIDTH, side.length ? (space - PAD * 2 - LINK_GAP) / 2 : space - PAD * 2)));
  const heightOf = (id: string, fallback = 80) => sizes[id]?.h ?? fallback;
  const linkKey = links.map((link) => link.from + ">" + link.to).join();
  const auto = useMemo(() => {
    const placed: Record<string, Point> = layout
      ? layout(cards, (id) => ({ w: cardWidth, h: heightOf(id, 72) }), cardWidth)
      : groupedLayout();
    // A card moved by hand keeps its place; the automatic ones make room.
    const ids = new Set(cards.map((card) => card.id));
    const obstacles = Object.entries(moved)
      .filter(([id]) => ids.has(id))
      .map(([id, point]) => ({ ...point, h: heightOf(id) }));
    if (!obstacles.length) return placed;
    const overlaps = (a: Point & { h: number }, b: Point & { h: number }) =>
      a.x < b.x + cardWidth + GAP && b.x < a.x + cardWidth + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
    for (const id of Object.keys(placed).sort((a, b) => placed[a].y - placed[b].y || placed[a].x - placed[b].x)) {
      if (moved[id]) continue;
      const point = { ...placed[id], h: heightOf(id) };
      for (let hit = obstacles.find((item) => overlaps(point, item)); hit; hit = obstacles.find((item) => overlaps(point, item)))
        point.y = hit.y + hit.h + GAP;
      placed[id] = { x: point.x, y: point.y };
      obstacles.push(point);
    }
    return placed;

    function groupedLayout(): Record<string, Point> {
      const result: Record<string, Point> = {};
      const columns = Math.max(1, Math.floor((space - PAD * 2 - (side.length ? cardWidth + LINK_GAP : 0) + GAP) / (cardWidth + GAP)));
      const sideX = PAD + columns * (cardWidth + GAP) - GAP + LINK_GAP;
      // Linked cards, grouped (union-find over the links).
      const ids = new Set(cards.map((card) => card.id));
      const root = new Map<string, string>();
      const find = (id: string): string => {
        const up = root.get(id) ?? id;
        if (up === id) return id;
        const top = find(up);
        root.set(id, top);
        return top;
      };
      for (const link of links) if (ids.has(link.from) && ids.has(link.to)) root.set(find(link.from), find(link.to));
      const groups = new Map<string, CanvasCard[]>();
      for (const card of cards) groups.set(find(card.id), [...(groups.get(find(card.id)) ?? []), card]);
      const linked = [...groups.values()].filter((group) => group.length > 1);
      const loose = [...groups.values()].filter((group) => group.length === 1).flat();
      // Contained sets need room for their container and its label.
      const room = linkedContainers ? 44 : 0;
      let top = PAD + 52 + (linkedContainers ? 20 : 0);
      const band = (group: CanvasCard[], nearSide: boolean) => {
        const heights = Array(columns).fill(top);
        for (const card of group.filter((item) => item.kind === "property")) {
          // The shortest column; in a group, the one nearest its states on a tie.
          let column = 0;
          for (let index = 1; index < columns; index++)
            if (heights[index] < heights[column] || (nearSide && heights[index] === heights[column])) column = index;
          result[card.id] = { x: PAD + column * (cardWidth + GAP), y: heights[column] };
          heights[column] += heightOf(card.id, 96) + GAP;
        }
        let y = top;
        for (const card of group.filter((item) => item.kind !== "property")) {
          result[card.id] = { x: sideX, y };
          y += heightOf(card.id, 72) + GAP;
        }
        top = Math.max(y, ...heights) + GAP + (nearSide ? room : 0);
      };
      for (const group of linked) band(group, true);
      band(loose, false);
      return result;
    }
  }, [cards, sizes, space, cardWidth, layout, moved, linkKey, linkedContainers]);
  const position = (id: string) => moved[id] ?? auto[id] ?? { x: PAD, y: PAD };

  // Dragging by the handle; dropping a property on a state or option links
  // them (and the card goes back). Arrow keys nudge a focused handle.
  const dragging = useRef<{ id: string; start: Point; origin: Point; current?: Point; target?: string }>();
  const [live, setLive] = useState<{ id: string; at: Point; target?: string }>();
  const UNLINK = "#unlink";
  const targetAt = (from: string, x: number, y: number) => {
    for (const element of document.elementsFromPoint(x, y))
      if ((element as HTMLElement).closest?.("[data-canvas-unlink]")) return canUnlink?.(from) ? UNLINK : undefined;
    if (!canLink) return undefined;
    for (const element of document.elementsFromPoint(x, y)) {
      // A section inside a card can be a drop target of its own (a state
      // carried on an action's card); the rest of that card is not.
      const inner = (element as HTMLElement).closest?.<HTMLElement>("[data-canvas-drop]")?.dataset.canvasDrop;
      if (inner) return inner !== from && canLink(from, inner) ? inner : undefined;
      const id = (element as HTMLElement).closest?.<HTMLElement>("[data-canvas-card]")?.dataset.canvasCard;
      if (id && id !== from) return canLink(from, id) ? id : undefined;
    }
    return undefined;
  };
  const handleFor = (card: CanvasCard) => (
    <button
      type="button"
      className="studio-canvas-handle"
      aria-label={"Move " + card.label + " card"}
      title={
        canLink
          ? card.kind === "property"
            ? "Drag to move, onto a state or option to link, or to Unlink. Arrow keys nudge."
            : card.kind === "widget"
              ? "Drag to move, or onto a state or option to pass it in. Arrow keys nudge."
              : layout
                ? "Drag to move, or onto a shared widget to pass it down. Arrow keys nudge."
                : "Drag to move, or onto a property to link. Arrow keys nudge."
          : "Drag to move. Arrow keys nudge."
      }
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = { id: card.id, start: { x: event.clientX, y: event.clientY }, origin: position(card.id) };
      }}
      onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
        const drag = dragging.current;
        if (!drag) return;
        const at = {
          x: Math.max(PAD - ORIGIN, Math.round(drag.origin.x + (event.clientX - drag.start.x) / zoom)),
          y: Math.max(PAD - ORIGIN, Math.round(drag.origin.y + (event.clientY - drag.start.y) / zoom)),
        };
        drag.current = at;
        drag.target = targetAt(drag.id, event.clientX, event.clientY);
        setLive({ id: drag.id, at, target: drag.target });
      }}
      onPointerUp={(event: PointerEvent<HTMLButtonElement>) => {
        const drag = dragging.current;
        dragging.current = undefined;
        event.currentTarget.releasePointerCapture(event.pointerId);
        setLive(undefined);
        if (drag?.target === UNLINK) onUnlink?.(drag.id);
        else if (drag?.target) onLink?.(drag.id, drag.target);
        else if (drag?.current) save({ ...moved, [drag.id]: drag.current });
      }}
      onPointerCancel={() => {
        dragging.current = undefined;
        setLive(undefined);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        const distance = event.shiftKey ? 64 : 16;
        const delta =
          event.key === "ArrowLeft"
            ? [-distance, 0]
            : event.key === "ArrowRight"
              ? [distance, 0]
              : event.key === "ArrowUp"
                ? [0, -distance]
                : event.key === "ArrowDown"
                  ? [0, distance]
                  : undefined;
        if (!delta) return;
        event.preventDefault();
        const at = position(card.id);
        save({ ...moved, [card.id]: { x: Math.max(PAD - ORIGIN, at.x + delta[0]), y: Math.max(PAD - ORIGIN, at.y + delta[1]) } });
      }}
    >
      <MdDragIndicator aria-hidden="true" />
    </button>
  );

  // A container dragged by its label moves every card in it.
  const groupDrag = useRef<{ ids: string[]; start: Point }>();
  const [groupShift, setGroupShift] = useState<{ ids: Set<string>; dx: number; dy: number }>();
  const at = (id: string) => {
    if (live?.id === id) return live.at;
    const point = position(id);
    return groupShift?.ids.has(id) ? { x: point.x + groupShift.dx, y: point.y + groupShift.dy } : point;
  };
  // Linked sets, contained when asked for: each set of two or more cards joined by links.
  const linkedSets = useMemo(() => {
    if (!linkedContainers) return [];
    const ids = new Set(cards.map((card) => card.id));
    const root = new Map<string, string>();
    const find = (id: string): string => {
      const up = root.get(id) ?? id;
      if (up === id) return id;
      const top = find(up);
      root.set(id, top);
      return top;
    };
    for (const link of links) if (ids.has(link.from) && ids.has(link.to)) root.set(find(link.from), find(link.to));
    const sets = new Map<string, CanvasCard[]>();
    for (const card of cards) sets.set(find(card.id), [...(sets.get(find(card.id)) ?? []), card]);
    return [...sets.values()]
      .filter((set) => set.length > 1)
      .map((set) => {
        const named = set.find((card) => card.kind !== "property" && card.kind !== "widget") ?? set[0];
        return { id: "linked:" + set.map((card) => card.id).sort().join(","), label: named.label, cards: set.map((card) => card.id) };
      });
  }, [linkedContainers, cards, links]);
  const allContainers = [...(containers ?? []), ...linkedSets];
  const box = (id: string) => ({ ...at(id), w: sizes[id]?.w ?? cardWidth, h: sizes[id]?.h ?? 80 });
  const surface = cards.reduce(
    (size, card) => {
      const item = box(card.id);
      return { w: Math.max(size.w, item.x + item.w + PAD), h: Math.max(size.h, item.y + item.h + PAD) };
    },
    { w: 0, h: 0 },
  );
  // The arrows' layer reaches left/up to cards placed before the origin.
  const reach = cards.reduce(
    (low, card) => {
      const item = box(card.id);
      return { x: Math.min(low.x, item.x - PAD), y: Math.min(low.y, item.y - PAD) };
    },
    { x: 0, y: 0 },
  );
  const ids = new Set(cards.map((card) => card.id));
  const paths = links
    .filter((link) => ids.has(link.from) && ids.has(link.to) && link.from !== link.to)
    .map((link) => {
      const a = box(link.from);
      const b = box(link.to);
      // A tree's links run up and down: from a card's foot to the head of
      // the one below (or its head to the foot of the one above).
      const tree = !!layout || link.kind === "child" || link.kind === "uses";
      if (tree && (b.y >= a.y + a.h - 4 || a.y >= b.y + b.h - 4)) {
        const down = b.y >= a.y + a.h - 4;
        const start = { x: a.x + a.w / 2, y: down ? a.y + a.h : a.y };
        const end = { x: b.x + b.w / 2, y: down ? b.y : b.y + b.h };
        const bend = Math.max(20, Math.abs(end.y - start.y) / 2) * (down ? 1 : -1);
        const d = `M ${start.x} ${start.y} C ${start.x} ${start.y + bend}, ${end.x} ${end.y - bend}, ${end.x} ${end.y}`;
        // A nested link passes over the cards between; label it by its end.
        const mid = link.nested
          ? { x: end.x + 4, y: end.y + (down ? -10 : 22) }
          : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
        return { link, d, mid };
      }
      // Leave from the side facing the target, arrive on the side facing back.
      const forward = b.x + b.w / 2 >= a.x + a.w / 2;
      const start = { x: forward ? a.x + a.w : a.x, y: a.y + Math.min(a.h / 2, 28) };
      const end = { x: forward ? b.x : b.x + b.w, y: b.y + Math.min(b.h / 2, 24) };
      const bend = Math.max(40, Math.abs(end.x - start.x) / 2);
      const d = `M ${start.x} ${start.y} C ${start.x + (forward ? bend : -bend)} ${start.y}, ${end.x + (forward ? -bend : bend)} ${end.y}, ${end.x} ${end.y}`;
      return { link, d, mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 } };
    });
  const labelOf = (id: string) => cards.find((card) => card.id === id)?.label;

  return (
    <div className="studio-canvas-frame">
      <TitleBarHelp portal={false} keys="?" onOpen={() => emitStudioCommand("help")}>
        <button
          type="button"
          className="studio-icon-button studio-canvas-help"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          onClick={() => emitStudioCommand("help")}
        >
          <MdHelpOutline aria-hidden="true" />
        </button>
      </TitleBarHelp>
      <div
        className={"studio-canvas" + (panActive ? " is-panning" : "")}
        ref={viewport}
        style={{ backgroundSize: `${18 * zoom}px ${18 * zoom}px` }}
        {...panHandlers}
        onContextMenu={(event) => {
          if (!onBackgroundMenu || (event.target as Element).closest(".studio-canvas-card, button, input, select, textarea")) return;
          event.preventDefault();
          onBackgroundMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        {!cards.length && empty}
        {/* The sizer scrolls: the cards' origin with room all around it.
            The surface inside it is scaled and offset to the origin. */}
        <div
          className="studio-canvas-sizer"
          style={{
            width: (ORIGIN * 2 + Math.max(surface.w, space)) * zoom,
            height: (ORIGIN * 2 + Math.max(surface.h, height / zoom)) * zoom,
          }}
        >
          <div
            className="studio-canvas-surface"
            style={{ width: surface.w, height: surface.h, transform: `scale(${zoom}) translate(${ORIGIN}px, ${ORIGIN}px)` }}
          >
            {allContainers.map((container) => {
              const members = container.cards.filter((id) => ids.has(id));
              const boxes = members.map(box);
              if (!boxes.length) return null;
              const x = Math.min(...boxes.map((item) => item.x)) - 14;
              const y = Math.min(...boxes.map((item) => item.y)) - 30;
              const right = Math.max(...boxes.map((item) => item.x + item.w)) + 14;
              const bottom = Math.max(...boxes.map((item) => item.y + item.h)) + 14;
              const moving = !!groupShift && members.every((id) => groupShift.ids.has(id));
              return (
                <div
                  key={container.id}
                  className={"studio-canvas-container" + (moving ? " is-moving" : "")}
                  style={{ transform: `translate(${x}px, ${y}px)`, width: right - x, height: bottom - y }}
                >
                  {/* The label is the container's handle: drag it to move everything inside. */}
                  <button
                    type="button"
                    className="studio-canvas-container-handle"
                    aria-label={"Move " + container.label + " group"}
                    title="Drag to move the group"
                    onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
                      if (event.button !== 0) return;
                      event.preventDefault();
                      event.stopPropagation();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      groupDrag.current = { ids: members, start: { x: event.clientX, y: event.clientY } };
                      setGroupShift({ ids: new Set(members), dx: 0, dy: 0 });
                    }}
                    onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
                      const drag = groupDrag.current;
                      if (!drag) return;
                      setGroupShift({
                        ids: new Set(drag.ids),
                        dx: Math.round((event.clientX - drag.start.x) / zoom),
                        dy: Math.round((event.clientY - drag.start.y) / zoom),
                      });
                    }}
                    onPointerUp={(event: PointerEvent<HTMLButtonElement>) => {
                      const drag = groupDrag.current;
                      groupDrag.current = undefined;
                      event.currentTarget.releasePointerCapture(event.pointerId);
                      const dx = Math.round((event.clientX - (drag?.start.x ?? event.clientX)) / zoom);
                      const dy = Math.round((event.clientY - (drag?.start.y ?? event.clientY)) / zoom);
                      setGroupShift(undefined);
                      if (!drag || (!dx && !dy)) return;
                      const next = { ...moved };
                      for (const id of drag.ids) {
                        const point = position(id);
                        next[id] = { x: Math.max(PAD - ORIGIN, point.x + dx), y: Math.max(PAD - ORIGIN, point.y + dy) };
                      }
                      save(next);
                    }}
                    onPointerCancel={() => {
                      groupDrag.current = undefined;
                      setGroupShift(undefined);
                    }}
                    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                      const distance = event.shiftKey ? 64 : 16;
                      const delta =
                        event.key === "ArrowLeft" ? [-distance, 0] : event.key === "ArrowRight" ? [distance, 0] : event.key === "ArrowUp" ? [0, -distance] : event.key === "ArrowDown" ? [0, distance] : undefined;
                      if (!delta) return;
                      event.preventDefault();
                      const next = { ...moved };
                      for (const id of members) {
                        const point = position(id);
                        next[id] = { x: point.x + delta[0], y: point.y + delta[1] };
                      }
                      save(next);
                    }}
                  >
                    {container.label}
                  </button>
                </div>
              );
            })}
            <svg
              className="studio-canvas-links"
              width={surface.w - reach.x}
              height={surface.h - reach.y}
              viewBox={`${reach.x} ${reach.y} ${surface.w - reach.x} ${surface.h - reach.y}`}
              style={{ left: reach.x, top: reach.y }}
              aria-hidden="true"
            >
              <defs>
                {(["writes", "reads", "calls", "drives", "passes", "child", "uses"] as const).map((kind) => (
                  <marker key={kind} id={"studio-arrow-" + kind} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0 0 L8 4 L0 8 z" className={"is-" + kind} />
                  </marker>
                ))}
              </defs>
              {paths.map(({ link, d, mid }) => (
                <g key={link.kind + link.from + link.to} className={"studio-canvas-link is-" + link.kind + (link.nested ? " is-nested" : "")}>
                  <path d={d} markerEnd={`url(#studio-arrow-${link.kind})`} />
                  <text x={mid.x} y={mid.y - 5} textAnchor="middle">
                    {link.label ?? LABELS[link.kind]}
                  </text>
                </g>
              ))}
            </svg>
            {cards.map((card) => {
              const point = at(card.id);
              return (
                <section
                  key={card.id}
                  ref={register(card.id)}
                  data-canvas-card={card.id}
                  aria-label={card.label}
                  className={
                    "studio-canvas-card is-" +
                    card.kind +
                    (live?.id === card.id ? " is-moving" : "") +
                    (live?.target === card.id ? " is-link-target" : "") +
                    (live?.target && live.target !== card.id && elements.current.get(card.id)?.querySelector(`[data-canvas-drop="${live.target}"]`)
                      ? " has-link-target"
                      : "") +
                    (live && !live.target && canLink && card.id !== live.id && canLink(live.id, card.id) ? " is-linkable" : "")
                  }
                  style={{ transform: `translate(${point.x}px, ${point.y}px)`, width: card.width ?? cardWidth }}
                >
                  {card.render(handleFor(card))}
                </section>
              );
            })}
          </div>
        </div>
        {links.length > 0 && (
          <ul className="studio-canvas-legend" aria-label="Links">
            {paths.map(({ link }) => (
              <li key={link.kind + link.from + link.to}>
                {labelOf(link.from)} {LABELS[link.kind]} {labelOf(link.to)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {live && canUnlink?.(live.id) && (
        <div className={"studio-canvas-unlink" + (live.target === UNLINK ? " is-active" : "")} data-canvas-unlink>
          <MdLinkOff aria-hidden="true" /> Drop here to unlink
        </div>
      )}
      {parked.length > 0 && (
        <div className="studio-canvas-docks">
          {docks.map((dock) => {
            const inDock = parked.filter((card) => dock.groups.some((group) => group.kind === card.kind));
            if (!inDock.length) return null;
            return (
        <div key={dock.label} className="studio-canvas-dock" role="group" aria-label={dock.label}>
          <button
            type="button"
            className={"studio-canvas-dock-tab" + (dock.tab ? " has-name" : "")}
            aria-label={(dock.tab ? dock.tab + ", " : "") + inDock.length + " unlinked"}
            title={dock.label}
          >
            <MdTune aria-hidden="true" />
            {dock.tab && <span className="studio-canvas-dock-name">{dock.tab}</span>}
            <span>{inDock.length}</span>
          </button>
          <div className="studio-canvas-dock-list">
            <strong>{dock.tab ?? "Unlinked"}</strong>
            <small>Click to show on the canvas</small>
            {dock.groups.map(({ kind, label: groupLabel }) => {
              const items = parked.filter((card) => card.kind === kind);
              return (
                items.length > 0 && (
                  <ul key={kind} aria-label={groupLabel}>
                    {items.map((card) => (
                      <li key={card.id}>
                        <button
                          type="button"
                          aria-pressed={pinned.has(card.id)}
                          title={pinned.has(card.id) ? "On the canvas: click to put it back here" : "Add it to the canvas"}
                          onClick={() => togglePin(card.id)}
                        >
                          <span className={"studio-kind-dot is-" + kind} />
                          <span>{card.label}</span>
                          {pinned.has(card.id) ? <MdCheck aria-hidden="true" /> : <MdAdd aria-hidden="true" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              );
            })}
          </div>
        </div>
            );
          })}
        </div>
      )}
      <div className="studio-canvas-zoom" role="group" aria-label="Zoom">
        {Object.keys(moved).length > 0 && (
          <button type="button" className="studio-text-button" title="Put every card back in the automatic layout" onClick={() => save({})}>
            Tidy up
          </button>
        )}
        <button type="button" className="studio-icon-button" aria-label="Zoom out" title="Zoom out (Ctrl+wheel)" disabled={zoom === ZOOMS[0]} onClick={() => step(-1)}>
          <MdRemove aria-hidden="true" />
        </button>
        <button type="button" className="studio-canvas-zoom-value" aria-label="Reset zoom" title="Reset to 100%" onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="studio-icon-button" aria-label="Zoom in" title="Zoom in (Ctrl+wheel)" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)}>
          <MdAdd aria-hidden="true" />
        </button>
        <button type="button" className="studio-icon-button" aria-label="Back to the cards" title="Back to the cards" onClick={() => recenter("smooth")}>
          <MdCenterFocusStrong aria-hidden="true" />
        </button>
        {footer}
        {extras}
      </div>
      {corner && (
        <div className="studio-code-status" role="group" aria-label="Editor status">
          {corner}
        </div>
      )}
    </div>
  );
}

export default PropertyCanvas;
