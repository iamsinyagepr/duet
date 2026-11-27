// Each file's saves, one at a time and in order. An edit shows here at
// once; its save waits for the file's save before it (each is made on the
// text that one saved, as flux dev checks), and edits made meanwhile go
// together, as the newest text, in the next save: a slider dragged or quick
// typing saves a few times, not once a step.

type Save = (documentId: string, source: string, before: string) => Promise<void>;

interface Lane {
  /** The text on disk: the last saved, or what the first edit was made on. */
  confirmed: string;
  /** Being saved now. */
  sending?: string;
  /** Waiting for it: the newest text edited here. */
  next?: string;
  waiters: Array<{ resolve: () => void; reject: (problem: unknown) => void }>;
}

export interface SaveQueue {
  /** Saves documentId's new text, made on `before` (the text shown here). Resolves once it, or newer text, is on disk. */
  enqueue(documentId: string, source: string, before: string): Promise<void>;
  /** The newest text not yet on disk, or undefined: a refresh from disk mustn't replace it. */
  unsaved(documentId: string): string | undefined;
}

export function createSaveQueue(save: Save): SaveQueue {
  const lanes = new Map<string, Lane>();

  const pump = (documentId: string) => {
    const lane = lanes.get(documentId);
    if (!lane || lane.sending !== undefined || lane.next === undefined) return;
    const target = lane.next;
    const waiters = lane.waiters;
    lane.next = undefined;
    lane.waiters = [];
    lane.sending = target;
    save(documentId, target, lane.confirmed).then(
      () => {
        lane.confirmed = target;
        lane.sending = undefined;
        waiters.forEach((waiter) => waiter.resolve());
        if (lane.next !== undefined) pump(documentId);
        else lanes.delete(documentId);
      },
      (problem) => {
        // What was queued after it was made on text that never landed.
        const all = [...waiters, ...lane.waiters];
        lanes.delete(documentId);
        all.forEach((waiter) => waiter.reject(problem));
      },
    );
  };

  return {
    enqueue(documentId, source, before) {
      let lane = lanes.get(documentId);
      if (!lane) {
        lane = { confirmed: before, waiters: [] };
        lanes.set(documentId, lane);
      }
      lane.next = source;
      const queued = new Promise<void>((resolve, reject) => lane!.waiters.push({ resolve, reject }));
      pump(documentId);
      return queued;
    },
    unsaved(documentId) {
      const lane = lanes.get(documentId);
      return lane ? (lane.next ?? lane.sending) : undefined;
    },
  };
}
