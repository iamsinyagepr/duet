import { ApiError } from './errors';
import type {
    Assignment,
    Brand,
    BrandAddon,
    BrandAddonGroup,
    BrandCategory,
    BrandIngredient,
    BrandMenu,
    BrandProduct,
    BrandRecipeItem,
    BrandSyncStatus,
    CopyReport,
    CustomCharge,
    CustomChargeTier,
    DeliveryPreset,
    Driver,
    DriverSession,
    DriverStatus,
    Ingredient,
    InstanceCharge,
    InstanceChargeBody,
    InstanceSettings,
    CorsOrigins,
    InstanceSettingsPatch,
    PublicHolidays,
    StoreTradingHours,
    TradingHoursBody,
    Menu,
    OpenShift,
    Order,
    OrderStats,
    OrderWithLines,
    StockUsageReport,
    OrderStatus,
    Page,
    PaymentTerminal,
    PayFastPatch,
    PayFastSettings,
    OnlineProvider,
    IKhokhaPatch,
    IKhokhaSettings,
    OnlineProviderName,
    YocoPatch,
    YocoSettings,
    CustomChargeTrigger,
    ProductSetMode,
    TriggerFulfilmentType,
    TriggerPaymentMethod,
    TriggerServiceKind,
    RecipeItem,
    Roles,
    Shift,
    ShiftSummary,
    PlacePrediction,
    PlaceDetails,
    StaffMember,
    StaffPerson,
    StaffRole,
    StockMovement,
    StockReason,
    Store,
    SyncReport,
    TenantSession,
    TerminalConnection,
    TerminalProvider,
} from './tenant-types';
import { secrets } from '../platform';
import { credentialSafe } from '../lib/credentialUrl';

/**
 * The write shapes for a brand's menu.
 *
 * Every field optional, because the server takes the same struct for POST and
 * PATCH and reads it with `optional.Field` — a key that is absent means "leave
 * it", which is not the same as a key set to null. So a patch sends only what
 * it means to change.
 */
export interface BrandCategoryBody {
  name?: string;
  description?: string | null;
  image_url?: string | null;
  sort_order?: number;
  is_active?: boolean;
  /** Ordering hours, "HH:MM"; null opens an end (migration 0072). */
  available_from?: string | null;
  available_until?: string | null;
}

export interface BrandProductBody {
  /** Ordering hours, "HH:MM"; null opens an end (migration 0072). */
  available_from?: string | null;
  available_until?: string | null;
  name?: string;
  brand_category_id?: string | null;
  description?: string | null;
  image_url?: string | null;
  price_cents?: number;
  compare_at_price_cents?: number | null;
  sku?: string | null;
  is_available?: boolean;
  is_available_online?: boolean;
  is_featured?: boolean;
  no_markup?: boolean;
  prep_time_minutes?: number | null;
  calories?: number | null;
  tags?: string[];
  sort_order?: number;

  /**
   * When this edit changes price_cents, also push the new price to every
   * store that has never priced this item away from the brand and has not
   * opted out of automatic price updates. Defaults true server-side when
   * omitted — the product editor's own toggle, on by default.
   */
  sync_price?: boolean;
}

export interface BrandGroupBody {
  name?: string;
  description?: string | null;
  min_select?: number;
  max_select?: number;
  sort_order?: number;
  is_active?: boolean;
}

/**
 * What may be set on a brand's own ingredient template.
 *
 * No `stock_quantity` — a brand does not trade, so there is nothing to move.
 * See BrandIngredient.
 */
export interface BrandIngredientBody {
  name?: string;
  unit?: string;
  low_stock_threshold?: string | null;
  is_tracked?: boolean;
}

/** Links an ingredient to whichever item consumes it — brand or store, the
 *  request shape is the same either end (`internal/server.linkRecipeRequest`
 *  backs both `/admin/brands/{id}/recipe-items` and `/recipe-items`). */
export interface RecipeLinkBody {
  ingredient_id: string;
  /** Exactly one of these three. */
  product_id?: string;
  addon_id?: string;
  service_kind?: string;
  /** Required when service_kind is 'airtime', not accepted otherwise — see
   *  RecipeItem.service_variant. */
  service_variant?: string;
  quantity: string;
}

/** What may be set on a store's own ingredient — not its count, which only
 *  ever moves through a StockMovementBody. See Ingredient. */
export interface IngredientBody {
  name: string;
  unit?: string;
  low_stock_threshold?: string | null;
  is_tracked?: boolean;
}

/** A PATCH to a store's ingredient. Three-state on the threshold, like
 *  CustomChargeBody's own trigger fields: absent leaves it,
 *  clear_low_stock_threshold clears it, low_stock_threshold sets it. */
export interface IngredientPatch {
  name?: string;
  unit?: string;
  low_stock_threshold?: string;
  clear_low_stock_threshold?: boolean;
  is_tracked?: boolean;
}

/** The body of a stock movement — exactly one of delta ("we received 20")
 *  or counted ("there are 14 on the shelf"); the server turns a count into
 *  the movement of the difference. reason is required with delta, ignored
 *  (a 'count' reason is inferred) with counted. */
export interface StockMovementBody {
  delta?: string;
  counted?: string;
  reason?: StockReason;
  note?: string;
}

export interface BrandAddonBody {
  name?: string;
  price_delta_cents?: number;
  is_default?: boolean;
  is_available?: boolean;
  max_quantity?: number;
  sort_order?: number;
  child_brand_group_id?: string | null;

  /** Same as BrandProductBody.sync_price, for this option's price delta. */
  sync_price?: boolean;
}

/** What may be changed about a shop. Everything optional: a PATCH is a delta. */
export interface StorePatch {
  name?: string;
  description?: string;
  city?: string;
  phone?: string;
  email?: string;
  logo_url?: string | null;
  banner_url?: string | null;
  address_line1?: string;
  region?: string;
  country?: string;
  postal_code?: string;
  latitude?: number;
  longitude?: number;
  currency?: string;
  status?: Store['status'];
  is_open?: boolean;
  /** `"HH:MM"`, or explicit `null` to clear it — the backend casts this to a
   * SQL `time`, which rejects an empty string outright. */
  opens_at?: string | null;
  closes_at?: string | null;
  prep_time_minutes?: number;
  min_order_cents?: number;
  delivery_base_fee_cents?: number;
  delivery_per_km_cents?: number;
  delivery_min_fee_cents?: number;
  /** Explicit `null` clears the cap — distinct from omitting the field. */
  delivery_max_fee_cents?: number | null;
  delivery_radius_km?: number | null;
  delivery_mode?: 'distance' | 'preset';
  /** Price deliveries with the instance's settings (migration 0071). */
  delivery_pricing_inherited?: boolean;
  /** The store's own markup, and whether it uses the instance's instead. */
  markup_rate?: number;
  markup_type?: 'percentage' | 'fixed';
  markup_inherited?: boolean;
  auto_sync_price?: boolean;
  accepts_online?: boolean;
  accepts_card?: boolean;
  accepts_cash?: boolean;
  accepts_transfer?: boolean;
  /** Take the instance's ways to pay (migration 0076). */
  payment_methods_inherited?: boolean;
  accepts_delivery?: boolean;
  accepts_collect?: boolean;
  /** Runtime-configurable theme — see migration 0053 on live-upskale-labs. */
  theme_primary_color?: string | null;
  theme_primary_ink_color?: string | null;
  theme_font_family?: string | null;
}

/** The body of a delivery preset create/update. */
export interface DeliveryPresetBody {
  place_name?: string;
  fee_cents?: number;
}

/** The body of a custom charge create/update. The rate fields and the
 *  three trigger_* fields are three-state, matching the server's
 *  optional.Field: absent leaves the field alone, an explicit `null`
 *  clears it, and a value sets it. Send only the companion field the
 *  chosen trigger kind actually uses — the server clears whichever one
 *  does not apply, the same normalisation the manager app's admin panel
 *  relies on. */
export interface CustomChargeBody {
  name?: string;
  amount_cents?: number;
  enabled?: boolean;
  per_cents?: number | null;
  min_fee_cents?: number | null;
  max_fee_cents?: number | null;
  percent_bp?: number | null;
  /** Replaces the whole tier list when sent, an empty array included
   *  (clears every tier). Omit entirely to leave existing tiers alone. */
  tiers?: CustomChargeTier[];
  /** Its conditions (0080), each three-state: `null` (or `[]`) clears one.
   *  Every one sent must match. Sent together, never with trigger_type. */
  trigger_payment_methods?: TriggerPaymentMethod[] | null;
  trigger_fulfilment_types?: TriggerFulfilmentType[] | null;
  trigger_service_kinds?: TriggerServiceKind[] | null;
  trigger_below_cents?: number | null;
  trigger_above_cents?: number | null;
  trigger_product_mode?: ProductSetMode | null;
  trigger_product_ids?: string[];
  /** The one-trigger shape every tenant server takes (and the only one
   *  before its migration 0080): never sent together with the conditions. */
  trigger_type?: CustomChargeTrigger | null;
  trigger_payment_method?: TriggerPaymentMethod;
  trigger_threshold_cents?: number;
  trigger_service_kind?: TriggerServiceKind;
  trigger_fulfilment_type?: TriggerFulfilmentType;
  /** Two-state, not three: there is no "clear" for this one, only true or
   *  false. Only ever honoured by the server when the caller is a
   *  superuser — see CustomCharge.is_company_level. */
  is_company_level?: boolean;
}

/** The body of a terminal create/update. `api_secret` omitted leaves it
 * alone; sent as `''` would clear it (the server treats an empty string as
 * "no secret"), so this dashboard only ever sends it non-empty. */
export interface TerminalPatch {
  provider?: TerminalProvider;
  label?: string;
  connection?: TerminalConnection;
  merchant_id?: string;
  terminal_id?: string;
  api_secret?: string;
}

/** What may be changed about a driver. */
export interface DriverPatch {
  name?: string;
  phone?: string;
  vehicle_type?: string;
  vehicle_registration?: string;
  vehicle_make?: string;
  vehicle_model?: string;
  vehicle_color?: string;
}

/**
 * Talking to one shop's own backend.
 *
 * **The browser calls the tenant directly.** Not through the control plane —
 * proxying would put us in the middle of every menu edit and every order, which
 * is exactly the position UPSKALE_LABS.md says this product must never take.
 * The instance's address is public, its API allows cross-origin calls, and the
 * credential belongs to the person signing in, not to us.
 *
 * So this file holds no secret and the control plane learns nothing from it.
 * The session below lives in the browser, under the instance's own id, and goes
 * nowhere near `upskale.session`.
 */

/** Where a tenant's routes live under its address. */
const PREFIX = '/api/v1';

const tokenKey = (instanceId: string) => `upskale.tenant.${instanceId}`;

/**
 * One session per instance, kept apart on purpose.
 *
 * Somebody with three shops has three separate accounts on three separate
 * servers; a single "tenant token" would sign them into whichever they opened
 * last and 401 everywhere else.
 */
/** Which instances this device holds a token for: the secrets store can't be listed. */
const INDEX_KEY = 'upskale.tenant.index';

function indexed(): string[] {
  try {
    const saved = secrets.get(INDEX_KEY);
    return saved ? (JSON.parse(saved) as string[]) : [];
  } catch {
    return [];
  }
}

function index(ids: string[]) {
  try {
    if (ids.length) secrets.set(INDEX_KEY, JSON.stringify(ids));
    else secrets.remove(INDEX_KEY);
  } catch {
    /* This tab only. */
  }
}

export const tenantSession = {
  get(instanceId: string): string | null {
    try {
      return secrets.get(tokenKey(instanceId));
    } catch {
      return null;
    }
  },
  set(instanceId: string, token: string) {
    try {
      secrets.set(tokenKey(instanceId), token);
      if (!indexed().includes(instanceId)) index([...indexed(), instanceId]);
    } catch {
      /* This tab only. */
    }
  },
  clear(instanceId: string) {
    try {
      secrets.remove(tokenKey(instanceId));
      index(indexed().filter((id) => id !== instanceId));
    } catch {
      /* as above */
    }
  },
  /**
   * Every instance's sign-in on this device, for signing out of the console:
   * the next person to sign in here mustn't find themselves inside somebody
   * else's shops. `alsoIds` covers tokens kept before the index existed.
   */
  clearAll(alsoIds: string[] = []) {
    for (const id of new Set([...indexed(), ...alsoIds])) this.clear(id);
    index([]);
  },
};

/** What the client needs to know about the instance it is talking to. */
export interface TenantTarget {
  id: string;
  url: string | null;
}

async function request<T>(
  target: TenantTarget,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  if (!target.url) {
    // Reached before an instance has an address — a screen opened while it is
    // still building. Said as a sentence rather than crashing on a null host.
    throw new ApiError(0, 'no_address', 'This instance has no address yet.');
  }

  const token = tenantSession.get(target.id);
  // An instance address that isn't HTTPS (entered or changed wrongly) would
  // carry its sign-in in the clear: refuse rather than send it.
  if (token && !credentialSafe(target.url)) {
    throw new ApiError(0, 'insecure_address', "This instance's address isn't secure (https), so your sign-in for it was not sent.");
  }

  let res: Response;
  try {
    res = await fetch(`${target.url}${PREFIX}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // A tenant that has just been deployed, or one whose container is asleep.
    // Distinguished from "the server said no", because only one of the two is
    // worth waiting out.
    throw new ApiError(0, 'offline', 'Could not reach this instance.');
  }

  return parseResponse<T>(res);
}

/** The response-envelope handling every tenant call shares, JSON body or not. */
async function parseResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const parsed: unknown = text ? JSON.parse(text) : null;

  if (!res.ok) {
    // The tenant API's error envelope is the same shape as the control
    // plane's, which is why one ApiError serves both.
    const err = (parsed ?? {}) as {
      error?: string;
      message?: string;
      fields?: Record<string, string>;
    };
    throw new ApiError(
      res.status,
      err.error ?? 'unknown',
      err.message ?? 'Something went wrong.',
      err.fields,
    );
  }

  return parsed as T;
}

/**
 * The admin surface of one instance.
 *
 * Bound to a target rather than taking one per call: every screen under an
 * instance talks to that instance and nothing else, and threading the address
 * through each call site is how one screen ends up querying the wrong shop.
 */
export function tenantApi(target: TenantTarget) {
  const get = <T,>(path: string) => request<T>(target, 'GET', path);

  const api = {
    // --- identity ---------------------------------------------------------
    /**
     * The server's own password accounts — the same call the manager app makes.
     *
     * **This route only knows accounts the server owns.** Migration 0017 added
     * them for staff and drivers an operator creates outright; an address that
     * exists only in Firebase has no password row here and is refused, which is
     * exactly what `handleChangePassword` says when it answers 409 "this
     * account signs in through Firebase, not with a password".
     *
     * The email is trimmed on the way out to match the manager byte for byte.
     * The server trims too, so this changes nothing — it just removes a
     * difference somebody would otherwise have to rule out.
     */
    signIn: (email: string, password: string) =>
      request<TenantSession>(target, 'POST', '/auth/sign-in', {
        email: email.trim(),
        password,
      }),

    /** Emails a password-reset link to an account of this instance's (always
     *  202: it never says whether the address exists). */
    forgotPassword: (email: string) =>
      request<void>(target, 'POST', '/auth/password/forgot', { email: email.trim() }),

    roles: () => get<Roles>('/me/roles'),

    // --- overview ---------------------------------------------------------
    stats: (query = '') => get<OrderStats>(`/admin/orders/stats${query}`),
    stockUsage: (query = '') => get<StockUsageReport>(`/admin/stock/usage${query}`),

    // --- stores -----------------------------------------------------------
    stores: () => get<Page<Store>>('/admin/stores'),

    /** Every store, walking the pages - for an action that has to reach them all. */
    allStores: async () => {
      const all: Store[] = [];
      let cursor: string | null = null;
      do {
        const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
        const page: Page<Store> = await get<Page<Store>>(`/admin/stores?limit=100${query}`);
        all.push(...page.data);
        cursor = page.next_cursor;
      } while (cursor);
      return all;
    },

    /**
     * One store's own record, read on its own rather than found in the list
     * page's cache — the store editor page can be opened directly (a
     * bookmark, a reload) without that list ever having loaded.
     */
    store: (storeId: string) => get<Store>(`/stores/${storeId}`),

    /** A store's own live, nested menu — what the Builder previews against. See tenant-types.ts's Menu. */
    storeMenu: (storeId: string) => get<Menu>(`/stores/${storeId}/menu`),

    createStore: (body: { name: string; currency: string; city?: string }) =>
      request<Store>(target, 'POST', '/admin/stores', body),

    /** The manual open/closed switch a customer feels. */
    setStoreOpen: (storeId: string, isOpen: boolean) =>
      request<Store>(target, 'PATCH', `/stores/${storeId}/status`, {
        is_open: isOpen,
      }),

    updateStore: (storeId: string, body: StorePatch) =>
      request<Store>(target, 'PATCH', `/stores/${storeId}`, body),

    /**
     * "Update menu" — catches this one store up on anything new from its
     * brand and pushes its content and price to the brand's current version,
     * regardless of the store's own auto_sync_price setting. An explicit,
     * one-off pull, not the same thing that setting governs.
     */
    updateStoreMenu: (storeId: string) =>
      request<SyncReport>(target, 'POST', `/admin/stores/${storeId}/update-menu`),

    /**
     * Closing a shop for good.
     *
     * Not the same as `setStoreOpen(false)`, and the dashboard must not let the
     * two be confused: one is "we are shut tonight", this is "we do not trade
     * from here any more" and takes its orders and staff with it.
     */
    deleteStore: (storeId: string) =>
      request<void>(target, 'DELETE', `/stores/${storeId}`),

    // --- payments -----------------------------------------------------------
    //
    // Which card machine a shop has (migration 0016), mirroring the manager
    // app's TerminalPanel. What it charges for Cashback/Flash/Airtime/
    // Transfer used to live here too (migration 0018's store_service_charges)
    // until migration 0059 folded those into store_custom_charges below.

    terminals: (storeId: string) =>
      get<{ data: PaymentTerminal[] }>(`/stores/${storeId}/terminals`),

    createTerminal: (storeId: string, body: TerminalPatch) =>
      request<PaymentTerminal>(
        target,
        'POST',
        `/stores/${storeId}/terminals`,
        body,
      ),

    updateTerminal: (terminalId: string, body: TerminalPatch) =>
      request<PaymentTerminal>(
        target,
        'PATCH',
        `/terminals/${terminalId}`,
        body,
      ),

    deleteTerminal: (terminalId: string) =>
      request<void>(target, 'DELETE', `/terminals/${terminalId}`),

    /** The business's PayFast account, for online payment in its apps. Admin only. */
    payfast: () => get<PayFastSettings>('/admin/payments/payfast'),

    updatePayFast: (body: PayFastPatch) =>
      request<PayFastSettings>(target, 'PATCH', '/admin/payments/payfast', body),

    /** The business's Yoco account (migration 0081). Admin only. */
    yoco: () => get<YocoSettings>('/admin/payments/yoco'),

    updateYoco: (body: YocoPatch) => request<YocoSettings>(target, 'PATCH', '/admin/payments/yoco', body),

    /** The business's iKhokha account (migration 0081). Admin only. */
    ikhokha: () => get<IKhokhaSettings>('/admin/payments/ikhokha'),

    updateIKhokha: (body: IKhokhaPatch) => request<IKhokhaSettings>(target, 'PATCH', '/admin/payments/ikhokha', body),

    /** Which provider "Pay online" goes through. Admin only. */
    onlineProvider: () => get<OnlineProvider>('/admin/payments/provider'),

    setOnlineProvider: (provider: OnlineProviderName) =>
      request<OnlineProvider>(target, 'PATCH', '/admin/payments/provider', { provider }),

    // --- ordering, for the whole instance (migration 0071) ------------------
    //
    // Pickup and delivery switched for every store at once, the delivery
    // pricing the inheriting stores use, and charges on every store's orders.
    // Admin only.

    instanceSettings: () => get<InstanceSettings>('/instance-settings'),

    // --- which websites may call the API from a browser (CORS, 0084) ------
    corsOrigins: () => get<CorsOrigins>('/cors-origins'),

    setCorsOrigins: (allowed: string[]) => request<CorsOrigins>(target, 'PUT', '/cors-origins', { allowed }),

    updateInstanceSettings: (body: InstanceSettingsPatch) =>
      request<InstanceSettings>(target, 'PATCH', '/instance-settings', body),

    instanceCharges: () => get<{ data: InstanceCharge[] }>('/instance-charges'),

    createInstanceCharge: (body: InstanceChargeBody) =>
      request<InstanceCharge>(target, 'POST', '/instance-charges', body),

    updateInstanceCharge: (chargeId: string, body: InstanceChargeBody) =>
      request<InstanceCharge>(target, 'PATCH', `/instance-charges/${chargeId}`, body),

    deleteInstanceCharge: (chargeId: string) =>
      request<void>(target, 'DELETE', `/instance-charges/${chargeId}`),

    // A store's week and exceptions on the server (migration 0077), or the
    // business's when it inherits them. A 404 is a server older than that.
    tradingHours: (storeId: string) => get<StoreTradingHours>(`/stores/${storeId}/trading-hours`),

    setTradingHours: (storeId: string, body: TradingHoursBody) =>
      request<StoreTradingHours>(target, 'PUT', `/stores/${storeId}/trading-hours`, body),

    /** A country's public holidays in a year, fetched by the server once a year from an open holiday API. */
    publicHolidays: (country: string, year: number) =>
      get<PublicHolidays>(`/public-holidays?country=${encodeURIComponent(country)}&year=${year}`),

    // A store's named-place delivery fees — the "preset" pricing mode
    // (migration 0042), for a shop that would rather say "Sandton is R35"
    // than trust a distance formula. No calculation: the fee is what is
    // written here.

    deliveryPresets: (storeId: string) =>
      get<{ data: DeliveryPreset[] }>(`/stores/${storeId}/delivery-presets`),

    createDeliveryPreset: (storeId: string, body: DeliveryPresetBody) =>
      request<DeliveryPreset>(
        target,
        'POST',
        `/stores/${storeId}/delivery-presets`,
        body,
      ),

    updateDeliveryPreset: (presetId: string, body: DeliveryPresetBody) =>
      request<DeliveryPreset>(
        target,
        'PATCH',
        `/delivery-presets/${presetId}`,
        body,
      ),

    deleteDeliveryPreset: (presetId: string) =>
      request<void>(target, 'DELETE', `/delivery-presets/${presetId}`),

    // A store's own charges (migration 0045, folded with the four former
    // built-in service charges by migration 0059) — a flat amount, a rate,
    // or one of the counter-service fees, same shape as delivery presets
    // otherwise: a toggle turns one off without deleting it.

    customCharges: (storeId: string) =>
      get<{ data: CustomCharge[] }>(`/stores/${storeId}/custom-charges`),

    createCustomCharge: (storeId: string, body: CustomChargeBody) =>
      request<CustomCharge>(
        target,
        'POST',
        `/stores/${storeId}/custom-charges`,
        body,
      ),

    updateCustomCharge: (chargeId: string, body: CustomChargeBody) =>
      request<CustomCharge>(
        target,
        'PATCH',
        `/custom-charges/${chargeId}`,
        body,
      ),

    deleteCustomCharge: (chargeId: string) =>
      request<void>(target, 'DELETE', `/custom-charges/${chargeId}`),

    // --- franchises -------------------------------------------------------
    brands: () => get<{ data: Brand[] }>('/admin/brands'),

    brand: (brandId: string) => get<Brand>(`/admin/brands/${brandId}`),

    createBrand: (body: { name: string; currency: string }) =>
      request<Brand>(target, 'POST', '/admin/brands', body),

    deleteBrand: (brandId: string) =>
      request<void>(target, 'DELETE', `/admin/brands/${brandId}`),

    /**
     * Build a brand's menu from a shop that already has one.
     *
     * How a brand is actually made: nobody types a menu into an empty brand,
     * they have a location trading and a second branch is what raises the
     * question.
     */
    importBrandMenu: (brandId: string, storeId: string) =>
      request<CopyReport>(target, 'POST', `/admin/brands/${brandId}/import`, {
        store_id: storeId,
      }),

    /**
     * Copy a brand's menu into one of its shops.
     *
     * **Not "create a store".** The shop must already exist; this pours the
     * brand's catalogue into it, and running it again is how a location picks
     * up items added to the brand since it opened.
     */
    applyBrandToStore: (brandId: string, storeId: string) =>
      request<CopyReport>(target, 'POST', `/admin/brands/${brandId}/stores`, {
        store_id: storeId,
      }),

    /**
     * Whether a rename/description/image edit on the brand side has reached
     * every store already carrying it.
     *
     * Applying a brand only ever copies what a store doesn't have yet — an
     * edit to a row a store already copied never reaches it on its own. This
     * is what the "unsynced changes" indicator on the brand menu editor reads.
     */
    brandSyncStatus: (brandId: string) => get<BrandSyncStatus>(`/admin/brands/${brandId}/sync`),

    /**
     * Pushes every pending name/description/image edit down to every store
     * carrying this brand, in one call — the "Sync now" button next to that
     * indicator. Price, availability and sort order are never touched; each
     * is a location's own to set.
     */
    syncBrandToStores: (brandId: string) =>
      request<SyncReport>(target, 'POST', `/admin/brands/${brandId}/sync`),

    // --- a brand's menu ---------------------------------------------------
    brandMenu: (brandId: string) =>
      get<BrandMenu>(`/admin/brands/${brandId}/menu`),

    createBrandCategory: (brandId: string, body: BrandCategoryBody) =>
      request<BrandCategory>(
        target,
        'POST',
        `/admin/brands/${brandId}/categories`,
        body,
      ),

    updateBrandCategory: (
      brandId: string,
      categoryId: string,
      body: BrandCategoryBody,
    ) =>
      request<BrandCategory>(
        target,
        'PATCH',
        `/admin/brands/${brandId}/categories/${categoryId}`,
        body,
      ),

    deleteBrandCategory: (brandId: string, categoryId: string) =>
      request<void>(
        target,
        'DELETE',
        `/admin/brands/${brandId}/categories/${categoryId}`,
      ),

    createBrandProduct: (brandId: string, body: BrandProductBody) =>
      request<BrandProduct>(
        target,
        'POST',
        `/admin/brands/${brandId}/products`,
        body,
      ),

    updateBrandProduct: (
      brandId: string,
      productId: string,
      body: BrandProductBody,
    ) =>
      request<BrandProduct>(
        target,
        'PATCH',
        `/admin/brands/${brandId}/products/${productId}`,
        body,
      ),

    deleteBrandProduct: (brandId: string, productId: string) =>
      request<void>(
        target,
        'DELETE',
        `/admin/brands/${brandId}/products/${productId}`,
      ),

    /** Which option groups an item offers. Replaces the whole set. */
    setBrandProductGroups: (brandId: string, productId: string, ids: string[]) =>
      request<void>(
        target,
        'PUT',
        `/admin/brands/${brandId}/products/${productId}/groups`,
        { ids },
      ),

    createBrandGroup: (brandId: string, body: BrandGroupBody) =>
      request<BrandAddonGroup>(
        target,
        'POST',
        `/admin/brands/${brandId}/groups`,
        body,
      ),

    updateBrandGroup: (brandId: string, groupId: string, body: BrandGroupBody) =>
      request<BrandAddonGroup>(
        target,
        'PATCH',
        `/admin/brands/${brandId}/groups/${groupId}`,
        body,
      ),

    deleteBrandGroup: (brandId: string, groupId: string) =>
      request<void>(target, 'DELETE', `/admin/brands/${brandId}/groups/${groupId}`),

    /** The options inside one group, loaded when the group is opened. */
    brandGroupAddons: (brandId: string, groupId: string) =>
      get<{ data: BrandAddon[] }>(
        `/admin/brands/${brandId}/groups/${groupId}/addons`,
      ),

    createBrandAddon: (brandId: string, groupId: string, body: BrandAddonBody) =>
      request<BrandAddon>(
        target,
        'POST',
        `/admin/brands/${brandId}/groups/${groupId}/addons`,
        body,
      ),

    updateBrandAddon: (brandId: string, addonId: string, body: BrandAddonBody) =>
      request<BrandAddon>(
        target,
        'PATCH',
        `/admin/brands/${brandId}/addons/${addonId}`,
        body,
      ),

    deleteBrandAddon: (brandId: string, addonId: string) =>
      request<void>(target, 'DELETE', `/admin/brands/${brandId}/addons/${addonId}`),

    // --- a brand's own stock template ---------------------------------------
    //
    // The same shapes as a store's own ingredients (below), scoped to a brand
    // instead: no stock_quantity, no movements — a brand does not trade. See
    // BrandIngredient. Applying the brand to a store copies these into real,
    // independently-counted ingredients there.

    brandIngredients: (brandId: string) =>
      get<{ data: BrandIngredient[] }>(`/admin/brands/${brandId}/ingredients`),

    createBrandIngredient: (brandId: string, body: BrandIngredientBody) =>
      request<BrandIngredient>(
        target,
        'POST',
        `/admin/brands/${brandId}/ingredients`,
        body,
      ),

    updateBrandIngredient: (
      brandId: string,
      ingredientId: string,
      body: BrandIngredientBody,
    ) =>
      request<BrandIngredient>(
        target,
        'PATCH',
        `/admin/brands/${brandId}/ingredients/${ingredientId}`,
        body,
      ),

    deleteBrandIngredient: (brandId: string, ingredientId: string) =>
      request<void>(
        target,
        'DELETE',
        `/admin/brands/${brandId}/ingredients/${ingredientId}`,
      ),

    /** What one brand item's recipe already links. */
    brandProductRecipe: (brandId: string, productId: string) =>
      get<{ data: BrandRecipeItem[] }>(
        `/admin/brands/${brandId}/products/${productId}/recipe`,
      ),

    /** What one brand option's recipe already links. */
    brandAddonRecipe: (brandId: string, addonId: string) =>
      get<{ data: BrandRecipeItem[] }>(
        `/admin/brands/${brandId}/addons/${addonId}/recipe`,
      ),

    /** Attaches an ingredient to a brand item, or changes how much it uses. */
    linkBrandRecipe: (brandId: string, body: RecipeLinkBody) =>
      request<BrandRecipeItem>(
        target,
        'POST',
        `/admin/brands/${brandId}/recipe-items`,
        body,
      ),

    unlinkBrandRecipe: (brandId: string, recipeItemId: string) =>
      request<void>(
        target,
        'DELETE',
        `/admin/brands/${brandId}/recipe-items/${recipeItemId}`,
      ),

    // --- staff ------------------------------------------------------------
    allStaff: () => get<{ data: StaffPerson[] }>('/admin/staff'),

    storeStaff: (storeId: string) =>
      get<{ data: StaffMember[] }>(`/admin/stores/${storeId}/staff`),

    /**
     * Give somebody a role at a shop.
     *
     * **A password here creates the account.** The address wins if it already
     * belongs to somebody — granting access to a colleague must not reset the
     * password they already use — so the password is only ever used to make a
     * new, server-owned account. That is the one way an account that can sign
     * in to this dashboard comes into being.
     *
     * An `authorizer` is different: a name and an `access_code` and nothing
     * else. No email, no password, and no way to sign in. Their code only
     * approves overrides (forcing an order's status, editing a placed order).
     */
    grantStaff: (
      storeId: string,
      body:
        | { email: string; role: Exclude<StaffRole, 'authorizer'>; password?: string; name?: string }
        | { role: 'authorizer'; name: string; access_code: string },
    ) =>
      request<StaffMember>(
        target,
        'POST',
        `/admin/stores/${storeId}/staff`,
        body,
      ),

    revokeStaff: (storeId: string, userId: string) =>
      request<void>(target, 'DELETE', `/admin/stores/${storeId}/staff`, {
        user_id: userId,
      }),

    /**
     * The number somebody types into the till to become themselves.
     *
     * PUT rather than PATCH because it replaces: there is one code per person
     * per shop, and setting a new one retires the old one immediately.
     */
    setAccessCode: (storeId: string, userId: string, code: string) =>
      request<void>(
        target,
        'PUT',
        `/admin/stores/${storeId}/staff/${userId}/access-code`,
        { access_code: code },
      ),

    // --- drivers ----------------------------------------------------------
    drivers: () => get<Page<Driver>>('/admin/drivers'),

    createDriver: (body: { name: string; phone: string } & DriverPatch) =>
      request<Driver>(target, 'POST', '/admin/drivers', body),

    setDriverStatus: (driverId: string, status: DriverStatus) =>
      request<Driver>(target, 'PATCH', `/drivers/${driverId}/status`, {
        status,
      }),

    updateDriver: (driverId: string, body: DriverPatch) =>
      request<Driver>(target, 'PATCH', `/admin/drivers/${driverId}`, body),

    deleteDriver: (driverId: string) =>
      request<void>(target, 'DELETE', `/drivers/${driverId}`),

    /** Mint a session for a driver, to hand them a signed-in phone. */
    driverLogin: (driverId: string) =>
      request<DriverSession>(
        target,
        'POST',
        `/admin/drivers/${driverId}/login`,
      ),

    /**
     * Changes the email and/or password of a driver who already has an
     * account — `driverLogin`'s POST .../login mints a fresh session for
     * one, but refuses outright to touch the credentials behind it; this is
     * the repair for a typo'd email or a forgotten password.
     */
    updateDriverCredentials: (
      driverId: string,
      body: { email?: string; password?: string },
    ) =>
      request<Driver>(
        target,
        'PATCH',
        `/admin/drivers/${driverId}/credentials`,
        body,
      ),

    // --- orders -----------------------------------------------------------
    orders: (query = '') => get<Page<Order>>(`/admin/orders${query}`),

    /** One order with its lines, by id or order number. */
    order: (idOrNumber: string) =>
      get<OrderWithLines>(`/orders/${encodeURIComponent(idOrNumber)}`),

    setOrderStatus: (orderId: string, status: OrderStatus) =>
      request<Order>(target, 'PATCH', `/orders/${orderId}/status`, { status }),

    /** Every driver this order was offered to, and what they said. */
    orderAssignments: (orderId: string) =>
      get<{ data: Assignment[] }>(`/orders/${orderId}/assignments`),

    // --- hanging tills ------------------------------------------------------
    //
    // Superuser only, on the server as well as here — see requireSuperuser in
    // internal/server/vendor_auth.go. Everything else about a shift stays with
    // the manager app; this is only the rescue path for the one nobody came
    // back to.

    /** Every open shift, across every store — oldest (longest hanging) first. */
    openShifts: () => get<{ data: OpenShift[] }>('/admin/shifts/open'),

    /**
     * Ends a shift administratively, with no cash count.
     *
     * Not the same route a cash-up uses. That one is a drawer count somebody
     * gives while standing at it; this is a superuser ending one nobody is
     * ever coming back to count, from a screen nowhere near the till. The
     * server leaves `counted_cash_cents` null and records who did this and why
     * in `notes` instead — see handleForceCloseShift.
     */
    forceCloseShift: (shiftId: string, reason: string) =>
      request<OpenShift>(target, 'POST', `/admin/shifts/${shiftId}/close`, {
        notes: reason,
      }),

    /**
     * A store's shift history, newest first — who worked it, when, and what
     * they took. `GET /stores/{storeID}/shifts`, gated the same way the
     * staff routes already are: any admin account may read any store's.
     */
    listShifts: (storeId: string) =>
      get<{ data: Shift[] }>(`/stores/${storeId}/shifts`),

    /**
     * One shift's full handover — takings, what was sold, what moved on the
     * shelves, and the cash count. Works for an open shift as well as a
     * closed one; there is nothing here a cash-up screen does not already
     * show the cashier in the moment.
     */
    shiftSummary: (shiftId: string) =>
      get<ShiftSummary>(`/shifts/${shiftId}`),

    // --- places -------------------------------------------------------------
    //
    // Address search through the instance's own Google key (Instance → Maps
    // and search); the key never reaches the browser. An instance without
    // one answers with no suggestions rather than an error.

    /** Address suggestions for what's typed, nearest `near` first. */
    placesAutocomplete: (input: string, near?: { lat: number; lng: number }) =>
      get<{ data: PlacePrediction[] }>(
        `/places/autocomplete?${new URLSearchParams({
          input,
          ...(near ? { latitude: String(near.lat), longitude: String(near.lng) } : {}),
        })}`,
      ),

    /** One suggestion's point and full address. */
    placeDetails: (placeId: string) =>
      get<PlaceDetails>(`/places/details?${new URLSearchParams({ place_id: placeId })}`),

    // --- a store's own stock -------------------------------------------------
    //
    // What the brand template above becomes once a shop is actually trading:
    // real counts, a movement ledger, and recipe links to that store's own
    // menu (see storeMenu above — a store's product/addon ids, not a brand's).

    /** A store's ingredients, each with what already uses it. */
    ingredients: (storeId: string) =>
      get<{ data: Ingredient[] }>(`/stores/${storeId}/ingredients`),

    createIngredient: (storeId: string, body: IngredientBody) =>
      request<Ingredient>(
        target,
        'POST',
        `/stores/${storeId}/ingredients`,
        body,
      ),

    updateIngredient: (ingredientId: string, body: IngredientPatch) =>
      request<Ingredient>(target, 'PATCH', `/ingredients/${ingredientId}`, body),

    deleteIngredient: (ingredientId: string) =>
      request<void>(target, 'DELETE', `/ingredients/${ingredientId}`),

    /** An ingredient's movement history, newest first. */
    stockMovements: (ingredientId: string, limit?: number) =>
      get<{ data: StockMovement[] }>(
        `/ingredients/${ingredientId}/movements${limit ? `?limit=${limit}` : ''}`,
      ),

    /** Records a movement — a receive, a wastage, a stock-take, or a plain
     *  correction — and returns the ingredient with its count updated. */
    recordStockMovement: (ingredientId: string, body: StockMovementBody) =>
      request<Ingredient>(
        target,
        'POST',
        `/ingredients/${ingredientId}/movements`,
        body,
      ),

    /** Attaches an ingredient to a store item, or changes how much it uses. */
    linkRecipe: (body: RecipeLinkBody) =>
      request<RecipeItem>(target, 'POST', '/recipe-items', body),

    unlinkRecipe: (recipeItemId: string) =>
      request<void>(target, 'DELETE', `/recipe-items/${recipeItemId}`),
  };

  return api;
}

export type TenantApi = ReturnType<typeof tenantApi>;
