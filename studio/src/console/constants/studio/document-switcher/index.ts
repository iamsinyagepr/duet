/** Pages by what they're for, from their route: the storefront's steps. */
export const PAGE_GROUPS: [string, RegExp][] = [
  ["Start", /^\/(select-location|select-store|location|stores)\b/],
  ["Shop", /^\/($|menu\b|product\b|category\b|search\b)/],
  ["Cart and checkout", /^\/(cart|checkout)\b/],
  ["Orders", /^\/(orders|tracking)\b/],
  ["Account", /^\/(account|addresses|reset-password|login|sign-?in|sign-?up|profile)\b/],
];
