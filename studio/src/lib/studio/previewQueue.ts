/**
 * Card previews take turns. Parsing and laying out a component is the
 * expensive part of a card, and a screenful of them arriving together froze
 * the page while all of them built at once. Each preview asks for a turn when
 * it comes into view; turns go one at a time, in idle time, the next one only
 * after the last has drawn.
 */
type Turn = () => void;

const waiting: Turn[] = [];
let busy = false;

const idle: (run: () => void) => void =
  typeof window !== "undefined" && "requestIdleCallback" in window
    ? (run) => window.requestIdleCallback(run, { timeout: 300 })
    : (run) => setTimeout(run, 16);

function next() {
  if (busy) return;
  const turn = waiting.shift();
  if (!turn) return;
  busy = true;
  idle(turn);
}

/** Wait for a turn; [start] runs when it comes. Returns a cancel for a preview that leaves first. */
export function requestPreviewTurn(start: Turn): () => void {
  waiting.push(start);
  next();
  return () => {
    const at = waiting.indexOf(start);
    if (at >= 0) waiting.splice(at, 1);
  };
}

/** The preview that had the turn has drawn (or gone): the next one may start. */
export function releasePreviewTurn() {
  busy = false;
  next();
}

/** For tests: how many previews are waiting. */
export function waitingPreviews(): number {
  return waiting.length;
}
