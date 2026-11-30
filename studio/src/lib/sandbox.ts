/**
 * The sandbox: a public, read-only business on the shared instance, Sunday
 * Kitchen (a fictional brand; live-upskale-labs' cmd/sandbox writes it, its
 * images are public/sandbox). Its API is a real tenant API with believable,
 * connected data: three stores, a menu, option groups that nest. Studio's
 * preview reads it by default, the docs use it in their examples, and the
 * landing page's demo shows its menu.
 *
 * Reads only: the business is read-only, so an order or a change is refused.
 */
export const SANDBOX_URL = (import.meta.env.VITE_SANDBOX_URL || 'https://shared-instance-production.up.railway.app/t/sandbox').replace(/\/+$/, '');

/** The sandbox's stores, by slug (the API takes a slug wherever it takes an id). */
export const SANDBOX_STORES = [
  { slug: 'sunday-kitchen-braamfontein', label: 'Braamfontein', note: 'open, the full menu' },
  { slug: 'sunday-kitchen-rosebank', label: 'Rosebank', note: 'open, the full menu' },
  { slug: 'sunday-kitchen-hatfield', label: 'Hatfield', note: 'closed, no breakfast' },
] as const;

/** The store the preview and the examples start with. */
export const SANDBOX_STORE = SANDBOX_STORES[0].slug;

/** Whether a tenant address is the sandbox's. */
export const isSandbox = (base: string) => base.replace(/\/+$/, '').replace(/\/api\/v1$/, '') === SANDBOX_URL;
