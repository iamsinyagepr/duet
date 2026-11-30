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

/** Common screens, CSS pixels, upright. */
const DEVICES: Device[] = [
  { id: "iphone-se", name: "iPhone SE", kind: "phone", width: 375, height: 667 },
  { id: "iphone-15", name: "iPhone 15", kind: "phone", width: 393, height: 852 },
  { id: "pixel-8", name: "Pixel 8", kind: "phone", width: 412, height: 915 },
  { id: "galaxy-s", name: "Galaxy S", kind: "phone", width: 360, height: 780 },
  { id: "ipad-mini", name: "iPad mini", kind: "tablet", width: 768, height: 1024 },
  { id: "ipad-air", name: "iPad Air", kind: "tablet", width: 820, height: 1180 },
  { id: "ipad-pro", name: "iPad Pro 12.9", kind: "tablet", width: 1024, height: 1366 },
  { id: "laptop", name: "Laptop", kind: "desktop", width: 1280, height: 800 },
  { id: "desktop", name: "Desktop", kind: "desktop", width: 1440, height: 900 },
  { id: "full-hd", name: "Full HD", kind: "desktop", width: 1920, height: 1080 },
];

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

export function Devices({ onClose }: { onClose: () => void }) {
  const [chosen, setChosen] = useState<string>(() => {
    const saved = remembered<unknown>(CHOSEN_KEY, "iphone-15");
    return typeof saved === "string" && DEVICES.some((device) => device.id === saved) ? saved : "iphone-15";
  });
  const [framed, setFramed] = useState<boolean>(() => remembered(FRAMES_KEY, true));
  const [rotated, setRotated] = useState<boolean>(() => remembered(ROTATED_KEY, false));
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(() => remembered(ZOOM_KEY, "fit"));
  // Each frame's address: the page the editor is on, as Devices opened.
  const [address, setAddress] = useState(() => location.pathname + location.search);
  const [reload, setReload] = useState(0);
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
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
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
      <div className="duet-devices-stage" ref={stage}>
        {shown.map((device) => {
          const frame = frameOf(device.kind, framed, rotated);
          const outerWidth = device.width + frame.side * 2;
          const outerHeight = device.height + frame.top + frame.bottom;
          return (
            <figure key={device.id + (rotated ? "-l" : "")} className="duet-device">
              <figcaption>
                {device.name} <small>{device.width} × {device.height}</small>
              </figcaption>
              <div className="duet-device-room" style={{ width: outerWidth * scale, height: outerHeight * scale }}>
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
                      <span className="duet-device-address">{address}</span>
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
        <strong>Devices</strong>
        <div className="duet-devices-chips" role="radiogroup" aria-label="Device">
          {(["phone", "tablet", "desktop"] as const).map((kind) => (
            <div key={kind} className="duet-devices-kind">
              {DEVICES.filter((device) => device.kind === kind).map((device) => (
                <button
                  key={device.id}
                  type="button"
                  role="radio"
                  aria-checked={chosen === device.id}
                  className={"duet-devices-chip" + (chosen === device.id ? " is-on" : "")}
                  onClick={() => setChosen(device.id)}
                  title={`${device.width} × ${device.height}`}
                >
                  {device.name}
                </button>
              ))}
            </div>
          ))}
        </div>
        <span className="duet-devices-spacer" />
        <label className="duet-devices-switch">
          <input type="checkbox" checked={framed} onChange={(event) => setFramed(event.target.checked)} /> Frames
        </label>
        <label className="duet-devices-switch">
          <input type="checkbox" checked={rotated} onChange={(event) => setRotated(event.target.checked)} /> Landscape
        </label>
        <select className="duet-devices-zoom" aria-label="Zoom" value={zoom} onChange={(event) => setZoom(event.target.value as (typeof ZOOMS)[number])}>
          {ZOOMS.map((value) => (
            <option key={value} value={value}>
              {value === "fit" ? "Fit" : `${Number(value) * 100}%`}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="duet-devices-button"
          title="Show the page the editor is on now, from the top"
          onClick={() => {
            setAddress(location.pathname + location.search);
            setReload((n) => n + 1);
          }}
        >
          Reload
        </button>
        <button type="button" className="duet-devices-close" aria-label="Close Devices (Esc)" title="Close (Esc)" onClick={onClose}>
          ×
        </button>
      </footer>
    </div>
  );
}
