// Whether Devices was closed in this tab: closed, a page of the site opens
// as itself, with the editor over it; else it opens in Devices, on duet
// code's own page (web.devicesHostHTML), so the site loads once, in the
// device, and not first behind it.

const CLOSED_KEY = "duet-devices-closed";

/** The page Devices opens on, with no site of its own. */
export const DEVICES_PAGE = "/__duet/devices.html";

export function devicesClosed(): boolean {
  try {
    return sessionStorage.getItem(CLOSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberDevicesClosed(closed: boolean) {
  try {
    if (closed) sessionStorage.setItem(CLOSED_KEY, "1");
    else sessionStorage.removeItem(CLOSED_KEY);
  } catch {
    /* not kept: Devices opens next time */
  }
}

/** Devices' page, showing the page at `at` in the device. */
export function devicesPageFor(at: string): string {
  return DEVICES_PAGE + "?at=" + encodeURIComponent(at);
}
