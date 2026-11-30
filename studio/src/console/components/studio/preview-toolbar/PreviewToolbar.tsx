import { type ReactNode, useState } from "react";
import { MdTouchApp, MdMoreHoriz, MdWeb, MdScreenRotation, MdLightMode, MdDarkMode, MdKeyboard, MdKeyboardHide } from "react-icons/md";
import { previewScreen } from "../../../../lib/studio/devices";
import type { PreviewSettings } from "../../../../lib/studio/types";
import StudioContextMenu, { type MenuItem } from "../../../../components/studio/StudioContextMenu";
import { screens } from "../../../constants/studio/preview-toolbar/index";

/**
 * One row, never wrapping: Inspect, screen size, then the workspace's extras
 * (live data, preview settings). The preview's own light/dark and every
 * screen size also live in Preview settings, so a narrow preview drops the
 * screen buttons rather than wrapping onto a second row.
 */
export function PreviewToolbar({
  settings,
  inspect,
  onInspectChange,
  onChange,
  leading,
  children,
  compact,
  trailing,
}: {
  settings: PreviewSettings;
  inspect: boolean;
  onInspectChange: (inspect: boolean) => void;
  onChange: (patch: Partial<PreviewSettings>) => void;
  leading?: ReactNode;
  children?: ReactNode;
  /**
   * Small (the floating preview): Inspect stays, screen sizes and the extra
   * actions go in a "⋯" menu with these items after the screen sizes.
   */
  compact?: { menu: MenuItem[] };
  /** Always shown last (the fold button). */
  trailing?: ReactNode;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  if (compact)
    return (
      <div className="studio-preview-heading is-compact" role="toolbar" aria-label="Preview controls">
        {leading}
        <button
          type="button"
          role="switch"
          aria-label="Inspect mode"
          aria-checked={inspect}
          className="studio-preview-inspect"
          title={inspect ? "Inspecting: click an element to select its source, right-click it to change it." : "Inspect: click an element in the preview to select its source."}
          onClick={() => onInspectChange(!inspect)}
        >
          <MdTouchApp aria-hidden="true" />
          <span>Inspect</span>
        </button>
        <div className="studio-preview-toolbar-extras">
          <button
            type="button"
            className="studio-icon-button"
            aria-label="More preview controls"
            aria-haspopup="menu"
            title="Screen size, theme, dock"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenu({ x: box.right - 220, y: box.bottom + 6 });
            }}
          >
            <MdMoreHoriz aria-hidden="true" />
          </button>
          {trailing}
        </div>
        {menu && (
          <StudioContextMenu
            label="Preview controls"
            x={menu.x}
            y={menu.y}
            items={[
              ...screens.map(({ id, label, Icon }, index) => ({
                label: label + " screen",
                icon: <Icon />,
                hint: (settings.device === id ? "✓ " : "") + previewScreen(id, settings.screens).width + "px",
                section: index === 0 ? "Screen size" : undefined,
                onSelect: () => onChange({ device: id }),
              })),
              {
                label: "Browser mode",
                icon: <MdWeb />,
                hint: settings.browser ? "✓" : "",
                section: "Display",
                onSelect: () => onChange({ browser: !settings.browser }),
              },
              ...(settings.device === "desktop"
                ? []
                : [
                    {
                      label: settings.landscape ? "Rotate to portrait" : "Rotate to landscape",
                      icon: <MdScreenRotation />,
                      hint: settings.landscape ? "✓" : "",
                      onSelect: () => onChange({ landscape: !settings.landscape }),
                    },
                  ]),
              ...compact.menu,
            ]}
            onClose={() => setMenu(undefined)}
          />
        )}
      </div>
    );
  return (
    <div
      className="studio-preview-heading"
      role="toolbar"
      aria-label="Preview controls"
    >
      {leading}
      <button
        type="button"
        role="switch"
        aria-label="Inspect mode"
        aria-checked={inspect}
        className="studio-preview-inspect"
        title={
          inspect
            ? "Inspecting: click an element to select its source, right-click it to change it. Click to use the app instead."
            : "Inspect: click an element in the preview to select its source."
        }
        onClick={() => onInspectChange(!inspect)}
      >
        <MdTouchApp aria-hidden="true" />
        <span>Inspect</span>
      </button>
      <div
        className="studio-preview-screen-buttons"
        role="group"
        aria-label="Screen size"
      >
        {screens.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-label={label + " screen"}
            title={label + " - " + previewScreen(id, settings.screens).label + ", " + previewScreen(id, settings.screens).width + "px"}
            aria-pressed={settings.device === id}
            onClick={() => onChange({ device: id })}
          >
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="studio-preview-screen-buttons" role="group" aria-label="Display">
        <button
          type="button"
          aria-label="Browser mode"
          aria-pressed={!!settings.browser}
          title={settings.browser ? "Hide the browser bar" : "Browser mode: the app in a browser, with its address"}
          onClick={() => onChange({ browser: !settings.browser })}
        >
          <MdWeb aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Rotate"
          aria-pressed={!!settings.landscape && settings.device !== "desktop"}
          disabled={settings.device === "desktop"}
          title={
            settings.device === "desktop"
              ? "Rotate: phone and tablet only"
              : settings.landscape
                ? "Rotate to portrait"
                : "Rotate to landscape"
          }
          onClick={() => onChange({ landscape: !settings.landscape })}
        >
          <MdScreenRotation aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Laptop keyboard"
          aria-pressed={settings.device === "desktop" && settings.laptopKeyboard !== false}
          disabled={settings.device !== "desktop"}
          title={
            settings.device !== "desktop"
              ? "Laptop keyboard: desktop only"
              : settings.laptopKeyboard === false
                ? "Show the laptop's keyboard (while there's room for it)"
                : "Hide the laptop's keyboard: a bigger screen"
          }
          onClick={() => onChange({ laptopKeyboard: settings.laptopKeyboard === false ? undefined : false })}
        >
          {settings.laptopKeyboard === false ? <MdKeyboardHide aria-hidden="true" /> : <MdKeyboard aria-hidden="true" />}
        </button>
        <button
          type="button"
          aria-label="Preview theme"
          aria-pressed={settings.theme === "dark"}
          title={settings.theme === "dark" ? "Preview in the light theme" : "Preview in the dark theme"}
          onClick={() => onChange({ theme: settings.theme === "dark" ? "light" : "dark" })}
        >
          {settings.theme === "dark" ? <MdLightMode aria-hidden="true" /> : <MdDarkMode aria-hidden="true" />}
        </button>
      </div>
      <div className="studio-preview-toolbar-extras">{children}</div>
      {trailing}
    </div>
  );
}

export default PreviewToolbar;
