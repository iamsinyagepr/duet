/**
 * Which app this bundle is. The console's code ships as two, each on the web
 * and on the desktop:
 *
 * - **Upskale Console** (the default): the businesses, their stores and
 *   tills. Studio is a link out to the Studio app; its pages redirect there.
 * - **Upskale Studio** (`vite --mode studio`, or `VITE_EDITION=studio`): Studio
 *   on its own, opening straight into it, with no business navigation. On
 *   the web it's its own deploy (STUDIO_URL); on the desktop, its own app
 *   (.github/workflows/desktop-release.yml's studio app).
 *
 * The desktop shell carries the same name (src-tauri/src/edition.rs).
 */
export type Edition = 'console' | 'studio';

export const EDITION: Edition = import.meta.env.VITE_EDITION === 'studio' ? 'studio' : 'console';

export const APP_NAME = EDITION === 'studio' ? 'Upskale Studio' : 'Upskale Console';

/**
 * Whether the console sends Studio to its own app: only once Studio's app has
 * an address (VITE_STUDIO_URL). Until then Studio stays inside the console as
 * it always was, so a console deployed before Studio's own deploy exists
 * never links to an app that isn't there.
 */
export const STUDIO_ELSEWHERE = EDITION === 'console' && Boolean(import.meta.env.VITE_STUDIO_URL);

/** Where signing in lands, and where the app opens. */
export const HOME = EDITION === 'studio' ? ('/' as const) : ('/app' as const);
