/** A close waiting for the next tick, per project (StrictMode remounts; see below). */
export const pendingClose = new Map<string, number>();
