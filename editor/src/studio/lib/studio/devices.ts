// Synced from Duet Studio (studio/src/lib/studio/devices.ts). Edit it there, then npm run sync.
import type { PreviewDevice } from "./types";
/** Shared logical-width breakpoints for responsive values and device checks. */
export const responsiveBreakpoints = { tablet: 768, desktop: 1024 } as const;
export function deviceForWidth(
  width: number,
  breakpoints: { tablet: number; desktop: number } = responsiveBreakpoints,
): PreviewDevice {
  return width >= breakpoints.desktop
    ? "desktop"
    : width >= breakpoints.tablet
      ? "tablet"
      : "mobile";
}
/**
 * Each kind's frame, drawn as duet dev's Devices draws it: a phone's thin
 * black bezel and its status bar (the island in it), a tablet's wider bezel,
 * a desktop as a browser window (its bar the status, a hairline around).
 */
export const previewDevices: Record<
  PreviewDevice,
  {
    width: number;
    height: number;
    bezel: number;
    status: number;
    home: number;
    label: string;
  }
> = {
  mobile: {
    width: 375,
    height: 812,
    bezel: 12,
    status: 47,
    home: 0,
    label: "Phone - 19.5:9",
  },
  tablet: {
    width: 768,
    height: 1024,
    bezel: 18,
    status: 24,
    home: 0,
    label: "Tablet - 4:3",
  },
  desktop: {
    width: 1200,
    height: 750,
    bezel: 1,
    status: 38,
    home: 0,
    label: "Desktop - 16:10",
  },
};

/** A real screen to preview on: its CSS viewport, portrait for a phone or tablet. */
export interface PreviewScreen {
  id: string;
  label: string;
  width: number;
  height: number;
  ratio: string;
}

/**
 * The screens a preview can take, smallest first, per kind of device: real
 * devices' CSS viewports (what a browser lays out on them). "default" is
 * each kind's own size, above.
 */
export const previewScreens: Record<PreviewDevice, PreviewScreen[]> = {
  mobile: [
    { id: "iphone-se", label: "iPhone SE", width: 375, height: 667, ratio: "16:9" },
    { id: "galaxy-s", label: "Galaxy S23", width: 360, height: 780, ratio: "19.5:9" },
    { id: "default", label: "Phone (iPhone 13 mini)", width: 375, height: 812, ratio: "19.5:9" },
    { id: "iphone-15", label: "iPhone 15", width: 393, height: 852, ratio: "19.5:9" },
    { id: "pixel-8", label: "Pixel 8", width: 412, height: 915, ratio: "20:9" },
    { id: "iphone-15-pro-max", label: "iPhone 15 Pro Max", width: 430, height: 932, ratio: "19.5:9" },
  ],
  tablet: [
    { id: "ipad-mini", label: "iPad mini", width: 744, height: 1133, ratio: "3:2" },
    { id: "default", label: "Tablet (iPad 9.7-inch)", width: 768, height: 1024, ratio: "4:3" },
    { id: "galaxy-tab", label: "Galaxy Tab S9", width: 800, height: 1280, ratio: "16:10" },
    { id: "ipad-air", label: "iPad Air 11-inch", width: 820, height: 1180, ratio: "10:7" },
    { id: "ipad-pro-11", label: "iPad Pro 11-inch", width: 834, height: 1194, ratio: "10:7" },
    { id: "ipad-pro-13", label: "iPad Pro 12.9-inch", width: 1024, height: 1366, ratio: "4:3" },
  ],
  desktop: [
    { id: "small-laptop", label: "Small laptop", width: 1024, height: 640, ratio: "16:10" },
    { id: "default", label: "Laptop", width: 1200, height: 750, ratio: "16:10" },
    { id: "hd-laptop", label: "HD laptop", width: 1366, height: 768, ratio: "16:9" },
    { id: "macbook-air-13", label: "MacBook Air 13-inch", width: 1470, height: 956, ratio: "16:10" },
    { id: "windows-laptop", label: "Full HD laptop (125%)", width: 1536, height: 864, ratio: "16:9" },
    { id: "full-hd", label: "Full HD monitor", width: 1920, height: 1080, ratio: "16:9" },
    { id: "qhd", label: "QHD monitor", width: 2560, height: 1440, ratio: "16:9" },
  ],
};

/** The screen a kind of device previews on: the one picked, or its default. */
export function previewScreen(device: PreviewDevice, screens?: Partial<Record<PreviewDevice, string>>): PreviewScreen {
  const list = previewScreens[device];
  return list.find((screen) => screen.id === screens?.[device]) ?? list.find((screen) => screen.id === "default")!;
}
