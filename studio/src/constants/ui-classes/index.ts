/**
 * The app's one "go back" affordance — dashboard detail pages, Studio pages and
 * Studio's workspace views all use it, so leaving a page looks the same
 * everywhere. Quiet on purpose: it is a way out, not the page's action.
 *
 * Use `BackLink` for a plain route or a click handler; for a typed route with
 * params, put `backLinkClass` and `<BackArrow />` on the router's own `Link`.
 */
export const backLinkClass =
  'inline-flex cursor-pointer items-center gap-1.5 text-sm text-steel transition-colors hover:text-ink';
