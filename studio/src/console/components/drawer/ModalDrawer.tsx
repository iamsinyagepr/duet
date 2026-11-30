import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A drawer from the right that takes over the page until it's closed: a
 * blurred backdrop over everything else, the rest of the app inert (no
 * clicks, no keyboard focus) and held still, only the drawer usable.
 *
 * **Held still, not hidden.** The page keeps its scrollbar, so nothing under
 * the backdrop moves sideways or reflows; it just doesn't scroll. Wheel and
 * touch scrolling outside the drawer are cancelled, scrolling inside it stops
 * at its ends instead of carrying on to the page, and anything else (dragging
 * the scrollbar) is put back where it was.
 *
 * **In its own layer on <body>, not where it's used.** In the desktop app the
 * page scrolls inside `.desktop-viewport`, which has a transform, so a fixed
 * element inside it is placed on the scrolled content: a drawer opened from
 * low on a page opened up at the top of it, out of view. Here it is placed on
 * the window, below the desktop app's title bar (whose window buttons stay
 * usable).
 */
export function ModalDrawer({
  label,
  onClose,
  children,
  wide = false,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** Room for a grid (a picker of designs), rather than a column of fields. */
  wide?: boolean;
}) {
  // Below the desktop app's title bar; the top of the window elsewhere.
  const [top] = useState(() => document.querySelector<HTMLElement>('.desktop-viewport')?.getBoundingClientRect().top ?? 0);
  // The latest close, so the page is locked once for the drawer's life, not
  // again every time its owner re-renders with a new callback.
  const close = useRef(onClose);
  close.current = onClose;
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const viewport = document.querySelector<HTMLElement>('.desktop-viewport');
    // What goes inert, and what is held still: the desktop app's page area,
    // or the whole app and the document in a browser.
    const app = viewport ?? document.getElementById('root');
    const held = { x: viewport?.scrollLeft ?? window.scrollX, y: viewport?.scrollTop ?? window.scrollY };
    if (app) app.inert = true;

    // Put back any scroll that gets through (a dragged scrollbar). Instantly:
    // the app scrolls smoothly (tokens.css), and a glide back would show.
    const back = { left: held.x, top: held.y, behavior: 'instant' as ScrollBehavior };
    const hold = () => {
      if (viewport) {
        if (viewport.scrollTop !== held.y || viewport.scrollLeft !== held.x) viewport.scrollTo(back);
      } else if (window.scrollY !== held.y || window.scrollX !== held.x) window.scrollTo(back);
    };
    (viewport ?? window).addEventListener('scroll', hold);

    // Scrolling is the drawer's only while there's room in it to scroll.
    const roomIn = (target: EventTarget | null, dy: number) => {
      for (let node = target as HTMLElement | null; node && node !== panel.current?.parentElement; node = node.parentElement) {
        const { overflowY } = getComputedStyle(node);
        if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
        if (dy < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1) return true;
      }
      return false;
    };
    const wheel = (event: WheelEvent) => {
      if (!panel.current?.contains(event.target as Node) || !roomIn(event.target, event.deltaY)) event.preventDefault();
    };
    let touchY = 0;
    const touchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY ?? 0;
    };
    const touchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? touchY;
      const dy = touchY - y;
      touchY = y;
      if (!panel.current?.contains(event.target as Node) || !roomIn(event.target, dy)) event.preventDefault();
    };
    const element = layer.current;
    element?.addEventListener('wheel', wheel, { passive: false });
    element?.addEventListener('touchstart', touchStart, { passive: true });
    element?.addEventListener('touchmove', touchMove, { passive: false });

    const press = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('keydown', press);
      element?.removeEventListener('wheel', wheel);
      element?.removeEventListener('touchstart', touchStart);
      element?.removeEventListener('touchmove', touchMove);
      (viewport ?? window).removeEventListener('scroll', hold);
      if (app) app.inert = false;
    };
  }, []);

  return createPortal(
    <div ref={layer} className="fixed inset-x-0 bottom-0 z-[55]" style={{ top }}>
      <div
        className="absolute inset-0 bg-slate/10 backdrop-blur-[6px] [animation:fade-in_160ms_ease-out]"
        onClick={() => close.current()}
        aria-hidden="true"
      />
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`absolute inset-y-0 right-0 flex w-full ${wide ? 'max-w-[1120px]' : 'max-w-[440px]'} flex-col overscroll-contain border-l border-hairline bg-surface shadow-[-16px_0_40px_color-mix(in_srgb,var(--color-slate)_16%,transparent)] [animation:drawer-in_240ms_cubic-bezier(.2,.8,.2,1)] motion-reduce:[animation:none]`}
      >
        {children}
      </aside>
    </div>,
    document.body,
  );
}
