import { createFileRoute } from "@tanstack/react-router";
import { StudioSettings } from "../console/components/studio/settings/StudioSettings";

export const Route = createFileRoute("/_studio/settings")({ component: StudioSettings });
