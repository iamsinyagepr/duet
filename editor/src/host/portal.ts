// Where the editors' menus and cards portal to: the overlay's own root in its
// shadow DOM, so they get its styles and the page's styles don't reach them.
//
// In a Devices frame the editor runs inside the device's page (an iframe, to
// read and edit it), but its own pieces (the launcher, menus, cards, panels)
// draw in the window around it, at their full size, not squeezed onto the
// device's screen: into the Devices view's shadow root, the "chrome". What
// marks the page (outlines, handles) stays on the device's screen. This file
// is the seam: where the chrome is, its window's size, a point on the page
// as it is in the chrome, and listening to both windows.
//
// The chrome's elements belong to the window around the frame: `x instanceof
// HTMLElement` (this window's) is false for them, so isElement and isTag ask
// by what they are instead.
let root: HTMLElement | undefined;

export function setPortalRoot(element: HTMLElement): void {
  root = element;
}

export function portalRoot(): HTMLElement {
  return root ?? document.body;
}

/** The window around a Devices frame, where the chrome draws: set by main.tsx. */
let chrome: { window: Window; root: HTMLElement } | undefined;

export function setChrome(next: { window: Window; root: HTMLElement } | undefined): void {
  chrome = next;
}

/** The chrome's root, when it draws outside the page (in a Devices frame). */
export function chromeRoot(): HTMLElement | undefined {
  return chrome?.root;
}

/** The window the chrome draws in: its size is the room menus and cards have. */
export function portalWindow(): Window {
  return chrome?.window ?? window;
}

/** How the device's screen sits in the chrome's window: where, and at what scale. */
function frameRect(): { left: number; top: number; scale: number } {
  const frame = chrome ? (window.frameElement as HTMLElement | null) : null;
  if (!frame) return { left: 0, top: 0, scale: 1 };
  const box = frame.getBoundingClientRect();
  return { left: box.left + frame.clientLeft, top: box.top + frame.clientTop, scale: frame.offsetWidth ? box.width / frame.offsetWidth : 1 };
}

/** A point on the page (the device's screen) where it is in the chrome's window. */
export function toChrome(x: number, y: number): { x: number; y: number } {
  const frame = frameRect();
  return { x: frame.left + x * frame.scale, y: frame.top + y * frame.scale };
}

/** A box on the page where it is in the chrome's window. */
export function boxToChrome<B extends { left: number; top: number; width: number; height: number }>(box: B): B {
  const frame = frameRect();
  return {
    ...box,
    left: frame.left + box.left * frame.scale,
    top: frame.top + box.top * frame.scale,
    width: box.width * frame.scale,
    height: box.height * frame.scale,
  };
}

/** Whether an event happened in the chrome (in a Devices frame, it's in the window around it). */
export function inChrome(event: Event): boolean {
  const at = chrome?.root;
  return !!at && event.composedPath().includes(at);
}

type Listener = EventListenerOrEventListenerObject;

/**
 * A target that is both the page's and the chrome's: listening to the page's
 * window (or document), and in a Devices frame to the chrome's as well, so a
 * key pressed in a card, or a click outside a menu, reaches it wherever it
 * happened.
 */
function both<T extends EventTarget>(get: (w: Window) => T): Pick<T, "addEventListener" | "removeEventListener"> {
  return {
    addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions) {
      get(window).addEventListener(type, listener, options);
      if (chrome) get(chrome.window).addEventListener(type, listener, options);
    },
    removeEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions) {
      get(window).removeEventListener(type, listener, options);
      if (chrome) get(chrome.window).removeEventListener(type, listener, options);
    },
  };
}
export const bothWindows = both((w) => w);
export const bothDocuments = both((w) => w.document);

/** Whether a value is an element, of this window or the chrome's. */
export function isElement(value: unknown): value is HTMLElement {
  return !!value && typeof value === "object" && (value as Node).nodeType === 1;
}

/** Whether a value is an element of this tag (INPUT, TEXTAREA…), of either window. */
export function isTag<K extends keyof HTMLElementTagNameMap>(value: unknown, tag: Uppercase<K>): value is HTMLElementTagNameMap[K] {
  return isElement(value) && value.tagName === tag;
}

/** Whether a value is a node, of either window. */
export function isNode(value: unknown): value is Node {
  return !!value && typeof value === "object" && typeof (value as Node).nodeType === "number";
}

/**
 * Whether an event happened inside an element. Not element.contains(event.target):
 * listened to on the window or the document, an event inside the editor's
 * shadow root has the shadow root's host as its target, never what was
 * clicked, so a card would take every click in it for one outside it.
 */
export function insideOf(element: Element | null | undefined, event: Event): boolean {
  return !!element && event.composedPath().includes(element);
}
