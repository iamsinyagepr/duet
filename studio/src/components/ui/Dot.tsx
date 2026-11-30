

/**
 * A live state, which is the accent's other job.
 *
 * `tone` is not decoration: green-ish teal for working, steel for waiting, red
 * for stopped. A reader should be able to tell those apart without the label,
 * because on a dashboard the label is the thing they stop reading first.
 */
export function Dot({ tone }: { tone: 'live' | 'waiting' | 'stopped' }) {
  const color = {
    live: 'bg-accent',
    waiting: 'bg-steel',
    stopped: 'bg-danger',
  }[tone];

  return (
    <span
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${color}`}
      aria-hidden="true"
    />
  );
}
