// Duet's Deploy, for Cloudflare: the website as a Worker. Its files
// (dist/client) are Workers Assets, served before the Worker runs; every
// other address is a page, rendered by the site's own handler. duet dev
// writes this into the build and runs wrangler deploy with the person's login.
import handler from "./dist/server/server.js";

export default {
  fetch(request, env, ctx) {
    return handler.fetch(request, env, ctx);
  },
};
