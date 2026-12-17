/**
 * The control plane's contract.
 *
 * These types are the agreement between this app and `upskale-backend`. They
 * describe the CONTROL plane only — accounts, businesses, instances — and
 * deliberately carry nothing about what is inside a tenant's database. The
 * control plane knows an instance exists, where it lives and whether it is
 * healthy; it does not know what is on the menu. See UPSKALE_LABS.md.
 */

export interface Account {
  id: string;
  email: string;
  name: string | null;
  /** False for an account made through Google until a password is set. */
  has_password?: boolean;
  /** Its profile picture (control plane migration 0037); null or absent for
   *  none, and the initials show instead. */
  avatar_url?: string | null;
}

/** A shop, a chain, a franchise — whoever is buying. */
export interface Business {
  id: string;
  name: string;
  slug: string;
  tier: Tier;
  /** A business, or a developer's workspace (upskale-backend migration 0023). */
  kind?: 'business' | 'developer';
  /** Its plan, on the businesses an account belongs to ("" or absent: none). */
  plan?: BillingPlan | '';
  /** A plan it asked for that Upskale hasn't set yet: Enterprise, from sign-up. */
  requested_plan?: 'negotiated' | null;
  created_at: string;

  /** Which of driver/till/manager/customer this business has bought — see
   *  live-upskale-labs' ENABLED_MODULES. `[]` means none set yet, which the
   *  tenant treats as every module enabled rather than every module off. */
  enabled_modules: Module[];

  /** Which vendor the storefront prompt console calls on this business's
   *  behalf — see upskale-backend's internal/llm. Defaults to "anthropic"
   *  for a business that has never changed it. */
  llm_provider: LLMProvider;
}

export type LLMProvider = 'anthropic' | 'openai' | 'gemini';

export interface SetLLMProviderRequest {
  llm_provider: LLMProvider;
}

/** Which providers a business has its own API key stored for — never the
 *  key material itself, which never leaves upskale-backend once saved. */
export interface LLMCredentialStatus {
  anthropic: boolean;
  openai: boolean;
  gemini: boolean;
}

/** Three-state per field, matching upskale-backend's optional.Field: an
 *  absent key leaves that provider's stored key alone, `null` clears it,
 *  a string replaces it. Only send the providers actually changing. */
export interface SetLLMCredentialsRequest {
  anthropic_api_key?: string | null;
  openai_api_key?: string | null;
  gemini_api_key?: string | null;
}

export type Tier = 'starter' | 'growth' | 'scale';

/** A feature area a tenant deployment can be gated on. Kept as a literal
 *  union rather than imported from anywhere, matching how upskale-backend's
 *  own validModules is its own small copy rather than a shared package. */
export type Module = 'driver' | 'till' | 'manager' | 'customer';

export interface SetBusinessModulesRequest {
  modules: Module[];
}

/** What this account may do in one business. */
export type MembershipRole = 'owner' | 'admin' | 'member';

export interface Membership {
  business: Business;
  role: MembershipRole;
}

/**
 * Where an instance is in the sequence.
 *
 * **`migrating` is a state we watch, not a step we run.** The tenant's backend
 * applies its own embedded migrations on first boot, so the worker's job there
 * is to poll `/health/schema` until it answers — which is also why an instance
 * can sit in this state for a while without anything being wrong.
 */
export type InstanceState =
  | 'requested'
  | 'creating_project'
  | 'creating_database'
  | 'deploying'
  | 'migrating'
  | 'ready'
  | 'failed';

export interface Instance {
  id: string;
  business_id: string;
  name: string;

  /** Its reference within the shop: URL-safe, and half of the unique key.
   *  Renaming an instance does not move it. */
  slug: string;
  state: InstanceState;

  /** Where it runs: its own server (Enterprise), or the shared instance (Startup). */
  placement?: 'dedicated' | 'shared';

  /** Where the tenant's backend answers. Null until it has an address. */
  url: string | null;

  /** The schema version the instance reports. Null until it is `ready`. */
  migration_version: number | null;

  /** Why it stopped, when the state is `failed`. Kept so a retry can be
   *  informed rather than hopeful. */
  last_error: string | null;

  /**
   * What the instance's first administrator signs in with.
   *
   * **Shown once and then forgotten.** A freshly built instance has no admin
   * and no way to gain one over HTTP, so provisioning creates the owner an
   * account and parks the password here until they have been shown it. Null on
   * every instance whose owner has acknowledged it, which is the normal state.
   */
  bootstrap_password: string | null;

  created_at: string;
  ready_at: string | null;
}

/**
 * A short-lived, single-use code a device redeems for this instance's
 * address — see upskale-manager's DevicePairingScreen. Read off this screen
 * and typed into the device; never a credential, and never reusable once
 * either the device or the clock gets to it first.
 */
export interface PairingCode {
  code: string;
  expires_at: string;
  created_at: string;
  /** Set only when a superuser chose a role when minting this code — see
   * DEVICE_ROLES. Absent for an unscoped code, which falls back to
   * upskale-manager's own DeviceSetupScreen. */
  role?: string;
  store_id?: string;
  store_name?: string;
}

/**
 * A device that has redeemed a pairing code for this instance — the durable
 * record [PairingCode] itself does not keep, since a code is forgotten the
 * moment it's used. `paired_via_code` is what a device-pairing screen
 * matches against its own code to know when it's the one that just got
 * redeemed.
 */
export interface PairedDevice {
  id: string;
  name: string;
  paired_via_code: string;
  paired_at: string;
  revoked_at: string | null;
  role?: string;
  store_id?: string;
  store_name?: string;
}

/**
 * One file already sitting in the instance's bucket — read straight off GCS,
 * not a database row. `name` is bare (relative to the instance's own prefix
 * in the bucket) and is what identifies it to deleteInstanceMedia.
 */
export interface MediaItem {
  name: string;
  url: string;
  size: number;
  content_type: string;
  uploaded_at: string;
  /** The folder it's filed in (control plane migration 0036); null or
   *  absent for none. */
  folder_id?: string | null;
}

/**
 * A folder of an instance's images: a label kept by the control plane, not a
 * path in the bucket, so filing an image never changes its URL.
 */
export interface MediaFolder {
  id: string;
  name: string;
  /** How many images are in it. */
  count: number;
  created_at: string;
}

/**
 * What a device can be paired as — upskale-manager's own DeviceRole
 * vocabulary, not this dashboard's `Module` (a business-wide purchase
 * concept that includes `customer` and has no `kitchen`/`coordinator`).
 * Wire values match `DeviceRole`'s Dart enum names exactly, so the manager
 * app can parse one straight off the redeem response.
 */
export const DEVICE_ROLES = [
  { value: 'counter', label: 'Till' },
  { value: 'kitchen', label: 'Kitchen' },
  // A screen for customers: their orders preparing, then ready (the console's Display mode).
  { value: 'display', label: 'Order display' },
  { value: 'coordinator', label: 'Coordinator' },
  { value: 'driver', label: 'Driver phone' },
  { value: 'manager', label: 'Manager' },
] as const;

export type DeviceRoleValue = (typeof DEVICE_ROLES)[number]['value'];

/** Which device roles are bound to one store before anyone signs in —
 * matches upskale-manager's `DeviceRole.needsStoreUpFront`. */
export const ROLE_NEEDS_STORE: Record<DeviceRoleValue, boolean> = {
  counter: true,
  kitchen: true,
  display: true,
  coordinator: false,
  driver: false,
  manager: false,
};

export interface Session {
  token: string;
  expires_at: string;
  account: Account;
}

export interface SignupRequest {
  email: string;
  password: string;
  name?: string;
  /** A business made with the account. Optional: a developer account has
   *  none, and a business account can make its business as the next step. */
  business_name?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface CreateInstanceRequest {
  name: string;
  firebase_project_id: string;
  fcm_service_account_json: string;
}

/** The shape of an error body, matching the tiptap backend's convention. */
export interface ApiErrorBody {
  error: string;
  message: string;
  fields?: Record<string, string>;
}

/**
 * One line of an instance's provisioning trail.
 *
 * **Written before the call it describes**, which is what makes it readable
 * after a crash: an `attempted` with no `succeeded` after it is not a hole in
 * the record, it is the step that did not come back.
 */
export interface ProvisioningEvent {
  id: number;
  step: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  detail: string | null;
  created_at: string;
}

export interface RenameInstanceRequest {
  name: string;
}

/**
 * Firebase's push-notification credentials, sent straight through.
 *
 * Write-only on purpose: the server never stores or returns these, so there
 * is nothing to prefill a form with — only a blank one to fill in again.
 */
export interface SetFirebaseVariablesRequest {
  firebase_project_id: string;
  fcm_service_account_json: string;
}

export interface CreateBusinessRequest {
  name: string;
  /** "developer" makes a developer's workspace: their Studio billing, never an instance. */
  kind?: 'business' | 'developer';
}

/**
 * What the control plane can actually do at the moment.
 *
 * Every credential it is missing degrades a feature instead of stopping the
 * server, so a dashboard showing "Queued" forever needs a way to tell "the
 * worker is busy" from "there is no Railway token on this server".
 */
export interface Health {
  status: string;
  env: string;
  database: boolean;
  auth: boolean;
  provisioning: boolean;
  /** "redis" when shared across server instances, "memory" per process. */
  cache?: 'redis' | 'memory';
  rate_limit?: 'redis' | 'memory';
}

/**
 * A tenant store's own copy of client apps/storefront-template — its own
 * GitHub repository, built by Railway the same way the tenant's backend
 * already is. See internal/frontend on the control plane.
 */
export type StorefrontDeploymentState =
  | 'requested'
  | 'creating_repo'
  | 'deploying'
  | 'building'
  | 'ready'
  | 'failed';

export interface StorefrontDeployment {
  id: string;
  instance_id: string;
  store_id: string;
  /** Names the repo/service — chosen here, not read back from the store,
   *  since this control plane has no credential for the tenant's own
   *  database (see root CLAUDE.md's "The control plane never touches
   *  tenant data"). */
  slug: string;
  state: StorefrontDeploymentState;

  repo_owner?: string;
  repo_name?: string;
  repo_full_name?: string;
  default_branch: string;

  /** Where the storefront answers. Null until it has an address. */
  url?: string;
  main_commit_sha?: string;
  test_commit_sha?: string;

  /** A second Railway service tracking the "test" branch — the prompt
   *  console's live preview. Absent until deployPreview best-effort stands
   *  it up; a storefront is fully usable without one. */
  preview_url?: string;

  /** sdk_version is best-effort bookkeeping, set only when an update PR
   *  is opened. update_pr_url is the real "an update is pending" signal —
   *  absent means none is open. See upskale-backend's
   *  internal/server/storefront_update.go. */
  sdk_version?: string;
  update_pr_url?: string;

  last_error?: string;
  created_at: string;
  ready_at?: string;
}

export interface CreateStorefrontDeploymentRequest {
  store_id: string;
  slug: string;
}

/** Mirrors ProvisioningEvent — see its own doc comment. */
export interface StorefrontDeploymentEvent {
  id: number;
  step: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  detail: string | null;
  created_at: string;
}

/**
 * The prompt console — see upskale-backend's internal/server/
 * storefront_prompt.go. Edits from a prompt land on the storefront
 * repository's "test" branch; Publish is the only action that moves the
 * default branch Railway actually watches.
 */
export interface PromptStorefrontRequest {
  message: string;
  /** Narrows the model's context to one page — see StorefrontPage. Omit for
   *  the old whole-tree behavior, still useful for a change that spans
   *  more than one page. */
  path?: string;
}

export interface PromptStorefrontResponse {
  message: string;
  changed_paths: string[] | null;
}

/** One route the storefront answers — an option in the "which page are
 *  you editing?" picker. label is a human name derived server-side from
 *  the route's file name (e.g. "Orders / {orderId}"). */
export interface StorefrontPage {
  path: string;
  label: string;
}

/**
 * One turn of the prompt console's chat — durable, so the Design screen
 * shows history across visits and rollback has something to target.
 * `commit_sha` is absent on a turn where the model made no file edits;
 * only a turn with one can be rolled back to. See migration 0012.
 */
export interface StorefrontPrompt {
  id: string;
  storefront_deployment_id: string;
  message: string;
  response: string;
  changed_paths: string[];
  commit_sha?: string;
  created_at: string;
}


/** One Studio project as the control plane stores it (migration 0014). The
 * document is the client's project JSON, without its accountId: ownership is
 * the signed-in account. `version` is what a write must name to replace it. */
export interface StoredStudioProject {
  id: string;
  document: unknown;
  version: number;
  updated_at: string;
}

/** The account's Studio state that isn't a project. Version 0: none yet. */
/** A component asked for in Studio's Library (upskale-backend migration 0039). */
export interface ComponentRequestBody {
  name: string;
  /** What it's for: what it shows, and what it does. */
  purpose: string;
  /** A web address (https) to look at, such as a site that has one. */
  example?: string;
}
export interface ComponentRequest extends Required<ComponentRequestBody> {
  id: string;
  account_email: string;
  status: "open" | "done" | "declined";
  created_at: string;
}

export interface StoredStudioState {
  document: { library?: string[] };
  version: number;
}

export interface StudioProjectsResponse {
  projects: StoredStudioProject[];
  state: StoredStudioState;
}

/**
 * Duet Studio's Flutter compile: what `POST /v1/studio/flutter/compile`
 * takes and returns. The compiler lives in upskale-backend (internal/studio);
 * Studio zips `files` for download.
 */
export interface StudioCompileRequest {
  /** The project as Studio stores it: sources, pages, components and config. */
  project: {
    name: string;
    description?: string;
    source: string;
    pages?: { id: string; name: string; path: string; source: string }[];
    shellSource?: string;
    entryPageId?: string;
    componentSources?: Record<string, string>;
    /** lib.duet, with the project's packages' lets. */
    libSource?: string;
    /** "dart": a project converted to Dart, whose dartProject (path → file) is built as it is. */
    language?: "dart";
    dartProject?: Record<string, string>;
    config?: unknown;
  };
  /** The instance whose API the app talks to; omitted for sample data. */
  instanceId?: string;
}

export interface StudioCompiledFile {
  /** The path inside the project, e.g. "lib/main.dart". */
  name: string;
  type: 'dart' | 'yaml' | 'markdown' | 'text';
  content: string;
}

export interface StudioCompileDiagnostic {
  documentId: string;
  code: string;
  severity: 'error' | 'warning';
  message: string;
  /** UTF-16 offsets into the document's source, as the editor counts them. */
  from: number;
  to: number;
}

export interface StudioCompileResult {
  version: string;
  success: boolean;
  files: StudioCompiledFile[];
  diagnostics: StudioCompileDiagnostic[];
  documents: { documentId: string; className: string; name: string }[];
  entryClass: string | null;
  /** The folder the files unzip into, and the zip's name. */
  archiveName: string;
}

// --- Upskale's own billing (upskale-backend migration 0016) ---------------

/**
 * The plans (upskale-backend migrations 0023, 0024). startup: US$15 a month
 * in advance after a 14-day trial. developer: a US$5 base a month towards
 * build minutes, then each OS at GitHub's price + 10%, in arrears. negotiated (Enterprise, "Contact us"): weekly, on company
 * charges. business is the retired plan, seen only on old invoices.
 */
export type BillingPlan = 'negotiated' | 'startup' | 'developer' | 'business';

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'void';

export interface InvoiceLine {
  kind: 'company_charges' | 'hosting' | 'adjustment';
  description: string;
  instance_id: string | null;
  amount_cents: number;
  detail?: unknown;
}

export interface InvoicePayment {
  id: string;
  provider: 'paystack' | 'payfast' | 'manual';
  provider_ref: string;
  amount_cents: number;
  status: 'complete' | 'failed' | 'pending' | 'cancelled';
  received_at: string;
}

export interface Invoice {
  id: string;
  business_id: string;
  business_name: string;
  plan: BillingPlan;
  /** YYYY-MM-DD, inclusive. */
  period_start: string;
  /** YYYY-MM-DD, exclusive. */
  period_end: string;
  currency: string;
  status: InvoiceStatus;
  number: string | null;
  subtotal_cents: number;
  vat_cents: number;
  total_cents: number;
  paid_cents: number;
  issued_at: string | null;
  due_at: string | null;
  paid_at: string | null;
  created_at: string;
  lines?: InvoiceLine[];
  payments?: InvoicePayment[];
}

/** One instance's company charges this week, live from the instance. */
export interface WeeklyInstanceCharges {
  instance_id: string;
  name: string;
  slug: string;
  error?: string;
  stores?: { store_id: string; store_name: string; currency: string; total_cents: number }[];
}

/** One instance's Railway usage this month, in Railway's units. */
export interface HostingUsage {
  instance_id: string;
  instance_name: string;
  /** CPU_USAGE (vCPU-minutes), MEMORY_USAGE_GB and DISK_USAGE_GB (GB-minutes), NETWORK_TX_GB (GB). Exact decimals. */
  metrics: Record<string, string>;
  /** What it comes to so far, markup included; absent without an exchange rate. */
  estimate_cents?: number;
}

export interface BusinessBilling {
  /** Null until Upskale sets the business's plan; nothing is billed before then. */
  plan: BillingPlan | null;
  currency: string;
  markup_bp: number;
  current: {
    period_start: string;
    period_end: string;
    instances: (WeeklyInstanceCharges | HostingUsage)[];
    /** Startup: its month, in the agreement's currency. */
    price_cents?: number;
    /** Startup: still in its free trial (no period yet). */
    in_trial?: boolean;
    /** Developer: build minutes this month by runner OS, the base fee, and
     *  what the month comes to so far (the base, or builds past it). */
    build_minutes?: Partial<Record<'linux' | 'windows' | 'macos', number>>;
    base_cents?: number;
    estimate_cents?: number;
  };
  /** Startup: when the trial ends and billing starts. */
  trial_ends_at?: string | null;
  /** read_only while a Startup invoice is unpaid past its grace. */
  access?: 'active' | 'read_only';
  invoices: Invoice[];
  /** Invoices can be paid by card (Paystack is set up). */
  card_payments: boolean;
  /** A card can be saved here (Paystack and the credential key both set up). */
  cards_available?: boolean;
  payment_method?: PaymentMethod;
}

/** A Paystack transaction the API opened for what is owed on an invoice. */
export interface PaystackCheckout {
  /** Opens Paystack's popup on this transaction. */
  access_code: string;
  /** Paystack's own checkout page: the fallback when the popup can't load. */
  authorization_url: string;
  reference: string;
}

/** What verifying a Paystack reference found, and the invoice after it. */
export interface PaystackVerification {
  payment_status: string;
  invoice: Invoice;
}

/** A business's measured usage per backend per UTC day (GET /v1/businesses/{id}/usage/daily). */
export interface DailyUsage {
  currency: string;
  markup_bp: number;
  /** False without an exchange rate on the server: no costs. */
  priced: boolean;
  days: import('../lib/usage').UsageDay[];
}

// --- Two-factor authentication (upskale-backend migration 0019) -----------

/**
 * What sign-in answers instead of a session when the account has two-factor
 * on: a short-lived challenge that POST /v1/auth/two-factor exchanges, with
 * a code, for the session.
 */
export interface TwoFactorChallenge {
  two_factor_required: true;
  challenge: string;
  expires_at: string;
}

export const isTwoFactorChallenge = (result: object): result is TwoFactorChallenge =>
  'two_factor_required' in result && (result as TwoFactorChallenge).two_factor_required === true;

export interface TwoFactorStatus {
  enabled: boolean;
  recovery_codes_left: number;
  /** False when the server can't seal secrets (no credential key): it can't be set up. */
  available: boolean;
  /** Show the prompt to turn it on: off, and not put off in the last 30 days. */
  prompt: boolean;
}

export interface TwoFactorSetup {
  secret: string;
  otpauth_url: string;
}

/** A business's saved card (a Paystack authorization): never the card itself. */
export interface PaymentMethod {
  saved: boolean;
  /** Charged automatically on each invoice's due date: the business's choice. */
  auto_charge: boolean;
  saved_at: string | null;
  /** What Paystack reports of the card: "visa", "4081", "12/2030". Empty for none. */
  brand?: string;
  last4?: string;
  expiry?: string;
}

// --- A business's storefront (upskale-backend migration 0025) --------------

export type StorefrontBuildStatus = 'queued' | 'building' | 'succeeded' | 'failed';

/** One storefront build: a store template built with the business's settings. */
export interface StorefrontBuild {
  id: string;
  business_id: string;
  instance_id: string;
  template_id: string;
  template_title: string;
  app_name: string;
  /** What it built: the website, the Android or iOS app, or both web and Android (builds from before they were per platform). */
  platform: 'web' | 'android' | 'ios' | 'all';
  /** The Android version code this build carries (Play needs each one higher). */
  version_code: number | null;
  status: StorefrontBuildStatus;
  error: string | null;
  /** What it produced: "web" (the site's files) and "android" (the APK), each a zip. */
  artifacts: { id: number; name: string; size: number }[];
  created_at: string;
  finished_at: string | null;
  /** Built on the business's own computer (the desktop app), not in the cloud. */
  local?: boolean;
  /** Where a website build went live. */
  web_url?: string | null;
}

/** The storefront website's metadata: its <head> (upskale-backend migration 0034). */
export interface StorefrontWebMeta {
  title?: string;
  description?: string;
  keywords?: string;
  image_url?: string;
  image_alt?: string;
  site_name?: string;
  /** An X handle, "@tiptap". */
  twitter_handle?: string;
  /** False keeps it out of search engines. */
  indexable?: boolean;
  /** False asks search engines not to follow its links. */
  follow?: boolean;
  /** "en_ZA". */
  locale?: string;
  google_verification?: string;
  bing_verification?: string;
  business?: StorefrontWebBusiness;
  /** Where it lives: set by each build (0035), never saved from here. */
  site_url?: string;
}

/** The business as search engines read it (schema.org structured data). */
export interface StorefrontWebBusiness {
  type?: string;
  phone?: string;
  email?: string;
  street?: string;
  city?: string;
  region?: string;
  postal_code?: string;
  country?: string;
  /** "R" to "RRRR". */
  price_range?: string;
  cuisine?: string;
  /** Its profiles elsewhere (Facebook, Instagram…). */
  same_as?: string[];
}

/** One job of a build's run on GitHub ("Web", "Android", "iOS"), and its steps. */
export interface StorefrontBuildJob {
  id: number;
  name: string;
  status: "queued" | "in_progress" | "completed" | string;
  /** success, failure, cancelled… once completed. */
  conclusion: string;
  steps: { number: number; name: string; status: string; conclusion: string }[];
}

export interface StorefrontBuildLogs {
  /** Built on the business's own computer: its log stayed there. */
  local: boolean;
  jobs: StorefrontBuildJob[];
}

/** A line of a Railway log. */
export interface RailwayLogLine {
  timestamp: string;
  message: string;
  severity?: string;
}

/** The website's latest deployment on Railway, and Railway's logs for it. */
export interface StorefrontWebDeployment {
  deployment: { id: string; status: string; created_at: string } | null;
  /** Railway building the site's image. */
  build_logs: RailwayLogLine[];
  /** The site running (Caddy). */
  deploy_logs: RailwayLogLine[];
}

/** A DNS record a domain needs, and whether it's there yet. */
export interface StorefrontDNSRecord {
  type: string;
  /** The host: "@" for the domain itself. */
  name: string;
  value: string;
  /** What the domain's DNS has now. */
  current: string;
  set: boolean;
}

/** One of the website's domains, as Railway has it. */
export interface StorefrontDomain {
  name: string;
  /** Railway has it, and its certificate is issued. */
  verified: boolean;
  /** Its DNS doesn't have every record yet. */
  misconfigured: boolean;
  /** What to add at the domain's DNS. */
  records: StorefrontDNSRecord[];
  /** The business's own (not its Railway address). */
  own: boolean;
}

export interface StorefrontDomains {
  web_url: string | null;
  /** Whether websites are hosted (the Railway hosting project is set up on the server). */
  hosting: boolean;
  domains: StorefrontDomain[];
}

/** The business's iOS app and App Store Connect key; the key itself is never read back. */
export interface StorefrontIOSApp {
  bundle_id: string;
  team_id: string;
  key_id: string;
  issuer_id: string;
  build_number: number;
  /** Each build goes to TestFlight. */
  upload: boolean;
  updated_at: string;
}

/** What the business's Android app is published as (upskale-backend migration 0026). */
/** A business's own app settings (upskale-backend's storefront_apps). */
export interface StorefrontAppSettings {
  app_name: string | null;
  version_name: string | null;
  theme_color: string | null;
  has_icon: boolean;
  icon_updated_at: string | null;
  /** The business's own words, for the template text_template_id: what the template says → what it should say. */
  text_template_id: string | null;
  text_overrides: Record<string, string>;
  /** Its own colours for the same template: palette role → #rrggbb. */
  color_overrides: Record<string, string>;
  android: StorefrontAndroidApp | null;
  /** The design the business picked (or, from before picking, its first
   *  build's); null before it has one. */
  template_id: string | null;
  /** The website's metadata, and its address once deployed. Absent on an older server. */
  web_meta?: StorefrontWebMeta;
  web_url?: string | null;
  /** template_id again when it can't change: every plan but Enterprise. */
  locked_template_id: string | null;
}

export interface StorefrontAndroidApp {
  /** Its id on Google Play: the same on every build. */
  application_id: string;
  /** The upload key's certificate SHA-256, for Play Console and Maps key restrictions. */
  cert_sha256: string;
  last_version_code: number;
  created_at: string;
}

/** A website secret, by name: its value is never sent back. */
export interface WebsiteSecret {
  name: string;
  updated_at: string;
}

/** The storefront website's source, as Deploy would build it now. */
export interface StorefrontWebSource {
  /** react: the Vite + React + TanStack site, always for a Duet project; flutter: a Dart project's, for [reason]. */
  engine: 'react' | 'flutter';
  reason?: string;
  /** The React project's files, by path; none when its pages can't be built for the web (see diagnostics), or the website is Flutter's. */
  files: { name: string; content: string }[];
  diagnostics: StudioCompileDiagnostic[];
}

export interface CreateStorefrontBuildRequest {
  template_id: string;
  template_title: string;
  app_name: string;
  /** The business's only store: the app opens straight on its menu. */
  store_id?: string;
  /** What to build. */
  platform: 'web' | 'android' | 'ios';
  /** Built by the desktop app on this computer: the answer carries the source's link. */
  local?: boolean;
  /** The template as Studio stores it; built, never edited. */
  project: StudioCompileRequest['project'];
}
