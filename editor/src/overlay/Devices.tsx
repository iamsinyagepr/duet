// The page on a device: a live copy of the site at the device's size (an
// iframe, so its CSS media queries, its breakpoints and its layout are the
// device's own), in a frame or bare, one device at a time. The editor runs
// inside it too (it knows it's in one by DEVICE_FRAME): hover, select,
// edit and see it at that size; the page's own editor steps back meanwhile.
// That editor's own pieces (its launcher, menus, cards, panels) draw here,
// in the window, at full size (host/portal.ts), above the bar along the
// bottom.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { storage } from "../studio/platform";
import { previewScreens } from "../studio/lib/studio/devices";
import type { PreviewDevice } from "../studio/lib/studio/types";
import { MdDevices } from "react-icons/md";
import { ViewMenu } from "./ViewMenu";
import { BarSelect } from "./BarSelect";
import { RunOnMobile } from "./RunOnMobile";
import { DialogBoundary } from "./DialogBoundary";
import { FRAME_ADDRESS_KEY } from "./pages";
import { MdLock, MdLockOpen, MdRefresh } from "react-icons/md";
import { VIEWPORT_STEP_LABEL, viewportStepFor } from "../studio/lib/studio/viewportLock";
import { setViewportLocked, useViewportLocked } from "./viewportLock";

/** duet code's own page (web.devicesHostHTML): only the editor, Devices on the site's page. */
export const HOST_PAGE = document.documentElement.hasAttribute("data-duet-host");

/** A path of this site to open: anything else is its home. */
function safeAt(at: string | null): string {
  return at && at.startsWith("/") && !at.startsWith("//") ? at : "/";
}

/** Where the device is now: the page its frame is on. */
export function deviceAddress(): string {
  try {
    return sessionStorage.getItem(FRAME_ADDRESS_KEY) ?? "/";
  } catch {
    return "/";
  }
}

/** What an iframe of the Devices view is named: the overlay doesn't mount inside one. */
export const DEVICE_FRAME = "duet-device";

type Kind = "phone" | "tablet" | "desktop";

interface Device {
  id: string;
  name: string;
  kind: Kind;
  width: number;
  height: number;
}

/** Studio's preview kinds, as the frames here draw them. */
const KINDS: { kind: Kind; preview: PreviewDevice; label: string }[] = [
  { kind: "phone", preview: "mobile", label: "Phone" },
  { kind: "tablet", preview: "tablet", label: "Tablet" },
  { kind: "desktop", preview: "desktop", label: "Desktop" },
];

/**
 * Every screen Duet Studio previews on (lib/studio/devices.ts, synced), CSS
 * pixels, upright: one list, so a size picked here is one Studio has too.
 */
const DEVICES: Device[] = KINDS.flatMap(({ kind, preview }) =>
  previewScreens[preview].map((screen) => ({
    id: kind + ":" + screen.id,
    name: screen.label,
    kind,
    width: screen.width,
    height: screen.height,
  })),
);
const DEFAULT_DEVICE = "phone:iphone-15";

const CHOSEN_KEY = "devices-device";
const FRAMES_KEY = "devices-frames";
const ROTATED_KEY = "devices-rotated";
const ZOOM_KEY = "devices-zoom";
const ZOOMS = ["fit", "0.5", "0.75", "1"] as const;

function remembered<T>(key: string, fallback: T): T {
  try {
    const saved = JSON.parse(storage.get(key) ?? "null");
    return saved ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * The frame around a device's screen, each side, as the frame draws it; and
 * its status bar (a phone's and a tablet's, above the page, as the device's
 * browser starts below it), part of the screen.
 */
function frameOf(kind: Kind, framed: boolean, rotated: boolean): { top: number; side: number; bottom: number; status: number } {
  if (!framed) return { top: 0, side: 0, bottom: 0, status: 0 };
  if (kind === "phone") return { top: 12, side: 12, bottom: 12, status: rotated ? 0 : 47 };
  if (kind === "tablet") return { top: 18, side: 18, bottom: 18, status: 24 };
  return { top: 38, side: 1, bottom: 1, status: 0 };
}

/** A phone's or tablet's status bar: the time, the signal and the battery. */
function StatusBar({ kind, height }: { kind: Kind; height: number }) {
  return (
    <div className={"duet-device-status is-" + kind} style={{ height }} aria-hidden="true">
      <span>9:41</span>
      <span className="duet-device-status-icons">
        <i className="is-signal" />
        <i className="is-wifi" />
        <i className="is-battery" />
      </span>
    </div>
  );
}

export function Devices({
  onClose,
  breakpoints,
}: {
  onClose: () => void;
  /** The project's breakpoints: which size (Mobile, Tablet, Desktop) a device's width is. */
  breakpoints?: { tablet: number; desktop: number };
}) {
  const locked = useViewportLocked();
  const [chosen, setChosen] = useState<string>(() => {
    const saved = remembered<unknown>(CHOSEN_KEY, DEFAULT_DEVICE);
    return typeof saved === "string" && DEVICES.some((device) => device.id === saved) ? saved : DEFAULT_DEVICE;
  });
  const [framed, setFramed] = useState<boolean>(() => remembered(FRAMES_KEY, true));
  const [rotated, setRotated] = useState<boolean>(() => remembered(ROTATED_KEY, false));
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(() => remembered(ZOOM_KEY, "fit"));
  // Each frame's address: the page the device's editor is on now (it keeps
  // it, FRAME_ADDRESS_KEY), so another device or a reload opens there; at
  // first, the page Devices opened on.
  const [reload, setReload] = useState(0);
  const [address, setAddress] = useState(() => {
    // duet code's own page opens the one its ?at= names; a page of the site, itself.
    const first = HOST_PAGE ? safeAt(new URLSearchParams(location.search).get("at")) : location.pathname + location.search;
    try {
      sessionStorage.setItem(FRAME_ADDRESS_KEY, first);
    } catch {
      /* not kept */
    }
    return first;
  });
  const frameAddress = () => {
    try {
      return sessionStorage.getItem(FRAME_ADDRESS_KEY) ?? address;
    } catch {
      return address;
    }
  };
  // Where the device is: the browser frame's address, and the phone's link.
  const [frameAt, setFrameAt] = useState(address);
  useEffect(() => {
    const timer = setInterval(() => setFrameAt(frameAddress()), 500);
    return () => clearInterval(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (next: () => void) => {
    setAddress(frameAddress());
    next();
  };
  useEffect(() => storage.set(CHOSEN_KEY, JSON.stringify(chosen)), [chosen]);
  useEffect(() => storage.set(FRAMES_KEY, JSON.stringify(framed)), [framed]);
  useEffect(() => storage.set(ROTATED_KEY, JSON.stringify(rotated)), [rotated]);
  useEffect(() => storage.set(ZOOM_KEY, JSON.stringify(zoom)), [zoom]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      // Esc in the device's editor (a menu, a card) is that editor's.
      if (event.composedPath().some((node) => (node as Element).hasAttribute?.("data-duet-device-chrome"))) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [onClose]);

  const shown = useMemo(
    () =>
      DEVICES.filter((device) => device.id === chosen).map((device) =>
        rotated ? { ...device, width: device.height, height: device.width } : device,
      ),
    [chosen, rotated],
  );

  // Fit: one scale for all, so they keep their sizes against each other, and
  // the tallest fits the room there is.
  const stage = useRef<HTMLDivElement>(null);
  // The bar along the bottom: the device's editor's pieces sit above it
  // (--duet-chrome-bottom, on the overlay's host). Closing, what that editor
  // drew here goes with it.
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = bar.current;
    const root = element?.getRootNode();
    const host = root instanceof ShadowRoot ? (root.host as HTMLElement) : undefined;
    if (!element || !host || !(root instanceof ShadowRoot)) return;
    const measure = () => host.style.setProperty("--duet-chrome-bottom", element.offsetHeight + "px");
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      host.style.removeProperty("--duet-chrome-bottom");
      root.querySelectorAll("[data-duet-device-chrome]").forEach((left) => left.remove());
    };
  }, []);
  const [room, setRoom] = useState({ width: window.innerWidth, height: window.innerHeight - 120 });
  useLayoutEffect(() => {
    const measure = () => {
      const box = stage.current?.getBoundingClientRect();
      if (box) setRoom({ width: box.width, height: box.height });
    };
    measure();
    // Its room changes with the window, and with the code panel beside it.
    const observer = new ResizeObserver(measure);
    if (stage.current) observer.observe(stage.current);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  // Fit: the tallest in the room's height, and the row in its width.
  const rowWidth = shown.reduce((sum, device) => sum + device.width + frameOf(device.kind, framed, rotated).side * 2, 0);
  const scale =
    zoom === "fit"
      ? Math.max(
          0.2,
          Math.min(
            1,
            (room.width - 56 - 32 * Math.max(0, shown.length - 1)) / Math.max(1, rowWidth),
            ...shown.map((device) => {
              const frame = frameOf(device.kind, framed, rotated);
              return (room.height - 64) / (device.height + frame.top + frame.bottom);
            }),
          ),
        )
      : Number(zoom);



  return (
    <div className="duet-devices" role="dialog" aria-label="Devices">
      <div className={"duet-devices-stage" + (shown.every((device) => device.kind !== "desktop") ? " is-beside-code" : "")} ref={stage}>
        {shown.map((device) => {
          const frame = frameOf(device.kind, framed, rotated);
          const outerWidth = device.width + frame.side * 2;
          const outerHeight = device.height + frame.top + frame.bottom;
          return (
            <figure key={device.id + (rotated ? "-l" : "")} className="duet-device">
              <div className="duet-device-head">
                <figcaption>
                  {device.name} <small>{device.width} × {device.height}</small>
                </figcaption>
                <button
                  type="button"
                  className="duet-device-reload"
                  aria-label="Reload"
                  title="Load the page the device is on again"
                  onClick={() => choose(() => setReload((n) => n + 1))}
                >
                  <MdRefresh aria-hidden="true" />
                </button>
                {(() => {
                  const size = VIEWPORT_STEP_LABEL[viewportStepFor(device.width, breakpoints)];
                  return (
                    <button
                      type="button"
                      className={"duet-viewport-lock" + (locked ? " is-on" : "")}
                      aria-pressed={locked}
                      title={
                        locked
                          ? `Edits are locked to ${size}: a property changed here changes on ${size.toLowerCase()} screens only, and the other sizes keep theirs. Click to edit every size again.`
                          : `Lock edits to ${size}: a property changed here would change on ${size.toLowerCase()} screens only (written as Responsive), and the other sizes keep theirs.`
                      }
                      onClick={() => setViewportLocked(!locked)}
                    >
                      {locked ? <MdLock aria-hidden="true" /> : <MdLockOpen aria-hidden="true" />}
                      <span>{locked ? `Edits: ${size} only` : `Lock edits to ${size}`}</span>
                    </button>
                  );
                })()}
              </div>
              <div className={"duet-device-room" + (locked ? " is-locked" : "")} style={{ width: outerWidth * scale, height: outerHeight * scale }}>
                <div
                  className={"duet-device-frame" + (framed ? ` is-framed is-${device.kind}` : "")}
                  style={{ width: outerWidth, height: outerHeight, transform: `scale(${scale})` }}
                >
                  {framed && device.kind === "desktop" && (
                    <div className="duet-device-browser" aria-hidden="true">
                      <span className="duet-device-dots">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="duet-device-address">{frameAt.replace(/[?&]duet=code\b/, "")}</span>
                    </div>
                  )}
                  {frame.status > 0 && (
                    <div className="duet-device-screen-top" style={{ top: frame.top, left: frame.side, width: device.width }}>
                      <StatusBar kind={device.kind} height={frame.status} />
                      {device.kind === "phone" && <span className="duet-device-island" aria-hidden="true" />}
                    </div>
                  )}
                  <iframe
                    key={reload}
                    name={DEVICE_FRAME}
                    title={`${device.name}, ${device.width} by ${device.height - frame.status}`}
                    src={address}
                    style={{ width: device.width, height: device.height - frame.status, top: frame.top + frame.status, left: frame.side }}
                  />
                </div>
              </div>
            </figure>
          );
        })}
      </div>
      <footer className="duet-devices-bar" ref={bar}>
        {/* The device's editor draws its controls here (EditorBar). */}
        <div className="duet-devices-tools" data-duet-bar-tools="" />
        <span className="duet-devices-spacer" />
        <BarSelect
          label="Device"
          className="duet-devices-picker"
          icon={<MdDevices aria-hidden="true" />}
          value={chosen}
          options={DEVICES.map((device) => ({
            value: device.id,
            label: device.name,
            hint: device.width + " × " + device.height,
            group: KINDS.find(({ kind }) => kind === device.kind)!.label + "s",
          }))}
          onChange={(value) => choose(() => setChosen(value))}
        />
        <ViewMenu
          framed={framed}
          onFramed={setFramed}
          rotated={rotated}
          onRotated={(on) => choose(() => setRotated(on))}
          zoom={zoom}
          zooms={ZOOMS}
          onZoom={setZoom}
        />
        <DialogBoundary name="Run on mobile">
          <RunOnMobile />
        </DialogBoundary>
        <button type="button" className="duet-devices-close" aria-label="Close Devices (Esc)" title="Close (Esc)" onClick={onClose}>
          ×
        </button>
      </footer>
    </div>
  );
}
