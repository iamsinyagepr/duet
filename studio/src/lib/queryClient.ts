import { MutationCache, QueryClient } from '@tanstack/react-query';

import { ApiError } from '../api/client';
import { toast } from './toast';

/**
 * Every mutation in the app reports to the snackbar from here, rather than
 * each call site wiring its own loading/success/error UI.
 *
 * **The loading toast is delayed, not immediate.** Most mutations resolve
 * in well under a second, and a bubble that flashes on and off for every
 * click is worse than no bubble at all. Past this delay it's exactly the
 * case worth telling somebody about — a stalled connection, a slow tenant
 * container — so the toast appears and is then resolved by whichever of
 * `onSuccess`/`onError` fires, in place, rather than stacking a second one.
 * A mutation that settles before the delay elapses never shows anything: the
 * screen's own state change (a list refreshing, a modal closing) is already
 * the feedback for the common, healthy-network case.
 */
const LOADING_DELAY_MS = 400;
const pendingTimers = new Map<number, ReturnType<typeof setTimeout>>();
const activeToasts = new Map<number, number>();

function clearPending(mutationId: number) {
  const timer = pendingTimers.get(mutationId);
  if (timer !== undefined) {
    clearTimeout(timer);
    pendingTimers.delete(mutationId);
  }
}

export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onMutate: (_variables, mutation) => {
      // A screen that shows its own outcome (sign-in, two-factor) asks for
      // no toast with meta: { silent: true }.
      if (mutation.meta?.silent) return;
      const { mutationId } = mutation;
      pendingTimers.set(
        mutationId,
        setTimeout(() => {
          pendingTimers.delete(mutationId);
          activeToasts.set(mutationId, toast.loading('Working…'));
        }, LOADING_DELAY_MS),
      );
    },
    onSuccess: (_data, _variables, _context, mutation) => {
      clearPending(mutation.mutationId);
      const toastId = activeToasts.get(mutation.mutationId);
      activeToasts.delete(mutation.mutationId);
      if (toastId !== undefined) toast.success('Done', toastId);
    },
    onError: (error, _variables, _context, mutation) => {
      clearPending(mutation.mutationId);
      const toastId = activeToasts.get(mutation.mutationId);
      activeToasts.delete(mutation.mutationId);

      // Field-level errors already land beside the field that's wrong
      // (`hint` on a `Field`, or similar) — a second, generic bubble
      // repeating the same complaint would only be noise.
      if (error instanceof ApiError && error.fields) {
        if (toastId !== undefined) toast.dismiss(toastId);
        return;
      }

      const message =
        error instanceof ApiError ? error.message : 'Something went wrong.';
      toast.error(message, toastId);
    },
  }),
  defaultOptions: {
    queries: {
      // Provisioning is the only thing here that changes on its own, and it
      // polls explicitly. Everything else is a page load.
      staleTime: 30_000,
      retry: 1,
    },
  },
});
