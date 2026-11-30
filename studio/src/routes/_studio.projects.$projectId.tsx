import { createFileRoute } from "@tanstack/react-router";
import { StudioProjectPage } from "../console/components/studio/projects/project/StudioProjectPage";

export const Route = createFileRoute("/_studio/projects/$projectId")({ component: StudioProjectPage });
