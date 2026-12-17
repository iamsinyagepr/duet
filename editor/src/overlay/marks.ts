// The website duet dev builds marks each widget with where it's written:
//
//   <span data-duet="home:120:188" style="display: contents">…the widget…</span>
//
// (web compiler, Marks). The span has no box of its own (display: contents),
// so a mark's box is the union of what it draws.
export interface Mark {
  documentId: string;
  from: number;
  to: number;
  /**
   * Which of the widget's drawn copies was picked, when it's drawn more than
   * once (a list's item): its outline goes there. 0 when not said.
   */
  instance?: number;
  /** Every drawn copy outlined, not only the picked one. */
  all?: boolean;
}

export const ATTRIBUTE = "data-duet";

export function parseMark(value: string | null): Mark | undefined {
  const match = value && /^(.*):(\d+):(\d+)$/.exec(value);
  if (!match) return undefined;
  return { documentId: match[1], from: Number(match[2]), to: Number(match[3]) };
}

export function markValue(mark: Mark): string {
  return `${mark.documentId}:${mark.from}:${mark.to}`;
}

/** The innermost marked element an event happened in, outside the overlay. */
export function markedElementAt(target: EventTarget | null): HTMLElement | undefined {
  const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  return (element?.closest(`[${ATTRIBUTE}]`) as HTMLElement | null) ?? undefined;
}

/** Each drawn copy of the widget at mark that's on screen (one, unless it's a list's item), in page order. */
export function elementsFor(mark: Mark): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[${ATTRIBUTE}="${CSS.escape(markValue(mark))}"]`)].filter(
    (element) => element.getClientRects().length > 0 || boxOf(element) !== undefined,
  );
}

/** The marked element of the widget at mark, if it's on the page: the copy it picked. */
export function elementFor(mark: Mark): HTMLElement | undefined {
  const copies = elementsFor(mark);
  return copies[mark.instance ?? 0] ?? copies[0] ?? (document.querySelector(`[${ATTRIBUTE}="${CSS.escape(markValue(mark))}"]`) as HTMLElement | null) ?? undefined;
}

/** The mark of a marked element, saying which of its widget's copies it is. */
export function markOf(element: Element): Mark | undefined {
  const mark = parseMark(element.getAttribute(ATTRIBUTE));
  if (!mark) return undefined;
  const index = elementsFor(mark).indexOf(element as HTMLElement);
  return index > 0 ? { ...mark, instance: index } : mark;
}

/** The marked element around this one: the widget it's in. */
export function parentMarked(element: HTMLElement): HTMLElement | undefined {
  return markedElementAt(element.parentElement);
}

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Whether two lists of boxes are drawn the same: a box that hasn't moved isn't set again. */
export function sameBoxes(a: readonly (Box | undefined)[], b: readonly (Box | undefined)[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((box, i) => {
    const other = b[i];
    if (!box || !other) return box === other;
    return box.top === other.top && box.left === other.left && box.width === other.width && box.height === other.height;
  });
}

/** What a mark draws, on screen: the union of its contents' boxes. */
export function boxOf(element: HTMLElement): Box | undefined {
  const rects: DOMRect[] = [];
  const range = document.createRange();
  range.selectNodeContents(element);
  for (const rect of Array.from(range.getClientRects())) if (rect.width > 0 || rect.height > 0) rects.push(rect);
  if (!rects.length) return undefined;
  const top = Math.min(...rects.map((r) => r.top));
  const left = Math.min(...rects.map((r) => r.left));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  const right = Math.max(...rects.map((r) => r.right));
  return { top, left, width: right - left, height: bottom - top };
}
