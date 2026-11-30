import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createHashHistory, createRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { queryClient } from "./lib/queryClient";
import { HASH_ROUTING, currentRoute } from "./lib/appUrl";
import { initPlatform } from "./platform";
import "./styles/tokens.css";
import { routeTree } from "./routeTree.gen";

/** Duet Studio: your projects, the editor, and the docs. No sign-in. */
const router = createRouter({
  routeTree,
  ...(HASH_ROUTING ? { history: createHashHistory() } : { basepath: import.meta.env.BASE_URL }),
  context: { queryClient },
  defaultPendingMs: 150,
  defaultPendingMinMs: 300,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// A detached window (preview, output panel) fetches its page's code alongside
// the platform starting up, so it opens on its content sooner.
const detached = /\/studio-(preview|panel)\//.exec(currentRoute())?.[1];
if (detached) {
  const route = router.routesById[detached === "preview" ? "/studio-preview/$projectId" : "/studio-panel/$projectId"];
  void router.loadRouteChunk(route)?.catch(() => undefined);
}

void initPlatform().then(
  (current) => {
    if (current.onNavigate) {
      current.onNavigate(router.state.location.pathname);
      router.subscribe("onResolved", ({ toLocation }) => current.onNavigate?.(toLocation.pathname));
    }
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
  },
  (error) => {
    console.error("platform: could not start", error);
    document.getElementById("root")!.textContent = "Duet Studio couldn't start: " + String(error);
  },
);
