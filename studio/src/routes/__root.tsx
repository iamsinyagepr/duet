import { createRootRouteWithContext, Outlet, useRouterState } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { DesktopFrame } from "../components/DesktopTitleBar";
import { platform } from "../platform";

/**
 * Duet Studio: no sign-in, nothing above the pages but the app itself. The
 * desktop app's windows have no OS frame (tauri.conf.json's decorations:
 * false), so its title bar is drawn here: the mark, the menus, and minimize,
 * maximize and close.
 */
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
});

function Root() {
  // The output panel's own window draws its header itself (its tabs and the
  // window's buttons, DetachedPanel.tsx): no menus there.
  const bare = useRouterState({ select: (state) => state.location.pathname.startsWith("/studio-panel/") });
  const frame = bare ? undefined : platform().windowFrame;
  return frame ? (
    <DesktopFrame frame={frame}>
      <Outlet />
    </DesktopFrame>
  ) : (
    <Outlet />
  );
}
