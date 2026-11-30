import type { Instance, InstanceState, ProvisioningEvent } from '../api/types';

/**
 * What the provisioning states mean, in the words of somebody waiting rather
 * than the words of the worker doing it. `creating_database` is our concern;
 * "Building your database" is theirs.
 */
export const STATES: Record<
  InstanceState,
  { label: string; tone: 'live' | 'waiting' | 'stopped'; blurb: string }
> = {
  requested: {
    label: 'Queued',
    tone: 'waiting',
    blurb: 'Waiting for a worker to pick it up.',
  },
  creating_project: {
    label: 'Setting up',
    tone: 'waiting',
    blurb: 'Claiming somewhere to put it.',
  },
  creating_database: {
    label: 'Building your database',
    tone: 'waiting',
    blurb: 'A Postgres of its own, shared with nobody.',
  },
  deploying: {
    label: 'Starting your backend',
    tone: 'waiting',
    blurb: 'The API is being deployed and given an address.',
  },
  migrating: {
    label: 'Preparing the schema',
    tone: 'waiting',
    // Said out loud because this state can sit for a minute and look stuck:
    // the instance migrates itself on first boot and we are only watching.
    blurb: 'Your backend is setting up its own tables. This is the slow one.',
  },
  ready: {
    label: 'Ready',
    tone: 'live',
    blurb: 'Answering. Point the manager app at the address below.',
  },
  failed: {
    label: 'Stopped',
    tone: 'stopped',
    blurb: 'It stopped part-way. The reason is kept, and it can be retried.',
  },
};

/** Anything not settled is still moving, and worth watching. */
export function moving(instance: Instance): boolean {
  return instance.state !== 'ready' && instance.state !== 'failed';
}

/** How often to ask again while something is moving. */
export const WATCH_MS = 3000;

/**
 * The four things that have to happen, in order.
 *
 * Fewer than there are states, on purpose: `deploying` and `migrating` are one
 * wait from where a person is standing, and splitting them on screen would show
 * a step advance while nothing they care about had changed.
 *
 * `event` is the step name the server logs for each, which is how a stopped
 * instance can still say how far it got — the state column only remembers that
 * it failed.
 */
export const TASKS = [
  { label: 'Creating the project', event: 'find_project' },
  { label: 'Building the database', event: 'create_database' },
  { label: 'Starting the backend', event: 'deploy' },
  { label: 'Preparing the schema', event: null },
] as const;

const ORDER: InstanceState[] = [
  'requested',
  'creating_project',
  'creating_database',
  'deploying',
  'migrating',
  'ready',
];

/**
 * How many of those tasks are finished.
 *
 * A state names the last step that COMPLETED, so its index into ORDER is the
 * count — except for `failed`, which overwrote whatever it was doing. There the
 * trail is the only record, and a task is done when its step logged a success.
 */
export function tasksDone(
  instance: Instance,
  events: ProvisioningEvent[] = [],
): number {
  if (instance.state === 'failed') {
    const succeeded = new Set(
      events.filter((e) => e.outcome === 'succeeded').map((e) => e.step),
    );

    let done = 0;
    for (const task of TASKS) {
      if (!task.event || !succeeded.has(task.event)) break;
      done += 1;
    }
    return done;
  }

  // `migrating` and `deploying` are the same wait; neither has finished it.
  if (instance.state === 'migrating') return 3;
  return Math.max(ORDER.indexOf(instance.state), 0);
}

/**
 * A hostname-safe reference, mirroring `slugs.Make` on the server.
 *
 * Shown while somebody types, so the name they choose is not quietly turned
 * into something else. It is the instance's reference within the shop, not its
 * address — Railway hands out the address and does not build it from this.
 */
export function slugify(name: string): string {
  let out = '';
  let hyphen = true; // leading hyphens are dropped by starting true

  for (const ch of name.trim().toLowerCase()) {
    const keep = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9');
    if (keep) {
      out += ch;
      hyphen = false;
    } else if (!hyphen) {
      // Any run of spaces or punctuation collapses to a single hyphen.
      out += '-';
      hyphen = true;
    }
  }

  return out.replace(/^-+|-+$/g, '');
}

/** "4 minutes ago", for the timestamps a dashboard shows beside live things. */
export function ago(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';

  const units: [number, string][] = [
    [60, 'minute'],
    [60, 'hour'],
    [24, 'day'],
    [7, 'week'],
  ];

  let value = seconds;
  let unit = 'second';
  for (const [size, name] of units) {
    if (value < size) break;
    value = Math.round(value / size);
    unit = name;
  }

  return `${value} ${unit}${value === 1 ? '' : 's'} ago`;
}

/** The address without its scheme, which is the part anybody reads. */
export function bareUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
