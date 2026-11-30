/**
 * Usage over time: the four hosting resources a backend uses, by day, per
 * backend, with what each cost.
 *
 * **Measured, not modelled:** the figures are Railway's, pulled hourly by
 * upskale-backend and stored one row per UTC day
 * (`GET /v1/businesses/{id}/usage/daily`), so a day is the finest bucket
 * there is. Costs come priced from the server, at Railway's price plus the
 * business's markup, in its currency — the same pricing its invoices use,
 * rounded per day here rather than once a month, so an estimate.
 *
 * Money is integer cents.
 */

export type UsageMetric = 'running' | 'memory' | 'stored' | 'sent';

export interface UsageResource {
  key: UsageMetric;
  /** The name billing uses (hostingPricing's HOSTING_RESOURCES). */
  name: string;
  /** What one unit is, as the tiles and chart say it. */
  unit: string;
  /** Averaged over the period (cores, GB in memory, GB stored) or summed (GB sent). */
  kind: 'average' | 'total';
}

export const USAGE_RESOURCES: UsageResource[] = [
  { key: 'running', name: 'App running', unit: 'cores', kind: 'average' },
  { key: 'memory', name: 'Working memory', unit: 'GB', kind: 'average' },
  { key: 'stored', name: 'Saved data', unit: 'GB', kind: 'average' },
  { key: 'sent', name: 'Data sent to customers', unit: 'GB', kind: 'total' },
];

export type UsagePeriod = '7d' | '30d' | '90d';

export const USAGE_PERIODS: { id: UsagePeriod; label: string; buckets: number }[] = [
  { id: '7d', label: '7 days', buckets: 7 },
  { id: '30d', label: '30 days', buckets: 30 },
  { id: '90d', label: '90 days', buckets: 90 },
];

/** One day for one backend. */
export interface UsagePoint {
  /** The day's start, ISO, UTC midnight. */
  at: string;
  instanceId: string;
  running: number;
  memory: number;
  stored: number;
  sent: number;
  /** What each resource cost that day, in cents; absent when it can't be priced. */
  cost?: Record<UsageMetric, number>;
}

/** A day as the API sends it. */
export interface UsageDay {
  instance_id: string;
  date: string;
  values: Record<UsageMetric, number>;
  cost_cents?: Record<UsageMetric, number>;
}

const DAY = 86_400_000;

/** A UTC day as YYYY-MM-DD. */
export const dayKey = (at: Date) => at.toISOString().slice(0, 10);

/** The UTC days of a period ending today, oldest first; [offset] periods back for a comparison. */
export function daysOf(period: UsagePeriod, now: Date, offset = 0): string[] {
  const spec = USAGE_PERIODS.find((item) => item.id === period)!;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const last = today - offset * spec.buckets * DAY;
  return Array.from({ length: spec.buckets }, (_, index) => dayKey(new Date(last - (spec.buckets - 1 - index) * DAY)));
}

/**
 * The points for these backends over these days, a zero for every day
 * nothing was measured — a backend that didn't exist yet, or a day before
 * metering began — so every line has a value for every day.
 */
export function pointsFrom(rows: UsageDay[], instanceIds: string[], days: string[]): UsagePoint[] {
  const found = new Map(rows.map((row) => [row.instance_id + ' ' + row.date, row]));
  return instanceIds.flatMap((instanceId) =>
    days.map((date) => {
      const row = found.get(instanceId + ' ' + date);
      return {
        at: date + 'T00:00:00.000Z',
        instanceId,
        running: row?.values.running ?? 0,
        memory: row?.values.memory ?? 0,
        stored: row?.values.stored ?? 0,
        sent: row?.values.sent ?? 0,
        cost: row ? row.cost_cents : { running: 0, memory: 0, stored: 0, sent: 0 },
      };
    }),
  );
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** The chart's line: one value per bucket, summed across the backends shown. */
export function series(points: UsagePoint[], metric: UsageMetric): { at: string; value: number }[] {
  const byBucket = new Map<string, number>();
  for (const point of points) byBucket.set(point.at, (byBucket.get(point.at) ?? 0) + point[metric]);
  return [...byBucket.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([at, value]) => ({ at, value: round(value, 3) }));
}

/** A resource's figure for the whole period: its average across the buckets, or (sent) its total. */
export function periodValue(points: UsagePoint[], metric: UsageMetric): number {
  const line = series(points, metric);
  if (!line.length) return 0;
  const resource = USAGE_RESOURCES.find((item) => item.key === metric)!;
  const sum = line.reduce((total, point) => total + point.value, 0);
  return round(resource.kind === 'total' ? sum : sum / line.length, 3);
}

/** What a resource cost over these points, in cents; null when any day couldn't be priced. */
export function costCents(points: UsagePoint[], metric: UsageMetric): number | null {
  let cents = 0;
  for (const point of points) {
    if (!point.cost) return null;
    cents += point.cost[metric];
  }
  return cents;
}

/** Each backend's share of a resource over the period, largest first. */
export function byBackend(points: UsagePoint[], metric: UsageMetric): { instanceId: string; value: number }[] {
  const ids = [...new Set(points.map((point) => point.instanceId))];
  return ids
    .map((instanceId) => ({ instanceId, value: periodValue(points.filter((point) => point.instanceId === instanceId), metric) }))
    .sort((a, b) => b.value - a.value);
}

/** Change from [before] to [now], as a fraction; null when there's nothing to compare with. */
export function usageChange(now: number, before: number): number | null {
  if (!before) return null;
  return (now - before) / before;
}
