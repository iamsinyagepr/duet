import { lazy, Suspense } from "react";
import { WorkspaceSkeleton } from "../../../../../components/studio/StudioSkeletons";

/** The editor: its own chunk, so the projects page opens without it. */
const StudioWorkspace = lazy(() => import("../../../../../components/studio/StudioWorkspace"));

export const StudioProjectPage = () => (
  <Suspense fallback={<WorkspaceSkeleton />}>
    <StudioWorkspace />
  </Suspense>
);
