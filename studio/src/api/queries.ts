import { queryOptions } from '@tanstack/react-query';

import { api } from './client';
import { WATCH_MS, moving } from '../lib/instances';

/**
 * The dashboard's reads, defined once.
 *
 * They live together because two of them carry a polling rule, and a rule that
 * is retyped at each call site is a rule that eventually disagrees with itself
 * — one screen watching an instance every three seconds while another keeps
 * watching the same one long after it is ready.
 */

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: api.me,
  // Signed out is an answer, not a blip. Retrying a 401 only makes the
  // redirect to /login slower.
  retry: false,
});

export const healthQuery = queryOptions({
  queryKey: ['health'],
  queryFn: api.health,
  retry: false,
  // Whether this server holds a Railway token does not change while somebody
  // is looking at the page.
  staleTime: 5 * 60_000,
});

/**
 * **Poll only while something is moving.** Provisioning takes about a minute,
 * and a dashboard that keeps asking forever after everything is ready is one
 * that costs money to leave open on a counter.
 */
export const instancesQuery = (businessId: string) =>
  queryOptions({
    queryKey: ['instances', businessId],
    queryFn: () => api.instances(businessId),
    refetchInterval: (query) =>
      query.state.data?.some(moving) ? WATCH_MS : false,
  });

export const instanceQuery = (id: string) =>
  queryOptions({
    queryKey: ['instance', id],
    queryFn: () => api.instance(id),
    refetchInterval: (query) => {
      const instance = query.state.data;
      return instance && moving(instance) ? WATCH_MS : false;
    },
  });

export const instanceEventsQuery = (id: string) =>
  queryOptions({
    queryKey: ['instance', id, 'events'],
    queryFn: () => api.instanceEvents(id),
  });

/**
 * No default polling rule here — unlike instances, there's no local
 * "moving" signal on a device list. The Devices page overrides
 * `refetchInterval` itself, polling briefly only while it's watching a
 * freshly minted code for the moment it gets redeemed.
 */
export const pairedDevicesQuery = (instanceId: string) =>
  queryOptions({
    queryKey: ['instance', instanceId, 'devices'],
    queryFn: () => api.pairedDevices(instanceId),
  });

/** The instance's image folders. Under the media key, so invalidating the
 *  media refreshes their counts too. */
export const mediaFoldersQuery = (instanceId: string) =>
  queryOptions({
    queryKey: ['instance', instanceId, 'media', 'folders'],
    queryFn: () => api.listMediaFolders(instanceId),
  });

export const instanceMediaQuery = (instanceId: string) =>
  queryOptions({
    queryKey: ['instance', instanceId, 'media'],
    queryFn: () => api.listInstanceMedia(instanceId),
  });

/** Poll only while at least one is still building — same rule as instancesQuery. */
export const storefrontDeploymentsQuery = (instanceId: string) =>
  queryOptions({
    queryKey: ['instance', instanceId, 'storefronts'],
    queryFn: () => api.storefrontDeployments(instanceId),
    refetchInterval: (query) =>
      query.state.data?.some(
        (d) => d.state !== 'ready' && d.state !== 'failed',
      )
        ? WATCH_MS
        : false,
  });

export const storefrontDeploymentQuery = (id: string) =>
  queryOptions({
    queryKey: ['storefront', id],
    queryFn: () => api.storefrontDeployment(id),
    refetchInterval: (query) => {
      const d = query.state.data;
      if (!d) return false;
      // Also keep polling once ready but before its preview service has come
      // up — deployPreview is best-effort and asynchronous, so a freshly
      // ready storefront's preview_url can still be a few moments away.
      const stillMoving = d.state !== 'ready' && d.state !== 'failed';
      const waitingOnPreview = d.state === 'ready' && !d.preview_url;
      return stillMoving || waitingOnPreview ? WATCH_MS : false;
    },
  });

export const storefrontDeploymentEventsQuery = (id: string) =>
  queryOptions({
    queryKey: ['storefront', id, 'events'],
    queryFn: () => api.storefrontDeploymentEvents(id),
  });

/**
 * A business's storefront builds: watched every few seconds while one is
 * running (the API follows it on GitHub as it's read), then left alone.
 */
export const storefrontBuildsQuery = (businessId: string) =>
  queryOptions({
    queryKey: ['storefront-builds', businessId],
    queryFn: () => api.storefrontBuilds(businessId),
    refetchInterval: (query) =>
      query.state.data?.some((build) => build.status === 'queued' || build.status === 'building') ? 5_000 : false,
  });

export const businessBillingQuery = (businessId: string) =>
  queryOptions({
    queryKey: ['billing', businessId],
    queryFn: () => api.businessBilling(businessId),
  });

/**
 * After paying, an invoice is paid only once the API has confirmed it with
 * Paystack — straight away when the console asks it to verify, or when
 * Paystack's webhook lands: watch it until it is, for a minute at most.
 */
export const invoiceQuery = (id: string, awaitingPayment = false) =>
  queryOptions({
    queryKey: ['invoice', id],
    queryFn: () => api.invoice(id),
    refetchInterval: (query) =>
      awaitingPayment && query.state.data?.status === 'issued' && query.state.dataUpdateCount < 20
        ? 3_000
        : false,
  });

export const dailyUsageQuery = (businessId: string, from: string, to: string) =>
  queryOptions({
    queryKey: ['usage', businessId, from, to],
    queryFn: () => api.dailyUsage(businessId, from, to),
    // Pulled hourly on the server; asking more often finds nothing new.
    staleTime: 10 * 60_000,
  });
