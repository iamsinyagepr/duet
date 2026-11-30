/**
 * Where Flutter code comes from: upskale-backend's compiler (the default),
 * or this bundle's own TypeScript one. The browser compiler stays as a
 * fallback while the server one rolls out — set
 * VITE_STUDIO_SERVER_COMPILE=false to use it only.
 */
export const serverCompileEnabled =
  import.meta.env.VITE_STUDIO_SERVER_COMPILE !== "false";
