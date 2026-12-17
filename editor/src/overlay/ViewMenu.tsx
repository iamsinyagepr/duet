// How the device is shown, in one button of the Devices bar: its frame,
// landscape, and the zoom, in a popover above it, so the bar stays one line.
import { useEffect, useRef, useState } from "react";
import { MdBrightnessAuto, MdDarkMode, MdExpandLess, MdLightMode, MdTune } from "react-icons/md";
import { bothWindows } from "../host/portal";
import { Pop } from "./Pop";
import { useEditorTheme, type ThemeChoice } from "./theme";

const THEMES: { value: ThemeChoice; label: string; Icon: typeof MdLightMode }[] = [
  { value: "system", label: "As the system", Icon: MdBrightnessAuto },
  { value: "light", label: "Light", Icon: MdLightMode },
  { value: "dark", label: "Dark", Icon: MdDarkMode },
];

export function ViewMenu<Z extends string>({
  framed,
  onFramed,
  rotated,
  onRotated,
  zoom,
  zooms,
  onZoom,
}: {
  framed: boolean;
  onFramed: (on: boolean) => void;
  rotated: boolean;
  onRotated: (on: boolean) => void;
  zoom: Z;
  zooms: readonly Z[];
  onZoom: (zoom: Z) => void;
}) {
  const [open, setOpen] = useState(false);
  const { choice, choose } = useEditorTheme();
  const root = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(root.current as EventTarget) && !path.includes(pop.current as EventTarget)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const away = () => setOpen(false);
    bothWindows.addEventListener("pointerdown", outside, true);
    bothWindows.addEventListener("keydown", escape, true);
    window.addEventListener("blur", away);
    return () => {
      bothWindows.removeEventListener("pointerdown", outside, true);
      bothWindows.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", away);
    };
  }, [open]);
  const zoomLabel = (value: Z) => (value === "fit" ? "Fit" : `${Number(value) * 100}%`);

  return (
    <div className="duet-bar-anchor" ref={root}>
      <button
        type="button"
        className="duet-bar-select-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Frames, landscape and zoom"
        onClick={() => setOpen((on) => !on)}
      >
        <MdTune aria-hidden="true" />
        <span>{zoomLabel(zoom)}</span>
        <MdExpandLess aria-hidden="true" className={"duet-bar-select-chevron" + (open ? " is-open" : "")} />
      </button>
      {open && (
        <Pop anchor={root} ref={pop} className="duet-view" role="dialog" aria-label="View">
          <button type="button" role="switch" aria-checked={framed} className="duet-view-row" onClick={() => onFramed(!framed)}>
            <span>Frames</span>
            <span className={"duet-launcher-switch" + (framed ? " is-on" : "")} aria-hidden="true" />
          </button>
          <button type="button" role="switch" aria-checked={rotated} className="duet-view-row" onClick={() => onRotated(!rotated)}>
            <span>Landscape</span>
            <span className={"duet-launcher-switch" + (rotated ? " is-on" : "")} aria-hidden="true" />
          </button>
          <div className="duet-bar-select-group">Zoom</div>
          <div className="duet-view-zooms" role="radiogroup" aria-label="Zoom">
            {zooms.map((value) => (
              <button key={value} type="button" role="radio" aria-checked={value === zoom} onClick={() => onZoom(value)}>
                {zoomLabel(value)}
              </button>
            ))}
          </div>
          {/* The editor's own colours, not the page's. */}
          <div className="duet-bar-select-group">Editor theme</div>
          <div className="duet-view-zooms duet-view-themes" role="radiogroup" aria-label="Editor theme">
            {THEMES.map(({ value, label, Icon }) => (
              <button key={value} type="button" role="radio" aria-checked={value === choice} aria-label={label} title={label} onClick={() => choose(value)}>
                <Icon aria-hidden="true" />
              </button>
            ))}
          </div>
        </Pop>
      )}
    </div>
  );
}
