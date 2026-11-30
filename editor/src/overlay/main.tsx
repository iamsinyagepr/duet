// duet dev injects this into the site it serves (only in dev): it mounts the
// editor in a shadow root of its own, so the page's styles don't reach the
// editor and Studio's styles don't reach the page.
import { createRoot } from "react-dom/client";
import { setChrome, setPortalRoot } from "../host/portal";
import { App } from "./App";
import { DEVICE_FRAME } from "./Devices";
// Text, from the build: Studio's tokens on :host, studio.css, ours.
import styles from "virtual:overlay-styles";

function mount() {
  if (document.querySelector("duet-editor")) return;
  const host = document.createElement("duet-editor");
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = styles;
  shadow.appendChild(style);
  const container = document.createElement("div");
  shadow.appendChild(container);
  // Menus and cards portal here, inside the shadow root.
  const portals = document.createElement("div");
  portals.className = "studio-root duet-portals";
  shadow.appendChild(portals);
  setPortalRoot(portals);
  const inDevice = mountChrome();
  const app = createRoot(container);
  app.render(<App host={host} />);
  // In a Devices frame, it listens to the window around it too: going (a
  // reload, Devices closing), it stops, so nothing of this page's is left there.
  if (inDevice) window.addEventListener("pagehide", () => app.unmount());
}

/**
 * In a Devices frame: the chrome (the launcher, menus, cards, panels) draws
 * in the Devices view around it, at full size, in roots of its own beside
 * the view's, in its shadow root (whose styles are ours). They go when this
 * page does (a rebuild reloads it, Devices closes), and any a page before it
 * left behind go before they're made.
 */
function mountChrome(): boolean {
  if (window.name !== DEVICE_FRAME) return false;
  let around: Window;
  let shadow: ShadowRoot | null | undefined;
  try {
    around = window.parent;
    shadow = around.document.querySelector("duet-editor")?.shadowRoot;
  } catch {
    return false; // Not the editor's own page around it: the chrome stays here.
  }
  if (!shadow) return false;
  shadow.querySelectorAll("[data-duet-device-chrome]").forEach((left) => left.remove());
  const root = around.document.createElement("div");
  root.className = "studio-root duet-overlay duet-device-chrome";
  root.setAttribute("data-duet-device-chrome", "");
  const portals = around.document.createElement("div");
  portals.className = "studio-root duet-portals";
  portals.setAttribute("data-duet-device-chrome", "");
  shadow.append(root, portals);
  setPortalRoot(portals);
  setChrome({ window: around, root });
  window.addEventListener("pagehide", () => {
    root.remove();
    portals.remove();
  });
  return true;
}

// After the page has hydrated: nothing of ours is in the DOM React hydrates,
// and no edit can land between the server's render and the browser's (the
// browser would hydrate the edited page against the unedited HTML).
// TanStack Start removes self.$_TSR once hydrated; route code keeps loading
// after window's load, so that's the signal waited for (at most 15 seconds).
function whenHydrated(then: () => void) {
  const started = Date.now();
  const check = () => {
    if (!("$_TSR" in self) || Date.now() - started > 15000) then();
    else setTimeout(check, 50);
  };
  check();
}
const later = () => whenHydrated(mount);
if (document.readyState === "complete") later();
else window.addEventListener("load", later, { once: true });
