import { queryOptions } from '@tanstack/react-query';

import { tenantApi } from './tenant';
import type { TenantTarget } from './tenant';
import type { Order, Page, Store } from './tenant-types';

/**
 * The admin dashboard's reads, one per section.
 *
 * **Every key starts with the instance id.** Two shops on one account are two
 * separate servers with their own stores, staff and orders; a key of
 * `['stores']` would show the first instance's list inside the second one for
 * as long as the cache lasted, which is the kind of bug somebody only notices
 * after acting on it.
 */
const key = (target: TenantTarget, ...rest: (string | undefined)[]) =>
  ['tenant', target.id, ...rest.filter(Boolean)] as const;

/** Whether this credential opens anything here. Never retried: a 401 is an answer. */
export const rolesQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'roles'),
    queryFn: () => tenantApi(target).roles(),
    retry: false,
    staleTime: 5 * 60_000,
  });

/** The shop's order figures; [query] narrows them ("?from=…&store_id=…", see lib/overview). */
export const statsQuery = (target: TenantTarget, query = '') =>
  queryOptions({
    queryKey: key(target, 'stats', query || undefined),
    queryFn: () => tenantApi(target).stats(query),
  });

/** Which stock is being used up: GET /admin/stock/usage. */
export const stockUsageQuery = (target: TenantTarget, query = '') =>
  queryOptions({
    queryKey: key(target, 'stock-usage', query || undefined),
    queryFn: () => tenantApi(target).stockUsage(query),
  });

export const storesQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'stores'),
    // Every store, not the first page: /admin/stores pages at 20, and the
    // list, map and every store picker need them all.
    queryFn: async (): Promise<Page<Store>> => ({ data: await tenantApi(target).allStores(), next_cursor: null }),
  });

/** One store's own record — the editor page's own fetch, independent of
 * whether the list page has loaded. */
export const storeQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'store', storeId),
    queryFn: () => tenantApi(target).store(storeId),
    enabled: Boolean(storeId),
  });

/** The business's Yoco account (admin only). */
export const yocoQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'yoco'),
    queryFn: () => tenantApi(target).yoco(),
  });

/** The business's iKhokha account (admin only). */
export const ikhokhaQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'ikhokha'),
    queryFn: () => tenantApi(target).ikhokha(),
  });

/** Which provider "Pay online" goes through (admin only). */
export const onlineProviderQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'online-provider'),
    queryFn: () => tenantApi(target).onlineProvider(),
  });

/** The business's PayFast account (admin only). */
export const payfastQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'payfast'),
    queryFn: () => tenantApi(target).payfast(),
  });

/** Pickup, delivery and default delivery pricing for the whole instance (admin only). */
export const instanceSettingsQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'instance-settings'),
    queryFn: () => tenantApi(target).instanceSettings(),
  });

/** Charges on every store's orders: the business's own and Upskale's (admin only). */
export const instanceChargesQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'instance-charges'),
    queryFn: () => tenantApi(target).instanceCharges(),
  });

/** A store's trading hours: its own, the business's, and which it uses. */
export const tradingHoursQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'store', storeId, 'trading-hours'),
    queryFn: () => tenantApi(target).tradingHours(storeId),
    // An older server has no such route: the editor falls back to the browser.
    retry: false,
  });

/** A country's public holidays in a year: they don't change, so asked once. */
export const publicHolidaysQuery = (target: TenantTarget, country: string, year: number) =>
  queryOptions({
    queryKey: key(target, 'public-holidays', country, String(year)),
    queryFn: () => tenantApi(target).publicHolidays(country, year),
    staleTime: Infinity,
    retry: false,
  });

export const terminalsQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'store', storeId, 'terminals'),
    queryFn: () => tenantApi(target).terminals(storeId),
    enabled: Boolean(storeId),
  });

export const deliveryPresetsQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'store', storeId, 'delivery-presets'),
    queryFn: () => tenantApi(target).deliveryPresets(storeId),
    enabled: Boolean(storeId),
  });

export const customChargesQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'store', storeId, 'custom-charges'),
    queryFn: () => tenantApi(target).customCharges(storeId),
    enabled: Boolean(storeId),
  });

export const brandsQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'brands'),
    queryFn: () => tenantApi(target).brands(),
  });

export const brandQuery = (target: TenantTarget, brandId: string) =>
  queryOptions({
    queryKey: key(target, 'brand', brandId),
    queryFn: () => tenantApi(target).brand(brandId),
    enabled: Boolean(brandId),
  });

/**
 * Who this order was offered to, and what they said.
 *
 * Only fetched when a row is opened — an order list of forty would otherwise be
 * forty requests for a panel nobody has looked at.
 */
/** One order with its lines (GET /orders/{id}): what was bought, as it was bought. */
export const orderQuery = (target: TenantTarget, orderId: string) =>
  queryOptions({
    queryKey: key(target, 'order', orderId),
    queryFn: () => tenantApi(target).order(orderId),
    enabled: Boolean(orderId),
  });

export const orderAssignmentsQuery = (target: TenantTarget, orderId: string) =>
  queryOptions({
    queryKey: key(target, 'order', orderId, 'assignments'),
    queryFn: () => tenantApi(target).orderAssignments(orderId),
    enabled: Boolean(orderId),
  });

/**
 * A brand's whole menu in one read.
 *
 * One request rather than one per section: the editor stitches products to
 * categories and option groups to products by id, and it can only do that with
 * the whole set in hand.
 */
export const brandMenuQuery = (target: TenantTarget, brandId: string) =>
  queryOptions({
    queryKey: key(target, 'menu', brandId),
    queryFn: () => tenantApi(target).brandMenu(brandId),
    enabled: Boolean(brandId),
  });

/** Whether the brand's own edits have reached the stores already carrying it — the "unsynced changes" indicator. */
export const brandSyncStatusQuery = (target: TenantTarget, brandId: string) =>
  queryOptions({
    queryKey: key(target, 'menu', brandId, 'sync'),
    queryFn: () => tenantApi(target).brandSyncStatus(brandId),
    enabled: Boolean(brandId),
  });

/** A brand's own stock template. */
export const brandIngredientsQuery = (target: TenantTarget, brandId: string) =>
  queryOptions({
    queryKey: key(target, 'ingredients', 'brand', brandId),
    queryFn: () => tenantApi(target).brandIngredients(brandId),
    enabled: Boolean(brandId),
  });

/** A store's own stock — real counts, not the brand template above. */
export const ingredientsQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'ingredients', 'store', storeId),
    queryFn: () => tenantApi(target).ingredients(storeId),
    enabled: Boolean(storeId),
  });

/** One ingredient's movement history — fetched on demand, when its History
 *  modal opens, rather than alongside the list every other row pays for. */
export const stockMovementsQuery = (target: TenantTarget, ingredientId: string) =>
  queryOptions({
    queryKey: key(target, 'ingredient', ingredientId, 'movements'),
    queryFn: () => tenantApi(target).stockMovements(ingredientId),
    enabled: Boolean(ingredientId),
  });

/** A store's own nested menu — real product/addon ids, not a brand's. Used
 *  by the stock tab's "what uses this" picker so linking an ingredient
 *  needs no product browser of its own. */
export const storeMenuQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'store', storeId, 'menu'),
    queryFn: () => tenantApi(target).storeMenu(storeId),
    enabled: Boolean(storeId),
  });

/** One brand item's recipe — fetched only when its editor is open. */
export const brandProductRecipeQuery = (
  target: TenantTarget,
  brandId: string,
  productId: string,
) =>
  queryOptions({
    queryKey: key(target, 'menu', brandId, 'product', productId, 'recipe'),
    queryFn: () => tenantApi(target).brandProductRecipe(brandId, productId),
    enabled: Boolean(productId),
  });

/** One brand option's recipe — fetched only when its editor is open. */
export const brandAddonRecipeQuery = (
  target: TenantTarget,
  brandId: string,
  addonId: string,
) =>
  queryOptions({
    queryKey: key(target, 'menu', brandId, 'addon', addonId, 'recipe'),
    queryFn: () => tenantApi(target).brandAddonRecipe(brandId, addonId),
    enabled: Boolean(addonId),
  });

/** The options inside one group — fetched only when a group is opened. */
export const brandGroupAddonsQuery = (
  target: TenantTarget,
  brandId: string,
  groupId: string,
) =>
  queryOptions({
    queryKey: key(target, 'menu', brandId, 'group', groupId),
    queryFn: () => tenantApi(target).brandGroupAddons(brandId, groupId),
    enabled: Boolean(groupId),
  });

export const staffQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'staff'),
    queryFn: () => tenantApi(target).allStaff(),
  });

export const driversQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'drivers'),
    queryFn: () => tenantApi(target).drivers(),
  });

/** Every hanging till, across every store — the superuser rescue list. */
export const openShiftsQuery = (target: TenantTarget) =>
  queryOptions({
    queryKey: key(target, 'shifts', 'open'),
    queryFn: () => tenantApi(target).openShifts(),
  });

/** One store's shift history, newest first. */
export const shiftsQuery = (target: TenantTarget, storeId: string) =>
  queryOptions({
    queryKey: key(target, 'shifts', 'store', storeId),
    queryFn: () => tenantApi(target).listShifts(storeId),
    enabled: Boolean(storeId),
  });

/** One shift's full handover — takings, items sold, stock used. */
export const shiftSummaryQuery = (target: TenantTarget, shiftId: string) =>
  queryOptions({
    queryKey: key(target, 'shift', shiftId),
    queryFn: () => tenantApi(target).shiftSummary(shiftId),
    enabled: Boolean(shiftId),
  });

/**
 * Orders, filtered.
 *
 * The query string is part of the key rather than a filter applied after the
 * fetch: the server does the filtering, so two different filters are two
 * different answers and caching them as one would show a stale list under a
 * newly chosen status.
 */
export const ordersQuery = (target: TenantTarget, search: string) =>
  queryOptions({
    queryKey: key(target, 'orders', search),
    queryFn: () => tenantApi(target).orders(search),
  });

/**
 * Every order matching [search] (a day's worth, for the Overview's hourly
 * line), following the cursor 100 at a time. Capped at [maxPages] pages: past
 * that, the hours are drawn from what was fetched, and `capped` says so.
 */
export const allOrdersQuery = (target: TenantTarget, search: string, maxPages = 10) =>
  queryOptions({
    queryKey: key(target, 'orders-all', search),
    queryFn: async () => {
      const orders: Order[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < maxPages; page++) {
        const joiner = search ? '&' : '?';
        const result = await tenantApi(target).orders(
          search + joiner + 'limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
        );
        orders.push(...result.data);
        cursor = result.next_cursor;
        if (!cursor) return { orders, capped: false };
      }
      return { orders, capped: true };
    },
  });

/** Everything cached for one instance — what a sign-out has to forget. */
export const tenantScope = (target: TenantTarget) => ['tenant', target.id];
