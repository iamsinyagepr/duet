import { useRouterState, Outlet } from "@tanstack/react-router";
import { StudioProvider } from "../../../components/studio/StudioProvider";
import { StorageNotice } from "../../../components/studio/StudioChrome";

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
        <Outlet />
      </div>
    </StudioProvider>
  );
}
