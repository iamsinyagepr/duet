import { useQuery } from "@tanstack/react-query";
import type { Membership } from "../../../api/types";
import { STUDIO_NAV } from "../../constants/shell/index";
import { instanceQuery } from "../../../api/queries";
import { tenantSession } from "../../../api/tenant";
import { storesQuery, brandsQuery } from "../../../api/tenant-queries";
import { EDITION, STUDIO_ELSEWHERE } from '../../../platform/edition';

/**
 * A section's own pages: each store, or each brand, of the open instance. Read
 * with the instance's own sign-in, from the same cache its pages use, so
 * nothing is fetched twice; empty until there's something to list.
 */
export function useSubPages(kind: 'stores' | 'franchises', instanceId: string): { id: string; name: string }[] {
  const instance = useQuery(instanceQuery(instanceId)).data;
  const target = { id: instanceId, url: instance?.url ?? '' };
  const signedIn = Boolean(instance?.url && tenantSession.get(instanceId));
  const stores = useQuery({ ...storesQuery(target), enabled: signedIn && kind === 'stores' });
  const brands = useQuery({ ...brandsQuery(target), enabled: signedIn && kind === 'franchises' });
  return (kind === 'stores' ? stores.data?.data : brands.data?.data) ?? [];
}

/** One rail row, lit or not, wide or narrow. */
export function railLink(active: boolean, collapsed: boolean): string {
  const base = `flex items-center gap-3 rounded-lg text-sm transition-colors ${
    collapsed ? 'px-3 py-2 lg:justify-center lg:px-0' : 'px-3 py-2'
  }`;
  return active
    ? `${base} bg-surface font-semibold text-ink`
    : `${base} text-steel hover:bg-surface hover:text-ink`;
}

/**
 * Which sides of the product the rail shows. "business": only businesses on
 * a plan without Studio (Startup), so the business's pages go straight in the
 * rail. "studio": only a developer's workspace, so Studio's pages do. "both":
 * Enterprise (which has both), a mix, or nothing yet — the Business and
 * Studio buttons, as before.
 */
export type NavMode = 'both' | 'business' | 'studio';

export function navMode(memberships: Membership[]): NavMode {
  // Each app is one side: the console the business (Studio is a link out), Studio's app Studio.
  if (EDITION === 'studio') return 'studio';
  if (STUDIO_ELSEWHERE) return 'business';
  // Studio is on every plan: a business has both, a developer's workspace Studio only.
  const studio = memberships.length > 0;
  const business = memberships.some((m) => m.business.kind !== 'developer');
  if (business && !studio) return 'business';
  if (studio && !business) return 'studio';
  return 'both';
}

const STUDIO_BUSINESS_KEY = 'upskale.studioBusiness';

/** Remembers the business last opened in the console: the one Studio edits. */
export function rememberStudioBusiness(slug: string) {
  try {
    localStorage.setItem(STUDIO_BUSINESS_KEY, slug);
  } catch {
    // Without storage, Studio picks by role instead.
  }
}

/**
 * The business whose app Studio edits, for an account in several: the one
 * last opened in the console, else one it owns, else one it runs on
 * Enterprise, else any (never a developer's workspace).
 */
export function studioBusiness(memberships: Membership[]) {
  const businesses = memberships.filter((m) => m.business.kind !== 'developer');
  let last: string | null = null;
  try {
    last = localStorage.getItem(STUDIO_BUSINESS_KEY);
  } catch {
    last = null;
  }
  return (
    businesses.find((m) => m.business.slug === last) ??
    businesses.find((m) => m.role === 'owner') ??
    businesses.find((m) => m.business.plan === 'negotiated') ??
    businesses[0]
  )?.business;
}

/**
 * The business a Studio release goes to, for an account without a developer
 * workspace: its own storefront's builds. A developer's projects release
 * from their workspace instead (undefined). Studio itself, every project,
 * is open to every account.
 */
export function studioReleaseBusiness(memberships: Membership[]) {
  if (memberships.some((m) => m.business.plan === 'developer')) return undefined;
  return studioBusiness(memberships);
}

/** Studio's pages in the rail. */
export function studioNav() {
  return STUDIO_NAV;
}

/** The editor's way out: back to the projects. */
export function useEditorBack(): { label: string } {
  return { label: 'Back to projects' };
}
