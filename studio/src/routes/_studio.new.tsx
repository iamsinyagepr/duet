import { createFileRoute } from "@tanstack/react-router";
import { NewProjectRoute } from "../console/components/studio/new/NewProjectRoute";

export const Route = createFileRoute("/_studio/new")({
  validateSearch: (search: Record<string, unknown>): { exampleId?: string } => ({
    exampleId: typeof search.exampleId === "string" ? search.exampleId : undefined,
  }),
  component: NewProjectRoute,
});
