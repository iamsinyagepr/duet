/**
 * A tiny store for the notification snackbar, kept the same shape as
 * `lib/theme.ts`: plain module state, a `watch*` subscribe function that
 * returns its own unsubscribe, and no dependency on anything React.
 *
 * **Why a module singleton instead of context.** The thing driving this is
 * `main.tsx`'s global `MutationCache` callbacks, which run outside any
 * component and fire for every mutation in the app — routing that through
 * context would mean threading a provider above the query client instead of
 * simply calling a function.
 */

export type ToastKind = 'loading' | 'success' | 'error';

export interface ToastRecord {
  id: number;
  kind: ToastKind;
  message: string;
}

let toasts: ToastRecord[] = [];
let nextId = 1;

const listeners = new Set<(toasts: ToastRecord[]) => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function notify() {
  for (const listener of listeners) listener(toasts);
}

function clearTimer(id: number) {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

function scheduleDismiss(id: number, ms: number) {
  clearTimer(id);
  timers.set(
    id,
    setTimeout(() => dismissToast(id), ms),
  );
}

/**
 * Create a toast, or turn an existing one into this kind/message.
 *
 * The update path is what lets a loading toast resolve in place — same
 * bubble, same position in the stack — rather than vanishing and being
 * replaced by a new one a pixel-shift away.
 */
function upsert(id: number | undefined, kind: ToastKind, message: string): number {
  const existing = id !== undefined && toasts.some((t) => t.id === id);
  const toastId = existing ? (id as number) : nextId++;
  toasts = existing
    ? toasts.map((t) => (t.id === toastId ? { id: toastId, kind, message } : t))
    : [...toasts, { id: toastId, kind, message }];
  notify();
  return toastId;
}

export function dismissToast(id: number) {
  clearTimer(id);
  toasts = toasts.filter((t) => t.id !== id);
  notify();
}

/**
 * Loading / success / error, for anything that goes over the network.
 *
 * **Loading has no fixed lifetime** — it sits until something resolves it.
 * Pass the id `loading()` returns into `success`/`error` and that same
 * bubble turns into the result rather than stacking a second one; called with
 * no id, `success`/`error` stand on their own.
 */
export const toast = {
  loading(message: string): number {
    return upsert(undefined, 'loading', message);
  },

  success(message: string, id?: number): number {
    const toastId = upsert(id, 'success', message);
    scheduleDismiss(toastId, 2200);
    return toastId;
  },

  error(message: string, id?: number): number {
    const toastId = upsert(id, 'error', message);
    scheduleDismiss(toastId, 6000);
    return toastId;
  },

  dismiss: dismissToast,
};

/** Follow the stack. Returns the unsubscribe, so it drops into a `useEffect`. */
export function watchToasts(onChange: (toasts: ToastRecord[]) => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function currentToasts(): ToastRecord[] {
  return toasts;
}
