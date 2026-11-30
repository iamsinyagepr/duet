import type { Tier } from '../api/types';

/**
 * What each tier includes, counted in stores.
 *
 * **Not instances.** An organisation gets exactly one instance regardless of
 * tier — it is a project, not a unit of scale, and Postgres does not get more
 * expensive because a group opens its fourth restaurant inside the one it
 * already has. What actually differs by tier is how many shops that instance
 * may hold and which roles the manager app unlocks for its staff.
 *
 * Kept here rather than imported from the pricing page: this is the number the
 * dashboard counts against, and it should be readable without loading a
 * marketing route.
 *
 * **Nothing here is enforced.** Billing is not switched on — see
 * UPSKALE_LABS.md — so this is what somebody is entitled to, not a wall that
 * stops them, and the dashboard says as much rather than implying a limit that
 * does not exist.
 */
export const TIERS: Record<Tier, { label: string; stores: number | null }> = {
  starter: { label: 'Starter', stores: 1 },
  growth: { label: 'Growth', stores: 10 },
  scale: { label: 'Scale', stores: null },
};
