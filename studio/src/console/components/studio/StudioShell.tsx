import { useEffect, useRef } from "react";
import { useNavigate, useRouterState, Outlet } from "@tanstack/react-router";
import { StudioProvider } from "../../../components/studio/StudioProvider";
import { StorageNotice } from "../../../components/studio/StudioChrome";
import { StudioSideMenu } from "./studio-side-menu/StudioSideMenu";
import { useStudio } from "../../../functions/studio/studio-context";
import { platform } from "../../../platform";
import type { FolderRef } from "../../../platform/types";

/**
 * Duet Studio: every project on this device, no sign-in. Projects belong to
 * this device's person ("local"); a connected business (Settings) only adds
 * live data and releases.
 */
export const LOCAL_OWNER = "local";

export function StudioShell() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const workspace = pathname.includes("/projects/");
  return (
    <StudioProvider accountId={LOCAL_OWNER}>
      <div className={`studio-root${workspace ? " is-workspace h-[var(--app-height)]! max-h-[var(--app-height)]!" : ""}`}>
        <StorageNotice />
        <LaunchedFolder />
        {/* The editor has its own side menu (RailNavigation); every other
            page has Studio's. */}
        {workspace ? <Outlet /> : <StudioSideMenu><Outlet /></StudioSideMenu>}
      </div>
    </StudioProvider>
  );
}

/**
 * The desktop app started on a folder (`duet studio <dir>`), or started on
 * one again while open: that project opens, as Open folder would open it.
 */
function LaunchedFolder() {
  const studio = useStudio();
  const navigate = useNavigate();
  const open = useRef(studio.openFolder);
  open.current = studio.openFolder;
  const { loading } = studio;

  useEffect(() => {
    const folders = platform().folders;
    if (loading || !folders.launched) return;
    let gone = false;
    const show = async (folder: FolderRef) => {
      try {
        const project = await open.current(folder);
        if (project && !gone) await navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
      } catch (error) {
        console.error(`Couldn't open ${folder.id}:`, error);
      }
    };
    void folders.launched().then((folder) => folder && show(folder));
    const stop = folders.onLaunched?.((folder) => void show(folder));
    return () => {
      gone = true;
      stop?.();
    };
  }, [loading, navigate]);
  return null;
}
