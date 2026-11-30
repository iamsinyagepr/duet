import { createFileRoute } from "@tanstack/react-router";
import "../styles/studio.css";
import { StudioShell } from "../console/components/studio/StudioShell";

/** The projects, the editor, new projects and the docs: everything but the detached windows. */
export const Route = createFileRoute("/_studio")({ component: StudioShell });
