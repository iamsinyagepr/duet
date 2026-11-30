import { ApiError } from './errors';
import type {
  WebsiteSecret,
  StorefrontWebSource,
  Account,
  ApiErrorBody,
  Business,
  BusinessBilling,
  DailyUsage,
  CreateBusinessRequest,
  CreateInstanceRequest,
  CreateStorefrontDeploymentRequest,
  Health,
  Instance,
  Invoice,
  LLMCredentialStatus,
  LoginRequest,
  MediaItem,
  MediaFolder,
  Membership,
  PairedDevice,
  PairingCode,
  PaystackCheckout,
  StorefrontBuild,
  StorefrontAndroidApp,
  StorefrontAppSettings,
  StorefrontDomain,
  StorefrontDomains,
  StorefrontIOSApp,
  StorefrontWebMeta,
  StorefrontBuildLogs,
  StorefrontWebDeployment,
  CreateStorefrontBuildRequest,
  PaystackVerification,
  PaymentMethod,
  ProvisioningEvent,
  PromptStorefrontRequest,
  PromptStorefrontResponse,
  RenameInstanceRequest,
  Session,
  SetBusinessModulesRequest,
  SetFirebaseVariablesRequest,
  SetLLMCredentialsRequest,
  SetLLMProviderRequest,
  SignupRequest,
  StorefrontDeployment,
  StorefrontDeploymentEvent,
  StorefrontPage,
  StorefrontPrompt,
  StudioCompileRequest,
  StudioCompileResult,
  StoredStudioProject,
  StoredStudioState,
  ComponentRequest,
  ComponentRequestBody,
  StudioProjectsResponse,
  TwoFactorChallenge,
  TwoFactorSetup,
  TwoFactorStatus,
} from './types';
import { secrets } from '../platform';
import { credentialSafe } from '../lib/credentialUrl';
import { apiBase } from '../connect';

/**
 * Tillset's control plane, reached only when a business is connected
 * (src/connect): its address is the connection's, set in Settings.
 */
const BASE = () => apiBase();

const TOKEN_KEY = 'upskale.session';

// Re-exported so every caller keeps importing it from here; it lives in its own
// module because the mock throws it too, and the two cannot import each other.
export { ApiError };

export const session = {
  get(): string | null {
    try {
      return secrets.get(TOKEN_KEY);
    } catch {
      // A private window, or storage blocked outright. Signed out is a
      // correct answer here; throwing would take the whole page down.
      return null;
    }
  },
  set(token: string) {
    try {
      secrets.set(TOKEN_KEY, token);
    } catch {
      /* Nothing to do: the session lives for this tab only. */
    }
  },
  clear() {
    try {
      secrets.remove(TOKEN_KEY);
    } catch {
      /* as above */
    }
  },
};

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const token = session.get();
  // A build pointed at a plain-http API (VITE_API_URL wrong or missing in
  // production) would send the sign-in in the clear: refuse, and say so.
  if (token && !credentialSafe(BASE())) {
    throw new ApiError(0, 'insecure_api', 'That business address is not secure (https), so your sign-in was not sent.');
  }

  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Distinguished from an HTTP error on purpose: "the server said no" and
    // "there is no server" need different words in front of a user.
    throw new ApiError(0, 'offline', 'Could not reach the server.');
  }

  // A signed-in request refused as signed out: the session ended (seven days
  // idle, signed out elsewhere, password reset). The app tears down and
  // asks for sign-in again (functions/session).
  if (res.status === 401 && token) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));

  return parseResponse<T>(res);
}

/** Fired on window when a signed-in request comes back 401. */
export const SESSION_ENDED_EVENT = 'upskale:session-ended';

/** The response-envelope handling every call shares, JSON body or not. */
async function parseResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const parsed: unknown = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const err = (parsed ?? {}) as Partial<ApiErrorBody>;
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
 * A request whose body isn't JSON: a file as the body itself (an icon), or a
 * multipart form (a keystore with its fields). For FormData no Content-Type
 * is set, so the browser writes the boundary.
 */
async function bodyRequest<T>(method: string, path: string, body: Blob | FormData): Promise<T> {
  const token = session.get();
  if (token && !credentialSafe(BASE())) {
    throw new ApiError(0, 'insecure_api', 'That business address is not secure (https), so your sign-in was not sent.');
  }
  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, {
      method,
      headers: {
        ...(body instanceof FormData ? {} : { 'Content-Type': body.type || 'application/octet-stream' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body,
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the server.');
  }
  if (res.status === 401 && token) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
  return parseResponse<T>(res);
}

/** A signed-in GET of a file (an icon, a certificate), as a Blob. */
async function fileRequest(path: string): Promise<Blob> {
  const token = session.get();
  if (token && !credentialSafe(BASE())) {
    throw new ApiError(0, 'insecure_api', 'That business address is not secure (https), so your sign-in was not sent.');
  }
  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the server.');
  }
  if (!res.ok) return parseResponse<Blob>(res);
  return res.blob();
}

/**
 * Uploads a single file as multipart/form-data — the one request shape
 * `request()` cannot make, since it always JSON-encodes its body.
 *
 * No Content-Type is set here: the browser fills in the multipart boundary
 * itself, which it can only do when it wrote the body.
 */
async function uploadRequest<T>(path: string, file: File): Promise<T> {
  const token = session.get();
  const body = new FormData();
  body.append('file', file);

  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body,
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the server.');
  }

  return parseResponse<T>(res);
}

export const api = {
  signup: (req: SignupRequest) =>
    request<Session>('POST', '/v1/auth/signup', req),

  /** A session, or a challenge when the account has two-factor on. */
  login: (req: LoginRequest) => request<Session | TwoFactorChallenge>('POST', '/v1/auth/login', req),

  /** Sign-in's second step: the challenge and a code (app or recovery). */
  twoFactorSignIn: (challenge: string, code: string) =>
    request<Session>('POST', '/v1/auth/two-factor', { challenge, code }),

  twoFactorSetup: () => request<TwoFactorSetup>('POST', '/v1/me/two-factor/setup'),
  twoFactorEnable: (code: string) =>
    request<{ recovery_codes: string[] }>('POST', '/v1/me/two-factor/enable', { code }),
  twoFactorDisable: (code: string) => request<void>('POST', '/v1/me/two-factor/disable', { code }),
  twoFactorRecoveryCodes: (code: string) =>
    request<{ recovery_codes: string[] }>('POST', '/v1/me/two-factor/recovery-codes', { code }),
  dismissTwoFactorPrompt: () => request<void>('POST', '/v1/me/two-factor/prompt/dismiss'),

  /**
   * Sign in with Google: the access token Google's popup gave. Signs in,
   * links an account with the same verified email, or makes one — `created`
   * says which, so a new account carries on into onboarding.
   */
  googleSignIn: (accessToken: string) =>
    request<(Session & { created: boolean }) | TwoFactorChallenge>('POST', '/v1/auth/google', { access_token: accessToken }),

  /** Renews this session for seven more days and returns a fresh token.
   *  Called on real use of the console, never by polling. */
  refreshSession: () => request<Session>('POST', '/v1/auth/session/refresh'),

  /** Ends this session on the server: the token stops working everywhere. */
  logout: () => request<void>('POST', '/v1/auth/logout'),

  /** Ends every session this account has, this one included. */
  logoutAll: () => request<void>('POST', '/v1/auth/logout-all'),

  /** Emails a reset link if the address has an account. The answer is the
   *  same either way, so it says nothing about who has one. */
  forgotPassword: (email: string) =>
    request<{ message: string }>('POST', '/v1/auth/password/forgot', { email }),

  /** Spends a reset link on a new password. Every session ends; sign in after. */
  resetPassword: (token: string, password: string) =>
    request<void>('POST', '/v1/auth/password/reset', { token, password }),

  /** Deletes the signed-in account, confirmed with its password. */
  /** Confirmed with the password, or (an account with none) the email typed back. */
  deleteAccount: (confirm: { password: string } | { confirm_email: string }) =>
    request<void>('DELETE', '/v1/me', confirm),

  me: () =>
    request<{ account: Account; memberships: Membership[]; two_factor?: TwoFactorStatus }>('GET', '/v1/me'),

  /** The account's name; an empty one clears it. */
  updateMe: (body: { name: string }) => request<Account>('PATCH', '/v1/me', body),

  /** The account's profile picture: replaces the one it had. */
  uploadAvatar: (file: File) => uploadRequest<Account>('/v1/me/avatar', file),

  /** Back to the initials. */
  deleteAvatar: () => request<Account>('DELETE', '/v1/me/avatar'),

  /** Mails a confirmation link to the new address; nothing changes until
   *  it's opened. Confirmed with the password, or on an account with none,
   *  the current address typed back; with two-factor on, a code as well
   *  (the app's, or a recovery code). */
  requestEmailChange: (body: { email: string; password?: string; confirm_email?: string; code?: string }) =>
    request<{ pending_email: string; message: string }>('POST', '/v1/me/email', body),

  /** Spends a confirmation link: the account signs in with the new address from now on. */
  confirmEmailChange: (token: string) => request<{ email: string }>('POST', '/v1/auth/email/confirm', { token }),

  businesses: () => request<Business[]>('GET', '/v1/businesses'),

  /** Compiles a Studio project to a Flutter project's files. Compile errors
   * come back as a result (success: false), not as a thrown error. */
  studioCompile: (req: StudioCompileRequest) =>
    request<StudioCompileResult>('POST', '/v1/studio/flutter/compile', req),

  /** The website's secrets, by name (values are never sent back). */
  websiteSecrets: (businessId: string) =>
    request<WebsiteSecret[]>('GET', `/v1/businesses/${businessId}/storefront/secrets`),

  /** Sets a website secret; live says the deployed website has it now. */
  setWebsiteSecret: (businessId: string, name: string, value: string) =>
    request<WebsiteSecret & { live: boolean }>('PUT', `/v1/businesses/${businessId}/storefront/secrets/${encodeURIComponent(name)}`, { value }),

  deleteWebsiteSecret: (businessId: string, name: string) =>
    request<void>('DELETE', `/v1/businesses/${businessId}/storefront/secrets/${encodeURIComponent(name)}`),

  /** The storefront website's React source, compiled now as Deploy would build it. */
  storefrontWebSource: (businessId: string, req: Pick<CreateStorefrontBuildRequest, 'app_name' | 'store_id' | 'project'>) =>
    request<StorefrontWebSource>('POST', `/v1/businesses/${businessId}/storefront/web-source`, req),

  /** The business's storefront builds, newest first; running ones are brought up to date. */
  storefrontBuilds: (businessId: string) =>
    request<StorefrontBuild[]>('GET', `/v1/businesses/${businessId}/storefront/builds`),

  /** Builds a store template with the business's settings (owner or admin). */
  createStorefrontBuild: (businessId: string, req: CreateStorefrontBuildRequest) =>
    request<StorefrontBuild>('POST', `/v1/businesses/${businessId}/storefront/builds`, req),

  /** A build on this computer: its record, and the compiled source's signed link. */
  createLocalStorefrontBuild: (businessId: string, req: CreateStorefrontBuildRequest) =>
    request<{ build: StorefrontBuild; source_url: string }>('POST', `/v1/businesses/${businessId}/storefront/builds`, { ...req, local: true }),

  /** How a build on this computer ended. */
  finishLocalStorefrontBuild: (buildId: string, succeeded: boolean, error?: string) =>
    request<StorefrontBuild>('POST', `/v1/storefront-builds/${buildId}/finish`, { succeeded, error }),

  /** A build's jobs on GitHub and their steps. */
  storefrontBuildLogs: (buildId: string) => request<StorefrontBuildLogs>('GET', `/v1/storefront-builds/${buildId}/logs`),
  /** One job's log, its last megabyte; 409 log_pending while it runs. */
  storefrontJobLog: (buildId: string, jobId: number) =>
    request<{ text: string }>('GET', `/v1/storefront-builds/${buildId}/logs/${jobId}`),
  /** The website's latest deployment on Railway, with Railway's build and deploy logs. */
  storefrontWebDeployment: (businessId: string) =>
    request<StorefrontWebDeployment>('GET', `/v1/businesses/${businessId}/storefront/web/deployment`),

  /** The website's metadata, for its next build. */
  saveStorefrontWebMeta: (businessId: string, meta: StorefrontWebMeta) =>
    request<StorefrontAppSettings>('PUT', `/v1/businesses/${businessId}/storefront/web`, meta),

  storefrontDomains: (businessId: string) => request<StorefrontDomains>('GET', `/v1/businesses/${businessId}/storefront/domains`),
  // The business's own domains for its API (api.example.com).
  instanceDomains: (instanceId: string) =>
    request<{ url: string | null; domains: StorefrontDomain[] }>('GET', `/v1/instances/${instanceId}/domains`),
  addInstanceDomain: (instanceId: string, domain: string) =>
    request<StorefrontDomain>('POST', `/v1/instances/${instanceId}/domains`, { domain }),
  verifyInstanceDomain: (instanceId: string, domain: string) =>
    request<StorefrontDomain>('POST', `/v1/instances/${instanceId}/domains/${encodeURIComponent(domain)}/verify`),
  removeInstanceDomain: (instanceId: string, domain: string) =>
    request<void>('DELETE', `/v1/instances/${instanceId}/domains/${encodeURIComponent(domain)}`),
  addStorefrontDomain: (businessId: string, domain: string) =>
    request<StorefrontDomain>('POST', `/v1/businesses/${businessId}/storefront/domains`, { domain }),
  verifyStorefrontDomain: (businessId: string, domain: string) =>
    request<StorefrontDomain>('POST', `/v1/businesses/${businessId}/storefront/domains/${encodeURIComponent(domain)}/verify`),
  removeStorefrontDomain: (businessId: string, domain: string) =>
    request<void>('DELETE', `/v1/businesses/${businessId}/storefront/domains/${encodeURIComponent(domain)}`),

  /** The business's iOS app; null before it's set up. */
  storefrontIOS: (businessId: string) => request<StorefrontIOSApp | null>('GET', `/v1/businesses/${businessId}/storefront/ios`),
  saveStorefrontIOS: (
    businessId: string,
    body: { bundle_id: string; team_id: string; key_id: string; issuer_id: string; private_key?: string; upload: boolean },
  ) => request<StorefrontIOSApp>('PUT', `/v1/businesses/${businessId}/storefront/ios`, body),

  /** What the business's Android app is published as; null before its first build. */
  storefrontAndroid: (businessId: string) =>
    request<StorefrontAndroidApp | null>('GET', `/v1/businesses/${businessId}/storefront/android`),

  /** A short-lived address (about a minute) to download one of a build's outputs from. */
  /** The business's own app settings, and how it's published on Android. */
  storefrontApp: (businessId: string) =>
    request<StorefrontAppSettings>('GET', `/v1/businesses/${businessId}/storefront/app`),
  saveStorefrontApp: (businessId: string, req: { app_name: string; version_name: string; theme_color: string }) =>
    request<StorefrontAppSettings>('PUT', `/v1/businesses/${businessId}/storefront/app`, req),
  /** A square PNG or JPEG, 512px or more; the server redraws it at 1024px. */
  uploadStorefrontIcon: (businessId: string, icon: File) =>
    bodyRequest<StorefrontAppSettings>('PUT', `/v1/businesses/${businessId}/storefront/app/icon`, icon),
  /** The business's own words for a template's texts; its design never changes. */
  /** Asks Upskale for Enterprise ('negotiated'), or withdraws the request (''). */
  requestPlan: (businessId: string, plan: 'negotiated' | '') =>
    request<{ requested_plan: string | null }>('PUT', `/v1/businesses/${businessId}/plan-request`, { plan }),
  /** The design the business picked: once, or again on Enterprise. */
  setStorefrontTemplate: (businessId: string, templateId: string) =>
    request<StorefrontAppSettings>('PUT', `/v1/businesses/${businessId}/storefront/app/template`, {
      template_id: templateId,
    }),
  /** The business's own words and colours for a template, saved together. */
  saveStorefrontTexts: (
    businessId: string,
    templateId: string,
    overrides: Record<string, string>,
    colors: Record<string, string>,
  ) =>
    request<StorefrontAppSettings>('PUT', `/v1/businesses/${businessId}/storefront/app/texts`, {
      template_id: templateId,
      overrides,
      colors,
    }),
  removeStorefrontIcon: (businessId: string) =>
    request<StorefrontAppSettings>('DELETE', `/v1/businesses/${businessId}/storefront/app/icon`),
  storefrontIcon: (businessId: string) => fileRequest(`/v1/businesses/${businessId}/storefront/app/icon`),
  setStorefrontApplicationId: (businessId: string, applicationId: string) =>
    request<StorefrontAppSettings>('PUT', `/v1/businesses/${businessId}/storefront/android/application-id`, {
      application_id: applicationId,
    }),
  /** Uses the business's existing upload key; its passwords are only used to read it. */
  importUploadKey: (
    businessId: string,
    key: { keystore: File; storePassword: string; alias: string; keyPassword: string; nextVersionCode: string },
  ) => {
    const form = new FormData();
    form.append('keystore', key.keystore);
    form.append('store_password', key.storePassword);
    form.append('alias', key.alias);
    form.append('key_password', key.keyPassword);
    form.append('next_version_code', key.nextVersionCode);
    return bodyRequest<StorefrontAppSettings>('POST', `/v1/businesses/${businessId}/storefront/android/upload-key`, form);
  },
  resetUploadKey: (businessId: string) =>
    request<StorefrontAppSettings>('POST', `/v1/businesses/${businessId}/storefront/android/upload-key/reset`),
  /** The upload key's certificate (public), as Play Console asks for it. */
  storefrontCertificate: (businessId: string) =>
    fileRequest(`/v1/businesses/${businessId}/storefront/android/certificate`),
  storefrontArtifact: (buildId: string, artifactId: number) =>
    request<{ url: string; name: string }>('GET', `/v1/storefront-builds/${buildId}/artifacts/${artifactId}`),

  /** Every Studio project the signed-in account owns, and its Studio state. */
  studioProjects: () => request<StudioProjectsResponse>('GET', '/v1/studio/projects'),

  /** Creates (baseVersion 0) or replaces a project. A 409 `version_conflict`
   *  means another device saved it first. */
  saveStudioProject: (id: string, document: unknown, baseVersion: number) =>
    request<StoredStudioProject>('PUT', `/v1/studio/projects/${encodeURIComponent(id)}`, {
      document,
      base_version: baseVersion,
    }),

  deleteStudioProject: (id: string, baseVersion: number) =>
    request<void>('DELETE', `/v1/studio/projects/${encodeURIComponent(id)}?base_version=${baseVersion}`),

  saveStudioState: (document: { library: string[] }, baseVersion: number) =>
    request<StoredStudioState>('PUT', '/v1/studio/state', { document, base_version: baseVersion }),

  /** Asks Upskale for a component in Studio's Library (Create component → Request a component). */
  requestComponent: (body: ComponentRequestBody) =>
    request<ComponentRequest>('POST', '/v1/studio/component-requests', body),

  createBusiness: (req: CreateBusinessRequest) =>
    request<Business>('POST', '/v1/businesses', req),

  instances: (businessId: string) =>
    request<Instance[]>('GET', `/v1/businesses/${businessId}/instances`),

  createInstance: (businessId: string, req: CreateInstanceRequest) =>
    request<Instance>('POST', `/v1/businesses/${businessId}/instances`, req),

  /**
   * Replaces which modules a business has bought, and — when it already has
   * a deployed instance — pushes that to the running tenant and redeploys it.
   * A full replace, not a toggle: send the whole set every time.
   */
  setBusinessModules: (businessId: string, req: SetBusinessModulesRequest) =>
    request<Business>('PATCH', `/v1/businesses/${businessId}/modules`, req),

  /** Which vendor the storefront prompt console calls on this business's
   *  behalf — see internal/llm.Provider. */
  setLLMProvider: (businessId: string, req: SetLLMProviderRequest) =>
    request<Business>('PATCH', `/v1/businesses/${businessId}/llm-provider`, req),

  /** Which providers this business has its own API key stored for — never
   *  the key material itself. */
  llmCredentialStatus: (businessId: string) =>
    request<LLMCredentialStatus>(
      'GET',
      `/v1/businesses/${businessId}/llm-credentials`,
    ),

  /** Sets or clears the business's own vendor API keys for the storefront
   *  prompt console — see SetLLMCredentialsRequest for the three-state
   *  semantics per field. Returns the updated configured/not status. */
  setLLMCredentials: (businessId: string, req: SetLLMCredentialsRequest) =>
    request<LLMCredentialStatus>(
      'PATCH',
      `/v1/businesses/${businessId}/llm-credentials`,
      req,
    ),

  /** Upskale's own billing: the plan, this period so far, issued invoices. */
  businessBilling: (businessId: string) =>
    request<BusinessBilling>('GET', `/v1/businesses/${businessId}/billing`),

  /** Measured usage per backend per UTC day, in [from, to) (YYYY-MM-DD). */
  dailyUsage: (businessId: string, from: string, to: string) =>
    request<DailyUsage>('GET', `/v1/businesses/${businessId}/usage/daily?from=${from}&to=${to}`),

  invoice: (id: string) => request<Invoice>('GET', `/v1/invoices/${id}`),

  /** A Paystack transaction for what is still owed on an issued invoice. */
  paystackCheckout: (invoiceId: string, saveCard = false) =>
    request<PaystackCheckout>('POST', `/v1/invoices/${invoiceId}/paystack`, saveCard ? { save_card: true } : undefined),

  /** Has the API fetch a Paystack payment and record it if it went through. */
  paystackVerify: (invoiceId: string, reference: string) =>
    request<PaystackVerification>('POST', `/v1/invoices/${invoiceId}/paystack/verify`, { reference }),

  /** The saved card's auto-charge switch, and removing it (owner or admin). */
  setAutoCharge: (businessId: string, on: boolean) =>
    request<PaymentMethod>('PATCH', `/v1/businesses/${businessId}/payment-method`, { auto_charge: on }),
  removeCard: (businessId: string) => request<void>('DELETE', `/v1/businesses/${businessId}/payment-method`),

  instance: (id: string) => request<Instance>('GET', `/v1/instances/${id}`),

  /** The display name only. The address does not move — see the server. */
  renameInstance: (id: string, req: RenameInstanceRequest) =>
    request<Instance>('PATCH', `/v1/instances/${id}`, req),

  /**
   * Queue a stopped instance again. The server decides where it resumes from
   * what Railway already made, so this deliberately takes no arguments: a
   * client choosing the step is a client that can order a second project.
   */
  retryInstance: (id: string) =>
    request<Instance>('POST', `/v1/instances/${id}/retry`),

  instanceEvents: (id: string) =>
    request<ProvisioningEvent[]>('GET', `/v1/instances/${id}/events`),

  /**
   * Forget the first administrator's password, once it has been written down.
   *
   * The reason it was stored at all was to be shown once; leaving it is the
   * control plane holding a live credential for somebody else's server.
   */
  clearBootstrap: (id: string) =>
    request<void>('DELETE', `/v1/instances/${id}/bootstrap`),

  /**
   * Pushes Firebase's push-notification credentials to the running backend
   * and redeploys it to pick them up.
   *
   * Write-only: nothing is read back, and there is nothing to fetch —
   * correcting a mistake means sending the form again, not editing a value
   * shown here.
   */
  setFirebaseVariables: (id: string, req: SetFirebaseVariablesRequest) =>
    request<void>('PATCH', `/v1/instances/${id}/firebase`, req),

  /** The instance's server-side Google key (Places search, directions).
   *  Write-only; the instance redeploys to pick it up. */
  setGoogleMapsKey: (id: string, req: { places_api_key: string }) =>
    request<void>('PATCH', `/v1/instances/${id}/google-maps`, req),

  /**
   * Uploads a product/category/store image for this instance and returns its
   * URL. Uploaded here rather than to the tenant's own deployment so the
   * storage credential lives once, platform-wide — this control plane never
   * touches the tenant row the URL ends up on; the caller saves it through
   * the tenant's own API afterwards, exactly as a hand-typed URL.
   */
  uploadInstanceMedia: (id: string, file: File, folderId?: string | null) =>
    uploadRequest<{ url: string; name?: string }>(
      `/v1/instances/${id}/media${folderId ? `?folder_id=${encodeURIComponent(folderId)}` : ''}`,
      file,
    ),

  /** An image a Studio design shows, kept under the signed-in account (not an instance). */
  uploadStudioMedia: (file: File) => uploadRequest<{ url: string }>(`/v1/studio/media`, file),

  /** Every image already uploaded for this instance, newest first — read straight off the bucket. */
  listInstanceMedia: (id: string) =>
    request<MediaItem[]>('GET', `/v1/instances/${id}/media`),

  /** `filename` is a MediaItem's bare `name`, not its full URL. */
  deleteInstanceMedia: (id: string, filename: string) =>
    request<void>('DELETE', `/v1/instances/${id}/media/${filename}`),

  /** The instance's image folders, alphabetically, each with its count. */
  listMediaFolders: (id: string) => request<MediaFolder[]>('GET', `/v1/instances/${id}/media-folders`),

  createMediaFolder: (id: string, name: string) =>
    request<MediaFolder>('POST', `/v1/instances/${id}/media-folders`, { name }),

  renameMediaFolder: (id: string, folderId: string, name: string) =>
    request<MediaFolder>('PATCH', `/v1/instances/${id}/media-folders/${folderId}`, { name }),

  /** Its images stay, in no folder. */
  deleteMediaFolder: (id: string, folderId: string) =>
    request<void>('DELETE', `/v1/instances/${id}/media-folders/${folderId}`),

  /** Files images (by bare name) into a folder, or out of any with null. */
  moveMedia: (id: string, names: string[], folderId: string | null) =>
    request<void>('POST', `/v1/instances/${id}/media/move`, { names, folder_id: folderId }),

  /**
   * Mints a code for setting up a till/driver/kitchen/coordinator device on
   * this instance, without ever putting this account's own password on it —
   * see the device-setup plan. Read the code off the response and hand it to
   * whoever is setting the device up; it expires on its own if nobody does.
   *
   * `role`/`store_id`/`store_name` are what let the device skip its own
   * local setup screen entirely — see DEVICE_ROLES. Omit all three to mint
   * an unscoped code, which falls back to that local screen exactly as
   * before.
   */
  createPairingCode: (
    instanceId: string,
    body?: { role: string; store_id?: string; store_name?: string },
  ) =>
    request<PairingCode>(
      'POST',
      `/v1/instances/${instanceId}/pairing-codes`,
      body,
    ),

  /**
   * The durable list a code above turns into once redeemed — see
   * PairedDevice. Includes revoked devices, so removing one on purpose
   * stays visible rather than disappearing.
   */
  pairedDevices: (instanceId: string) =>
    request<PairedDevice[]>('GET', `/v1/instances/${instanceId}/devices`),

  renamePairedDevice: (instanceId: string, deviceId: string, name: string) =>
    request<PairedDevice>(
      'PATCH',
      `/v1/instances/${instanceId}/devices/${deviceId}`,
      { name },
    ),

  /** Bookkeeping, not a remote sign-out — see the paired_devices migration. */
  revokePairedDevice: (instanceId: string, deviceId: string) =>
    request<PairedDevice>(
      'DELETE',
      `/v1/instances/${instanceId}/devices/${deviceId}`,
    ),

  health: () => request<Health>('GET', '/health'),

  /**
   * A tenant store's own copy of client apps/storefront-template, generated
   * as a real GitHub repo and deployed to a Railway service the same way
   * the tenant's backend already is — see internal/frontend. Returns
   * immediately; that worker is watching this table the same way
   * provisioning watches instances.
   */
  storefrontDeployments: (instanceId: string) =>
    request<StorefrontDeployment[]>(
      'GET',
      `/v1/instances/${instanceId}/storefronts`,
    ),

  createStorefrontDeployment: (
    instanceId: string,
    req: CreateStorefrontDeploymentRequest,
  ) =>
    request<StorefrontDeployment>(
      'POST',
      `/v1/instances/${instanceId}/storefronts`,
      req,
    ),

  storefrontDeployment: (id: string) =>
    request<StorefrontDeployment>('GET', `/v1/storefronts/${id}`),

  /**
   * A real teardown, not a soft archive: the GitHub repo and both Railway
   * services (main + preview) are best-effort deleted server-side before
   * the row itself is — see handleDeleteStorefrontDeployment.
   */
  deleteStorefrontDeployment: (id: string) =>
    request<void>('DELETE', `/v1/storefronts/${id}`),

  /**
   * Queue a stopped storefront deployment again. Takes no arguments, same
   * reasoning as retryInstance: the server decides where it resumes from
   * what GitHub/Railway already made.
   */
  retryStorefrontDeployment: (id: string) =>
    request<StorefrontDeployment>('POST', `/v1/storefronts/${id}/retry`),

  storefrontDeploymentEvents: (id: string) =>
    request<StorefrontDeploymentEvent[]>('GET', `/v1/storefronts/${id}/events`),

  /**
   * The prompt console. `prompt` lands edits on the storefront's "test"
   * branch (previewed via its own Railway service, see
   * StorefrontDeployment.preview_url); `publish` is the only call that
   * moves the default branch Railway actually deploys real traffic from —
   * see internal/server/storefront_prompt.go.
   */
  promptStorefront: (id: string, req: PromptStorefrontRequest) =>
    request<PromptStorefrontResponse>('POST', `/v1/storefronts/${id}/prompt`, req),

  /** Every editable route this storefront currently has — populates the
   *  "which page are you editing?" picker. Read fresh from the repository
   *  each time, so a page a previous prompt added shows up too. */
  storefrontPages: (id: string) =>
    request<StorefrontPage[]>('GET', `/v1/storefronts/${id}/pages`),

  /** Every prompt turn, oldest first — what the Design screen's history
   *  panel renders, and where a rollback target comes from. */
  storefrontPrompts: (id: string) =>
    request<StorefrontPrompt[]>('GET', `/v1/storefronts/${id}/prompts`),

  /** Force-moves the storefront's "test" branch back to an earlier turn's
   *  commit. Never touches the default branch — Publish is still the only
   *  thing that does that. */
  rollbackStorefrontPrompt: (id: string, promptId: string) =>
    request<StorefrontPrompt>(
      'POST',
      `/v1/storefronts/${id}/prompts/${promptId}/rollback`,
    ),

  publishStorefront: (id: string) =>
    request<StorefrontDeployment>('POST', `/v1/storefronts/${id}/publish`),

  /**
   * Opens a PR bumping this storefront's @sinyagepr/storefront-sdk
   * dependency if a newer one exists — never a direct push, so a tenant's
   * own customizations are only ever touched by their own merge.
   */
  checkStorefrontUpdate: (id: string) =>
    request<StorefrontDeployment>('POST', `/v1/storefronts/${id}/check-update`),
};
