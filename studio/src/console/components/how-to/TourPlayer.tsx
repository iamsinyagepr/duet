import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { findTarget } from './targets';
import type { Tour } from './tours';
import './how-to.css';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How long an optional step looks before it's skipped as not here. */
const OPTIONAL_GRACE_MS = 1200;

type Box = { left: number; top: number; width: number; height: number };

const sameBox = (a: Box | null, b: Box | null) =>
  !!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/**
 * A guide, played over the live page: the rest of the window dims, a cursor
 * moves to the control the step is about, and a card says what it's for.
 *
 * Nothing under it is blocked: the reader can click, type and scroll as
 * normal, and a `do` step waits for exactly that (or for "Show me").
 */
export function TourPlayer({ tour, onClose }: { tour: Pick<Tour, "title" | "steps">; onClose(): void }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [missing, setMissing] = useState(false);
  const [arrived, setArrived] = useState(false);
  const element = useRef<HTMLElement | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const step = tour.steps[index];
  const last = index === tour.steps.length - 1;

  const next = useCallback(() => {
    if (last) onClose();
    else setIndex((i) => i + 1);
  }, [last, onClose]);
  const back = () => setIndex((i) => Math.max(0, i - 1));

  // Find this step's control, and keep following it: it moves when the page
  // scrolls, a sheet slides in, or the window is resized.
  useEffect(() => {
    element.current = null;
    setBox(null);
    setMissing(false);
    setArrived(false);
    // "Open a store" when one is open already: nothing to do.
    if (step.unless?.test(window.location.pathname.replace(/\/+$/, ''))) {
      setIndex((i) => Math.min(i + 1, tour.steps.length - 1));
      return;
    }
    const started = Date.now();
    const canSkip = tour.steps.indexOf(step) < tour.steps.length - 1;
    let scrolled = false;
    let last: Box | null = null;

    const tick = () => {
      const found = findTarget(step.target);
      if (found !== element.current) {
        element.current = found;
        scrolled = false;
      }
      if (found) {
        if (!scrolled) {
          found.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
          scrolled = true;
        }
        const r = found.getBoundingClientRect();
        const now = { left: r.left, top: r.top, width: r.width, height: r.height };
        if (!sameBox(now, last)) {
          last = now;
          setBox(now);
        }
        setMissing(false);
      } else {
        if (last) {
          last = null;
          setBox(null);
        }
        const waited = Date.now() - started;
        if (step.optional && canSkip && waited > OPTIONAL_GRACE_MS) {
          window.clearInterval(timer);
          setIndex((i) => i + 1);
          return;
        }
        setMissing(waited > 600);
      }
    };
    // Ten looks a second: the cursor and the spotlight glide (CSS) between them.
    const timer = window.setInterval(tick, 100);
    tick();
    return () => window.clearInterval(timer);
  }, [step, tour.steps]);

  // The cursor's trip there takes about a second; a do step's pulse starts
  // once it has arrived.
  useEffect(() => {
    if (!box) return;
    const timer = window.setTimeout(() => setArrived(true), reducedMotion() ? 0 : 950);
    return () => window.clearTimeout(timer);
    // Only a new target restarts the trip, not the target moving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!box, index]);

  // A do step waits for the reader to click the control.
  useEffect(() => {
    if (step.kind !== 'do') return;
    const onClick = (event: MouseEvent) => {
      const target = element.current;
      if (target && event.target instanceof Node && target.contains(event.target)) {
        window.setTimeout(next, 250);
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [step, next]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useLayoutEffect(() => {
    primary.current?.focus({ preventScroll: true });
  }, []);

  const showMe = () => {
    const target = element.current;
    if (!target) return;
    // The click is the reader's would-be click: the do step's own listener
    // sees it and moves on. A list's is its first entry (not its "Add" card).
    const clickable = target.matches('button, a[href], [role="tab"], [role="switch"]')
      ? target
      : Array.from(target.querySelectorAll<HTMLElement>('button, a[href]')).find(
          (el) => !/^\W*(new|add)\b/i.test((el.textContent ?? '').trim()),
        );
    clickable?.click();
  };

  // Where the cursor goes: into a field, a little in from its left edge;
  // anything else, its middle.
  const isField = step.target.kind === 'field';
  const point = box
    ? {
        x: isField ? box.left + Math.min(48, box.width / 2) : box.left + box.width / 2,
        y: isField ? box.top + box.height * 0.68 : box.top + box.height / 2,
      }
    : null;

  // The card: beside the control when there's room, else below or above it.
  const CARD_W = 320;
  const pad = 16;
  let card: CSSProperties = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
  if (box) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (box.left + box.width + 24 + CARD_W < vw - pad) {
      card = { left: box.left + box.width + 24, top: Math.min(Math.max(box.top - 8, pad), vh - 260) };
    } else if (box.left - 24 - CARD_W > pad) {
      card = { left: box.left - 24 - CARD_W, top: Math.min(Math.max(box.top - 8, pad), vh - 260) };
    } else {
      const below = box.top + box.height + 16;
      const left = Math.min(Math.max(box.left, pad), vw - CARD_W - pad);
      card = below + 240 < vh ? { left, top: below } : { left, top: Math.max(pad, box.top - 16 - 240) };
    }
  }

  return createPortal(
    <div className="how-to" data-how-to="">
      {box ? (
        <div
          className="how-to-spotlight"
          style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 }}
          aria-hidden="true"
        />
      ) : (
        <div className="how-to-dim" aria-hidden="true" />
      )}

      {point && (
        <span className="how-to-cursor" style={{ left: point.x, top: point.y }} aria-hidden="true">
          {step.kind === 'do' && arrived && <span className="how-to-pulse" />}
          <svg viewBox="0 0 24 24" width="28" height="28">
            <path d="M5 3l14 8-6.2 1.6L10 19z" />
          </svg>
        </span>
      )}

      <div className="how-to-card" style={card} role="dialog" aria-modal="false" aria-labelledby="how-to-title">
        <div className="how-to-card-head">
          <span>
            {tour.title} · {index + 1} / {tour.steps.length}
          </span>
          <button type="button" className="how-to-close" aria-label="Close the guide" onClick={onClose}>
            ×
          </button>
        </div>
        <div aria-live="polite">
          <h2 id="how-to-title">{step.title}</h2>
          <p>{step.body}</p>
          {missing && (
            <p className="how-to-missing">
              {index > 0
                ? 'Waiting for it to appear: finish the step before, or close what is in the way.'
                : 'It is not on this screen. Open the page this guide is for, then try again.'}
            </p>
          )}
        </div>
        <div className="how-to-progress" aria-hidden="true">
          {tour.steps.map((s, i) => (
            <span key={s.title + i} className={i === index ? 'is-current' : i < index ? 'is-done' : undefined} />
          ))}
        </div>
        <div className="how-to-actions">
          <button type="button" className="how-to-quiet" onClick={back} disabled={index === 0}>
            Back
          </button>
          {step.kind === 'do' ? (
            <button ref={primary} type="button" className="how-to-primary" onClick={showMe} disabled={!box}>
              Show me
            </button>
          ) : (
            <button ref={primary} type="button" className="how-to-primary" onClick={next}>
              {last ? 'Done' : 'Next'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
