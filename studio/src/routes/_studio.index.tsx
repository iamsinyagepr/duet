import { createFileRoute } from "@tanstack/react-router";
import StudioHome from "../components/studio/StudioHome";

export const Route = createFileRoute("/_studio/")({ component: StudioHome });
