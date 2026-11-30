/**
 * The tenant API's contract — the shop's own backend, not the control plane.
 *
 * **A different server, a different session, a different boundary.** These
 * types describe the tiptap backend that provisioning deploys into an
 * instance. The control plane knows that instance exists and where it answers;
 * it holds no credential for it and never sees anything in this file. The
 * dashboard reaches a tenant the same way anybody else's code would: over HTTP,
 * to its own address, with a token it signed in for.
 *
 * Only the ADMIN surface is modelled here. The till, the kitchen board and the
 * driver's screen are the manager app's job, and putting them in a browser tab
 * would be building a second, worse manager app. OpenShift is the one
 * deliberate exception: not a till UI, just enough of a hanging one's shape
 * for a superuser to see it and end it from here when nobody is left at the
 * counter to.
 */

// --- identity ---------------------------------------------------------------

export interface TenantUser {
  id: string;
  email?: string;
  phone?: string;
  display_name?: string;
  is_anonymous: boolean;
}

export interface TenantSession {
  token: string;
  expires_at: string;
  user: TenantUser;
}

/**
 * What a support admin may do, and what only a superuser may.
 *
 * The distinction is the server's, not ours: `support` can move any order and
 * see any driver, `superuser` can create and destroy. The dashboard reads this
 * to decide what to OFFER — a button that is going to 403 is worse than no
 * button — and the server enforces it regardless.
 */
export type AdminLevel = 'support' | 'superuser';

export interface AdminGrant {
  user_id: string;
  level: AdminLevel;
  created_at: string;
}

export type StaffRole = 'owner' | 'staff' | 'coordinator' | 'kitchen' | 'authorizer';

export interface StoreMembership {
  store_id: string;
  name: string;
  slug: string;
  role: StaffRole;
}

/** One call that answers "what does this credential open?". */
export interface Roles {
  user: TenantUser | null;
  admin: AdminGrant | null;
  stores: StoreMembership[];
  driver: { id: string; name: string } | null;
}

// --- the shop ---------------------------------------------------------------

export type StoreStatus = 'active' | 'inactive' | 'suspended';

export interface Store {
  id: string;
  name: string;
  slug: string;
  description?: string;
  phone?: string;
  email?: string;
  logo_url?: string;
  banner_url?: string;

  /**
   * Runtime-configurable branding — see migration 0053 on
   * live-upskale-labs. Read live by storefront-template on every load
   * (not baked into that repo's tokens.css), so a change here reaches a
   * customer with no rebuild. Absent means that repo's own hardcoded
   * fallback applies.
   */
  theme_primary_color?: string;
  theme_primary_ink_color?: string;
  theme_font_family?: string;

  address_line1?: string;
  city?: string;
  region?: string;
  country?: string;
  postal_code?: string;
  latitude?: number;
  longitude?: number;
  currency: string;

  /** The vendor's own state. Not the same thing as being open right now. */
  status: StoreStatus;

  /** The manual open/closed switch, which is what a customer feels. */
  is_open: boolean;

  /** `HH:MM`, both nullable — a store with neither set is read as always open. */
  opens_at?: string;
  closes_at?: string;

  prep_time_minutes: number;
  min_order_cents: number;

  /** Distance pricing: fee = clamp(base + ceil(km) * per_km, min, max). */
  delivery_base_fee_cents: number;
  delivery_per_km_cents: number;
  delivery_min_fee_cents: number;
  /** Null means uncapped. */
  delivery_max_fee_cents?: number;
  /** How far this store delivers. Null means no limit. */
  delivery_radius_km?: number;

  /**
   * Which of the above (`distance`) or this store's own named-place list
   * (`preset`, see {@link DeliveryPreset}) actually prices a delivery. Both
   * sets of columns exist regardless of which is active. Not yet read when
   * a real order is priced.
   */
  delivery_mode: 'distance' | 'preset';

  /** The franchise whose menu this shop sells, or absent where it keeps its own. */
  brand_id?: string;

  /**
   * Whether this store accepts an automatic brand price push going forward.
   * A price it has already set its own way is never touched regardless —
   * this only gates the items that have always matched the brand's.
   */
  auto_sync_price: boolean;

  /**
   * Which payment methods this store accepts. Config only for now — nothing
   * in the customer app, the till's payment picker, or order pricing reads
   * these yet. `accepts_online` is a placeholder ahead of any online
   * provider actually being wired up.
   */
  accepts_online: boolean;
  accepts_card: boolean;
  accepts_cash: boolean;
  accepts_transfer: boolean;

  /**
   * Whether this store takes each fulfilment type at all. Unlike the
   * payment flags above, these ARE enforced when an order is placed — see
   * loadStoreForOrder on live-upskale-labs.
   *
   * Effective: on only when the instance allows it too (migration 0071),
   * and the delivery pricing above is the instance's when
   * `delivery_pricing_inherited`. An editor shows the `own_` switches.
   */
  accepts_delivery: boolean;
  accepts_collect: boolean;

  /** The store's own switches, before the instance's. Absent on a server
   *  older than migration 0071, where the two above are the store's own. */
  own_accepts_delivery?: boolean;
  own_accepts_collect?: boolean;
  /** Prices deliveries with the instance's settings rather than its own. */
  delivery_pricing_inherited?: boolean;

  /**
   * What app customers pay on top of each item's price; a till sale is never
   * marked up. A percentage rate is a fraction (0.10 is 10%), a fixed one is
   * cents. The instance's when `markup_inherited`.
   */
  markup_rate: number;
  markup_type: MarkupType;
  /** Absent on a server older than migration 0071. */
  markup_inherited?: boolean;

  /** The store's own ways to pay, before the instance's (the `accepts_`
   *  ones above are effective). Absent on a server older than migration
   *  0076, where those are the store's own. */
  own_accepts_online?: boolean;
  own_accepts_card?: boolean;
  own_accepts_cash?: boolean;
  own_accepts_transfer?: boolean;
  /** Takes the instance's ways to pay rather than its own. */
  payment_methods_inherited?: boolean;
}

export type MarkupType = 'percentage' | 'fixed';

/**
 * Settings for the whole instance (GET/PATCH /instance-settings, migration
 * 0071): pickup and delivery switched for every store at once, and the
 * delivery pricing every store that inherits it uses.
 */
/** The websites that may call the instance from a browser (GET/PUT /cors-origins). */
export interface CorsOrigins {
  /** Upskale's, read-only: the console, Studio, the business's website and its domains. */
  automatic: string[];
  /** The business's own. */
  allowed: string[];
}

export interface InstanceSettings {
  /** A store offers each only when this and its own switch are both on. */
  accepts_delivery: boolean;
  accepts_collect: boolean;
  delivery_mode: 'distance' | 'preset';
  delivery_fee_cents: number;
  delivery_base_fee_cents: number;
  delivery_per_km_cents: number;
  delivery_min_fee_cents: number;
  delivery_max_fee_cents: number | null;
  delivery_radius_km: number | null;
  updated_at: string;
  /** How many stores price deliveries with these settings. */
  inheriting_stores: number;
  /** The default markup, as a store's `markup_rate` and `markup_type`. */
  markup_rate: number;
  markup_type: MarkupType;
  /** How many stores price with this markup rather than their own. */
  markup_inheriting_stores: number;
  /** The default ways to pay in the apps, as a store's switches. Absent on a
   *  server older than migration 0076. */
  accepts_online?: boolean;
  accepts_card?: boolean;
  accepts_cash?: boolean;
  accepts_transfer?: boolean;
  /** How many stores take these rather than their own. */
  payment_methods_inheriting_stores?: number;
  /** The default trading hours (migration 0077), or null. */
  trading_hours?: TradingHoursJson | null;
  trading_hours_inheriting_stores?: number;
}

/** A PATCH of the settings: an absent key leaves a field alone. */
export type InstanceSettingsPatch = Partial<
  Omit<
    InstanceSettings,
    'updated_at' | 'inheriting_stores' | 'markup_inheriting_stores' | 'payment_methods_inheriting_stores' | 'trading_hours_inheriting_stores'
  >
>;

/**
 * A charge on every order at every store (GET /instance-charges): the
 * business's own (`is_company` false, set here), or Upskale's under its plan
 * (`is_company` true, read-only). Exactly one of `amount_cents` (fixed per
 * order) and `percent_bp` (of the order's items; 10000 = 100%) is set.
 */
export interface InstanceCharge {
  id: string;
  name: string;
  amount_cents: number | null;
  percent_bp: number | null;
  /** Bounds on a percentage. */
  min_fee_cents: number | null;
  max_fee_cents: number | null;
  /** A store charge's other shapes (migration 0078): absent on an older server. */
  per_cents?: number | null;
  tiers?: CustomChargeTier[] | null;
  /** Its conditions (0080): every one together. */
  trigger_payment_methods?: TriggerPaymentMethod[] | null;
  trigger_fulfilment_types?: TriggerFulfilmentType[] | null;
  trigger_below_cents?: number | null;
  trigger_above_cents?: number | null;
  /** The one-trigger shape, from a server older than 0080 (or alongside
   *  the conditions, when they fit it). */
  trigger_type?: InstanceChargeTrigger | null;
  trigger_payment_method?: TriggerPaymentMethod | null;
  trigger_threshold_cents?: number | null;
  trigger_fulfilment_type?: TriggerFulfilmentType | null;
  enabled: boolean;
  is_company: boolean;
  created_at: string;
  updated_at: string;
}

/** The body of an instance charge create/update; `null` clears a field. */
export interface InstanceChargeBody {
  name?: string;
  enabled?: boolean;
  amount_cents?: number | null;
  percent_bp?: number | null;
  min_fee_cents?: number | null;
  max_fee_cents?: number | null;
  /** A store charge's other shapes (migration 0078). `[]` clears ranges. */
  per_cents?: number | null;
  tiers?: CustomChargeTier[];
  /** Its conditions (0080); `null` clears one. No service kind or products. */
  trigger_payment_methods?: TriggerPaymentMethod[] | null;
  trigger_fulfilment_types?: TriggerFulfilmentType[] | null;
  trigger_below_cents?: number | null;
  trigger_above_cents?: number | null;
  /** The one-trigger shape every tenant server takes: never sent together
   *  with the conditions. */
  trigger_type?: InstanceChargeTrigger | null;
  trigger_payment_method?: TriggerPaymentMethod | null;
  trigger_threshold_cents?: number | null;
  trigger_fulfilment_type?: TriggerFulfilmentType | null;
}

/** A store charge's triggers, less the till's (service_kind) and the store's own products (product_set). */
export type InstanceChargeTrigger = Exclude<CustomChargeTrigger, 'service_kind' | 'product_set'>;

/** A store's trading hours (GET /stores/{id}/trading-hours, migration 0077),
 *  in src/lib/tradingHours.ts's shape. `hours` is what it opens by. */
export interface StoreTradingHours {
  hours: TradingHoursJson | null;
  own_hours: TradingHoursJson | null;
  inherited: boolean;
  instance_hours: TradingHoursJson | null;
}

/** Trading hours as the server keeps them: opaque JSON it hands back. */
export type TradingHoursJson = Record<string, unknown>;

export interface TradingHoursBody {
  hours?: TradingHoursJson | null;
  inherited?: boolean;
}

export interface PublicHolidays {
  country: string;
  year: number;
  /** False when the holiday API couldn't be reached and nothing is kept yet. */
  fetched: boolean;
  data: { date: string; name: string }[];
}

export type TerminalProvider =
  | 'yoco'
  | 'sumup'
  | 'adumo'
  | 'ecentric'
  | 'standalone'
  | 'other';

export type TerminalConnection = 'cloud' | 'bluetooth' | 'manual';

/**
 * Which card machine a shop has, so the till can drive it — see migration
 * 0016 on the tenant backend.
 *
 * **`api_secret` is never on this type as a value.** A cloud key can move
 * money; the server never returns it, only `has_secret` — enough to tell
 * whether one is configured without showing it to anybody who opens this
 * page.
 */
export interface PaymentTerminal {
  id: string;
  store_id: string;
  provider: TerminalProvider;
  label: string;
  connection: TerminalConnection;
  merchant_id?: string;
  terminal_id?: string;
  has_secret: boolean;
  is_active: boolean;
}

/**
 * What one store charges for one counter service — Cashback, Flash or
 * Airtime — or for accepting a bank transfer (see migrations 0018, 0041 and
 * 0043 on the tenant backend).
 */
/**
 * One named place a store delivers to at a fixed fee — the "preset" half
 * of `Store.delivery_mode`. No distance, no formula: the fee is simply
 * what is written here.
 */
export interface DeliveryPreset {
  id: string;
  store_id: string;
  place_name: string;
  fee_cents: number;
}

/** One kind of condition on a charge (see ChargeConditions): the reason
 *  snapshotted on an order line, and the old one-trigger shape's
 *  trigger_type. */
export type CustomChargeTrigger =
  | 'payment_method'
  | 'order_total_below'
  | 'order_total_above'
  | 'service_kind'
  | 'fulfilment_type'
  | 'product_set';

export type ProductSetMode = 'only_listed' | 'contains_unlisted';

export type TriggerPaymentMethod = 'cash' | 'card' | 'mobile_money' | 'wallet' | 'online';
export type TriggerServiceKind = 'cashback' | 'flash' | 'airtime';
export type TriggerFulfilmentType = 'delivery' | 'pickup' | 'dine_in';

/** What makes a charge apply itself (live-upskale-labs migration 0080):
 *  every condition that's set must match ("Delivery and Card"), and a list
 *  matches on any of its values ("Card or Wallet"). None set is a manual
 *  charge (an instance charge: on every order). Absent on a server older
 *  than 0080, which sends only the one-trigger shape (trigger_type). */
export interface ChargeConditions {
  trigger_payment_methods?: TriggerPaymentMethod[] | null;
  trigger_fulfilment_types?: TriggerFulfilmentType[] | null;
  /** A counter sale's: never beside fulfilment, a bound or a product set. */
  trigger_service_kinds?: TriggerServiceKind[] | null;
  /** The order's items alone come to less than this… */
  trigger_below_cents?: number | null;
  /** …or to this or more. Both: a band. */
  trigger_above_cents?: number | null;
  trigger_product_mode?: ProductSetMode | null;
  trigger_product_ids?: string[] | null;
}

/**
 * One band of a range-priced charge — a flat fee per order-total band, e.g.
 * "R0-100 costs R5, R100-300 costs R10, R300 and up costs R20". Ascending by
 * position in the array; upper_bound_cents null is only valid on the last
 * one, meaning "and everything above".
 */
export interface CustomChargeTier {
  upper_bound_cents: number | null;
  fee_cents: number;
}

/**
 * One of a store's own charges — a flat card surcharge, a rate like "R1 for
 * every R10", or one of the counter-service fees (cashback, flash, airtime,
 * transfer) that used to live under their own store_service_charges table
 * and this screen's own panel, before the two were folded together. Same
 * shape as {@link DeliveryPreset} otherwise: a toggle turns one off without
 * deleting it.
 */
export interface CustomCharge {
  id: string;
  store_id: string;
  name: string;
  amount_cents: number;
  enabled: boolean;

  /** Undefined means [amount_cents] is a flat fee — the original, and still
   *  the common, shape. Set, [amount_cents] becomes "fee for every
   *  per_cents" instead — see live-upskale-labs' CustomCharge.FeeFor.
   *  Always paired with [min_fee_cents]; [max_fee_cents] on top of them is
   *  optional. */
  per_cents?: number;
  min_fee_cents?: number;
  max_fee_cents?: number;

  /** A true percentage of the order, in basis points (250 = 2.50%) —
   *  min_fee_cents/max_fee_cents above still apply as optional caps.
   *  Never set alongside per_cents. */
  percent_bp?: number;

  /** When present and non-empty, replaces amount_cents/per_cents/
   *  percent_bp entirely: the fee is whichever tier's band the order falls
   *  in, not a formula. */
  tiers?: CustomChargeTier[];

  /** Its conditions (0080), every one together; none is a manual charge. */
  trigger_payment_methods?: TriggerPaymentMethod[];
  trigger_fulfilment_types?: TriggerFulfilmentType[];
  trigger_service_kinds?: TriggerServiceKind[];
  trigger_below_cents?: number;
  trigger_above_cents?: number;

  /** The old one-trigger shape: what a server older than 0080 sends
   *  instead, and what a newer one still sends beside the conditions when
   *  they fit it (one condition, one value).
   *  Set otherwise means it applies itself — see trigger_payment_method,
   *  trigger_threshold_cents, trigger_service_kind and
   *  trigger_fulfilment_type for the trigger's own parameter. */
  trigger_type?: CustomChargeTrigger;
  /** Set only when trigger_type is 'payment_method': cash, card,
   *  mobile_money (a till's Transfer tender — this is how the old
   *  "transfer" service charge is expressed now), or online — not yet
   *  producible by any order, see PaymentMethodOnline on the server. */
  trigger_payment_method?: TriggerPaymentMethod;
  /** Set only when trigger_type is 'order_total_below' or
   *  'order_total_above'. */
  trigger_threshold_cents?: number;
  /** Set only when trigger_type is 'service_kind': cashback, flash, or
   *  airtime — a counter sale rather than a merchandise checkout. */
  trigger_service_kind?: 'cashback' | 'flash' | 'airtime';
  /** Set only when trigger_type is 'fulfilment_type'. */
  trigger_fulfilment_type?: 'delivery' | 'pickup' | 'dine_in';
  /** Set only for a product_set trigger. */
  trigger_product_mode?: ProductSetMode;
  /** Products used by a product_set trigger. */
  trigger_product_ids?: string[];

  /** The platform's charge, not the store's own — settable only by a
   *  superuser, and once true, locked from an ordinary staff member's edit
   *  or delete (enforced server-side, see live-upskale-labs'
   *  requireSuperuserCaller). Every line it generates counts toward this
   *  store's weekly company-billing total. */
  is_company_level: boolean;
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  description?: string;
  logo_url?: string;
  currency: string;
  status: string;
  created_at: string;
  updated_at: string;

  /** How many live stores carry this brand, joined in on read. */
  locations: number;

  /** How many things are on its menu. Zero means "offer to import one". */
  items: number;
}

// --- a brand's menu ---------------------------------------------------------

/**
 * These mirror `internal/models/brand.go` in the tenant backend field for
 * field. Copied deliberately rather than guessed: the brand tables are not the
 * store tables, and inferring their shape from the URLs would have produced a
 * plausible editor that wrote the wrong keys.
 *
 * **A brand has no markup.** Store products carry both `price_cents` and a
 * derived `display_price_cents` and clients must render the second one; brand
 * products have only a price, because there is no store rate to derive a
 * display price from until the menu is copied into one.
 */

export interface BrandCategory {
  id: string;
  brand_id: string;
  name: string;
  description?: string;
  image_url?: string;
  sort_order: number;
  is_active: boolean;
  /** When it can be ordered in the app, "HH:MM" on the business's clock
   *  (migration 0072). Null ends are open; absent on an older API. */
  available_from?: string | null;
  available_until?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BrandAddonGroup {
  id: string;
  brand_id: string;
  name: string;
  description?: string;

  /** The selection rule: (1,1) is "pick one", (0,3) is "up to three". */
  min_select: number;
  max_select: number;

  /** Generated in Postgres from `min_select > 0`. Never written. */
  is_required: boolean;

  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BrandAddon {
  id: string;
  brand_addon_group_id: string;
  name: string;

  /** May be negative — "no cheese" can take money off. */
  price_delta_cents: number;

  is_default: boolean;
  is_available: boolean;

  /** Above 1 allows repeats: "double cheese". */
  max_quantity: number;
  sort_order: number;

  /** Choosing this option asks a follow-up question. */
  child_brand_group_id?: string;

  /** Whether anything from the brand's stock template is linked to it. */
  has_stock: boolean;

  created_at: string;
  updated_at: string;
}

export interface BrandProduct {
  id: string;
  brand_id: string;
  brand_category_id?: string;

  name: string;
  description?: string;
  image_url?: string;

  price_cents: number;
  compare_at_price_cents?: number;

  sku?: string;

  /** "Have we run out" — flipped many times a service. */
  is_available: boolean;

  /** "May strangers order this for delivery" — set once and left. */
  is_available_online: boolean;

  is_featured: boolean;
  no_markup: boolean;
  prep_time_minutes?: number;
  calories?: number;
  tags: string[];
  sort_order: number;
  /** When it can be ordered in the app, "HH:MM" on the business's clock
   *  (migration 0072). Null ends are open; absent on an older API. */
  available_from?: string | null;
  available_until?: string | null;
  created_at: string;
  updated_at: string;

  /** Which option groups hang off this item, in menu order. */
  addon_group_ids: string[];

  /** Whether anything from the brand's stock template is linked to it. */
  has_stock: boolean;
}

/**
 * A brand's own stock template.
 *
 * **No `stock_quantity`.** A brand does not trade, so there is nothing to
 * count — this is the definition a location's own ingredient is created from
 * when the brand is applied, not a level the brand itself keeps. See
 * `internal/models/brand.go`'s `BrandIngredient`.
 */
export interface BrandIngredient {
  id: string;
  brand_id: string;
  name: string;

  /** Free text: 'g', 'ml', 'each', 'loaf'. Shown beside a number, never read. */
  unit: string;

  /** A decimal string, not a number — see Ingredient for why. */
  low_stock_threshold: string | null;

  is_tracked: boolean;
  created_at: string;
  updated_at: string;
}

/** One line of a brand item's recipe: this item uses this much of that. */
export interface BrandRecipeItem {
  id: string;
  brand_ingredient_id: string;
  brand_product_id?: string;
  brand_addon_id?: string;
  quantity: string;
  created_at: string;

  /** Resolved for display, so a recipe reads as "200 g Chicken breast". */
  ingredient_name?: string;
  ingredient_unit?: string;
}

/** One line of a store item's recipe: this item uses this much of that —
 *  BrandRecipeItem's live counterpart, resolved from the item's own side of
 *  the join (contrast RecipeUse, resolved from the ingredient's side). */
export interface RecipeItem {
  id: string;
  ingredient_id: string;
  product_id?: string;
  addon_id?: string;
  service_kind?: string;
  /** Set only alongside a service_kind with more than one sellable variant
   *  (airtime: a network and a face value) — see migration 0061. Opaque:
   *  never parsed server-side, only ever compared for equality. */
  service_variant?: string;
  quantity: string;
  created_at: string;

  ingredient_name?: string;
  ingredient_unit?: string;
}

/** A brand's whole menu in one read. Flat lists, stitched by id. */
export interface BrandMenu {
  brand: Brand;
  categories: BrandCategory[];
  products: BrandProduct[];
  addon_groups: BrandAddonGroup[];
}

/**
 * A store's own live, nested menu — `GET /stores/{id}/menu`, the same read
 * a customer's own app makes. Used by the Builder (src/lib/builder) for
 * realistic preview data — a brand's menu (above) is a template with no
 * live availability or addon pricing attached.
 */
export interface Menu {
  store: Store;
  categories: MenuCategory[];
  uncategorised?: MenuProduct[];
}

export interface MenuCategory {
  id: string;
  name: string;
  description?: string;
  image_url?: string;
  products: MenuProduct[];
}

export interface MenuProduct {
  id: string;
  name: string;
  description?: string;
  image_url?: string;
  display_price_cents: number;
  is_available: boolean;
  addon_groups: MenuAddonGroup[];
}

export interface MenuAddonGroup {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  options?: MenuAddon[];
}

export interface MenuAddon {
  id: string;
  name: string;
  price_delta_cents: number;
  is_available: boolean;
}

/**
 * What a copy actually did, per table.
 *
 * `skipped` is not a failure: it counts rows the location already had from this
 * brand and which were left alone, which is how a shop picks up items added
 * since it opened.
 */
export interface CopyReport {
  categories: number;
  addon_groups: number;
  addons: number;
  ingredients: number;
  products: number;
  skipped: number;
}

/**
 * Whether a brand's name/description/image edits have reached the stores
 * already carrying it.
 *
 * Counted on the brand side — "3 products changed" — not the store side:
 * applying a rename to five locations at once is still one edit to look at
 * here, not five.
 */
export interface BrandSyncStatus {
  categories: number;
  addon_groups: number;
  addons: number;
  products: number;
  pending: boolean;
}

/** What a sync actually pushed, per table — the store-side count this time. */
export interface SyncReport {
  categories: number;
  addon_groups: number;
  addons: number;
  products: number;
}

// --- people -----------------------------------------------------------------

export interface StaffMember {
  user_id: string;
  role: StaffRole;
  display_name?: string;
  email?: string;
}

/**
 * One person's posting at one store.
 *
 * The cross-store staff screen lists PEOPLE rather than memberships, so each
 * person arrives with every post they hold — which is what makes "add them to
 * that shop too" a decision somebody can take without opening five stores in
 * turn to find out where they already work.
 */
export interface StaffPost {
  store_id: string;
  store_name: string;
  role: StaffRole;
}

/** One account, and everywhere it works. */
export interface StaffPerson {
  user_id: string;
  display_name?: string;
  email?: string;
  posts: StaffPost[];
}

/**
 * One till, open or hanging.
 *
 * `GET /admin/shifts/open` is the only place this crosses every store at
 * once — everywhere else a shift is scoped to one shop, because staff only
 * ever ask about their own. `store_name` and `currency` ride along only on
 * that read, for exactly that reason: a cross-store list can span shops
 * that do not price in the same currency, and a float of "500" means
 * nothing without it.
 */
export interface OpenShift {
  id: string;
  store_id: string;
  store_name?: string;
  currency?: string;
  user_id: string;
  cashier_name?: string;
  opened_at: string;
  opening_float_cents: number;
}

/** What one shift sold, split by how it was paid for. */
export interface ShiftTakings {
  orders: number;
  total_cents: number;
  cash_cents: number;
  card_cents: number;
  other_cents: number;
}

/**
 * One ingredient's movement over a session, by reason.
 *
 * `delta` is a string, not a number: the server's column is a decimal, and
 * parsing it as a float here would be the same rounding risk one layer later.
 */
export interface ShiftStockLine {
  ingredient_id: string;
  name: string;
  unit: string;
  reason: string;
  delta: string;
}

/**
 * One product's or counter service's total during a session — the other
 * half of {@link ShiftTakings}. `product_id` is absent for a counter service
 * (Cashback, Flash, an airtime voucher) and for a product since deleted.
 */
export interface ShiftItemLine {
  product_id?: string;
  name: string;
  quantity: number;
  total_cents: number;
}

/** One person's stretch on one till — the history half of {@link OpenShift}. */
export interface Shift {
  id: string;
  store_id: string;
  user_id: string;
  opened_at: string;
  closed_at?: string;
  opening_float_cents: number;
  counted_cash_cents?: number;
  notes?: string;
  cashier_name?: string;
  takings?: ShiftTakings;
}

/** A shift's full handover: takings, what was sold, what moved on the
 * shelves, and the cash count — what a cashier sees when cashing out, and
 * what an owner or superuser can look back at afterwards. */
/** One address suggestion (GET /places/autocomplete): no coordinates yet. */
export interface PlacePrediction {
  place_id: string;
  main_text: string;
  secondary_text: string;
}

/** A suggestion resolved to a point (GET /places/details). */
export interface PlaceDetails {
  place_id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface ShiftSummary {
  shift: Shift;
  takings: ShiftTakings;
  stock: ShiftStockLine[];
  items: ShiftItemLine[];
  expected_cash_cents: number;
  variance_cents?: number;
}

export type DriverStatus = 'offline' | 'available' | 'busy' | 'suspended';

export interface Driver {
  id: string;
  user_id?: string;
  /** The account's sign-in address — present only for a superuser caller. */
  email?: string;
  name: string;
  phone: string;
  vehicle_type?: string;
  vehicle_registration?: string;
  vehicle_make?: string;
  vehicle_model?: string;
  vehicle_color?: string;
  status: DriverStatus;
  latitude?: number;
  longitude?: number;
  location_updated_at?: string;
  rating: number;
  rating_count: number;
}

// --- trade ------------------------------------------------------------------

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'failed';

export type FulfilmentType = 'delivery' | 'collection' | 'counter';

export interface Order {
  id: string;
  order_number: string;
  store_id: string;
  store_name?: string;
  customer_name: string;
  customer_phone: string;
  status: OrderStatus;
  payment_status: string;
  payment_method?: string;
  fulfilment_type: FulfilmentType;
  channel: string;
  currency: string;

  /** Every amount is in minor units. Never a float — see lib/money.ts. */
  subtotal_cents: number;
  delivery_fee_cents: number;
  tax_cents: number;
  discount_cents: number;
  tip_cents: number;
  total_cents: number;

  driver_name?: string;
  delivery_city?: string;
  placed_at?: string;
  /** When it was taken: what the stats' days and the Overview's hours count by. */
  created_at?: string;
  delivered_at?: string;
  cancelled_at?: string;
  cancellation_reason?: string;
}

/**
 * A delivery offered to a driver.
 *
 * An order has several of these over its life — offered, declined, offered
 * again — and the list is the honest answer to "why is this still sitting
 * here": not that nobody looked at it, but that three people said no.
 */
/** One line of an order, as GET /orders/{id} returns it: what was bought,
 *  snapshotted at the time (models.OrderItem). */
export interface OrderLine {
  product_name: string;
  quantity: number;
  unit_price_cents: number;
  addons_total_cents: number;
  line_total_cents: number;
  notes?: string;
  addons?: { addon_group_name: string; addon_name: string; quantity: number; price_delta_cents: number }[];
}

/** An order with its lines: GET /orders/{id} (by id or order number). */
export interface OrderWithLines extends Order {
  items?: OrderLine[];
}

export type AssignmentStatus =
  | 'offered'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'cancelled';

export interface Assignment {
  id: string;
  order_id: string;
  driver_id: string;
  driver_name?: string;
  status: AssignmentStatus;
  offered_at: string;
  responded_at?: string;
}

/**
 * A session minted for a driver by an administrator.
 *
 * **A credential, and short-lived on purpose.** The point of the route is that
 * somebody at the counter can hand a new driver a signed-in phone without
 * knowing their password, so the dashboard shows this once and never stores it.
 */
export interface DriverSession {
  token: string;
  expires_at?: string;
}

/**
 * One row of a breakdown: "delivered: 41".
 *
 * **`key` and `label` are not the same thing, and the difference matters most
 * where it is least visible.** For `by_store` the key is a store UUID and the
 * label is the shop's name, so rendering the key puts a row of identifiers on
 * screen. The server resolves the name for exactly this reason; use it.
 *
 * The count field is `orders`, not `count` — reading the wrong one yields
 * `undefined`, which formats as NaN rather than failing.
 */
export interface StatBucket {
  key: string;
  label: string;
  orders: number;
  revenue_cents: number;
}

export interface OrderStats {
  orders: number;
  revenue_cents: number;
  markup_cents: number;
  delivery_fee_cents: number;
  tip_cents: number;
  customers: number;
  average_order_cents: number;
  by_status: StatBucket[];
  by_fulfilment_type: StatBucket[];
  by_payment_method: StatBucket[];
  by_channel: StatBucket[];
  by_store: StatBucket[];
  by_day: StatBucket[];
  /**
   * The best sellers: the 25 items most bought by quantity, from their order
   * lines, counting only orders that went ahead. Absent from a server older
   * than the field.
   */
  by_product?: ProductBucket[];
  /** Who was on the till (by the shift's cashier), and who carried it.
   *  Absent from a server older than the fields. */
  by_staff?: StatBucket[];
  by_driver?: StatBucket[];
  /** Each driver's deliveries side by side. */
  drivers?: DriverPerformance[];
}

/** One driver's deliveries in a period. */
export interface DriverPerformance {
  key: string;
  label: string;
  orders: number;
  delivered: number;
  revenue_cents: number;
  tip_cents: number;
  delivery_fee_cents: number;
  /** Placed to delivered, over the delivered ones; 0 with none. */
  average_minutes: number;
}

/** One item's sales in a period: in how many orders, how many, and what for. */
export interface ProductBucket {
  key: string;
  label: string;
  orders: number;
  quantity: number;
  revenue_cents: number;
}

/**
 * One tracked ingredient's period, from GET /admin/stock/usage: what the
 * sales used, what was wasted and received, what's on hand and how many days
 * that lasts. Quantities are decimal strings, as on Ingredient.
 */
export interface StockUsage {
  ingredient_id: string;
  store_id: string;
  store_name: string;
  name: string;
  unit: string;
  on_hand: string;
  low_stock_threshold: string | null;
  low: boolean;
  used: string;
  wasted: string;
  received: string;
  days_left: string | null;
}

export interface StockUsageReport {
  from: string;
  to: string;
  items: StockUsage[];
}

/**
 * A store's own stock — what BrandIngredient above is a starting template
 * for, once a shop is actually trading. Same field names as
 * `internal/models/ingredient.go`'s `Ingredient`.
 */
export interface Ingredient {
  id: string;
  store_id: string;
  name: string;

  /** Free text: 'g', 'ml', 'each', 'loaf'. Shown beside a number, never read. */
  unit: string;

  /** A decimal string, not a number — NUMERIC(14,3) on the wire. Arithmetic
   *  on it belongs on the server; see src/lib/decimal.ts. */
  stock_quantity: string;

  /** Null means nobody has set one — not the same as zero ("warn only when
   *  it is gone"). */
  low_stock_threshold: string | null;

  /** Whether a sale deducts from it. */
  is_tracked: boolean;

  /** Which menu items consume this — populated by the list endpoint only.
   *  Absent, not an empty array, when there are none: the Go side tags it
   *  `omitempty`, so an ingredient with nothing linked has no key at all. */
  used_by?: RecipeUse[];

  created_at: string;
  updated_at: string;
}

/** One item that consumes an ingredient, from the ingredient's own side of
 *  the recipe join — see `internal/models.RecipeUse`. */
export interface RecipeUse {
  recipe_item_id: string;
  /** Exactly one of these three is set. */
  product_id?: string;
  addon_id?: string;
  /** 'cashback', 'flash', or 'airtime' — a counter sale linked the same way
   *  a product or addon is, for a shop that buys and sells it down like any
   *  other stock (airtime, say). */
  service_kind?: string;
  /** Set only alongside a service_kind with more than one sellable variant
   *  (airtime: a network and a face value) — see migration 0061. Opaque on
   *  the wire; this console built the key in the first place (see the
   *  AIRTIME_NETWORKS/AIRTIME_AMOUNTS_CENTS constants), so it reformats it
   *  for display itself rather than trusting a server-side label. */
  service_variant?: string;
  name: string;
  quantity: string;
}

/** What the stock_movements CHECK accepts from a client — 'sale' is written
 *  by the server when an order is made and is never a valid request. */
export type StockReason = 'received' | 'wastage' | 'count' | 'adjustment';

/** One change to a count, and why — `internal/models.StockMovement`. */
export interface StockMovement {
  id: string;
  ingredient_id: string;
  ingredient_name?: string;
  delta: string;
  reason: StockReason;
  order_id?: string;
  order_number?: string;
  note?: string;
  created_by?: string;
  created_at: string;
}

// --- envelopes --------------------------------------------------------------

/** Every list on this API comes back the same way. */
export interface Page<T> {
  data: T[];
  next_cursor: string | null;
}

/**
 * The business's PayFast account (GET/PATCH /admin/payments/payfast,
 * migration 0069): what online payment in its apps is paid into. The
 * passphrase is never sent back, only whether one is set.
 */
export interface PayFastSettings {
  merchant_id: string;
  merchant_key: string;
  passphrase_set: boolean;
  /** PayFast's test environment: no real money moves. */
  sandbox: boolean;
  enabled: boolean;
  /** Switched on, with the merchant details to take money with. */
  ready: boolean;
  updated_at: string;
}

/** A PATCH of the settings: an absent key leaves a field alone. None may be null. */
export interface PayFastPatch {
  merchant_id?: string;
  merchant_key?: string;
  passphrase?: string;
  sandbox?: boolean;
  enabled?: boolean;
}

/**
 * The business's Yoco account (GET/PATCH /admin/payments/yoco, migration
 * 0081): online payment through Yoco's Checkout API. The secret key is never
 * sent back, only its last four; `test` is a sk_test_ key.
 */
export interface YocoSettings {
  enabled: boolean;
  has_secret_key: boolean;
  secret_key_hint?: string;
  test: boolean;
  /** The server registered its webhook with Yoco: payments can be confirmed. */
  webhook_registered: boolean;
  ready: boolean;
  updated_at: string;
}

export interface YocoPatch {
  secret_key?: string;
  enabled?: boolean;
}

/**
 * The business's iKhokha account (GET/PATCH /admin/payments/ikhokha,
 * migration 0081): payment links through the iK Pay API. The app secret is
 * never sent back, only whether one is set.
 */
export interface IKhokhaSettings {
  app_id: string;
  has_app_secret: boolean;
  enabled: boolean;
  ready: boolean;
  updated_at: string;
}

export interface IKhokhaPatch {
  app_id?: string;
  app_secret?: string;
  enabled?: boolean;
}

export type OnlineProviderName = 'payfast' | 'yoco' | 'ikhokha';

/** Which provider "Pay online" goes through (GET /admin/payments/provider),
 *  and each one's state. Absent on a server older than 0081 (PayFast only). */
export interface OnlineProvider {
  provider: OnlineProviderName;
  providers: Record<OnlineProviderName, { ready: boolean; test: boolean; available: boolean }>;
}
