import { createFileRoute } from "@tanstack/react-router";
import { DocsRoute } from "../console/components/studio/docs/DocsRoute";

export const Route = createFileRoute("/_studio/docs")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q: typeof search.q === "string" ? search.q : undefined,
  }),
  component: DocsRoute,
});
