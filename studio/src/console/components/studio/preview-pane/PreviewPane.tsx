import type { PageDataImport } from "../../../../lib/studio/pageData";
import { useRef, useState, useEffect, useCallback, type FocusEvent } from "react";
import { MdSignalCellularAlt, MdWifi, MdBatteryFull } from "react-icons/md";
import { previewDevices, previewScreen, previewScreens } from "../../../../lib/studio/devices";
import StudioContextMenu from "../../../../components/studio/StudioContextMenu";
import type { SourceAnalysis } from "../../../../lib/studio/languageService";
import { type StudioConfig, FONT_FAMILY, configVariables, googleFontHref } from "../../../../lib/studio/projectConfig";
import type { SourceSelection } from "../../../../lib/studio/sourceTree";
import type { PreviewSettings } from "../../../../lib/studio/types";
import type { PageTransition } from "../../../../lib/studio/pageTransitions";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";
import SourceRenderer from "../../../../components/studio/SourceRenderer";

/**
 * Each transition as the generated app plays it (flutterProject.ts):
 * "platform" as Android's, a fade up from slightly smaller.
 */
const enterFrames: Partial<Record<PageTransition, Keyframe[]>> = {
  platform: [
    { opacity: 0, transform: "scale(0.94)" },
    { opacity: 1, transform: "none" },
  ],
  fade: [{ opacity: 0 }, { opacity: 1 }],
  slideUp: [
    { opacity: 0, transform: "translateY(8%)" },
    { opacity: 1, transform: "none" },
  ],
  slideLeft: [{ transform: "translateX(100%)" }, { transform: "none" }],
};

export function PreviewPane({
  documentId,
  selectedSource,
  selectElements = false,
  onSelectSource,
  onOpenComponentAt,
  onSourceMenu,
  onSelectNotice,
  analysis,
  shellAnalysis,
  settings,
  pageKey,
  transition,
  components,
  componentVariants,
  config,
  frameless = false,
  onSettingsChange,
  browser,
  address = "/",
  pageData,
}: {
  /** Changes the preview's settings: with it, the size label picks the screen. */
  onSettingsChange?: (patch: Partial<PreviewSettings>) => void;
  /** A browser's bar above the app; absent follows the settings (browser mode). */
  browser?: boolean;
  /** The page's address, for the browser bar. */
  address?: string;
  /** The page's Data settings, run in the preview. */
  pageData?: PageDataImport[];
  documentId?: string;
  selectedSource?: SourceSelection;
  selectElements?: boolean;
  onSelectSource?: (selection: SourceSelection) => void;
  /** Ctrl+right-click: where the element came from, innermost first. */
  onOpenComponentAt?: (origins: SourceSelection[]) => void;
  /** Inspecting: the action message (its toast) was picked: its settings. */
  onSelectNotice?: () => void;
  /** Inspecting: a right-click on an element opens its code's menu (the editor's), there. */
  onSourceMenu?: (selection: SourceSelection, x: number, y: number) => void;
  config?: StudioConfig;
  frameless?: boolean;
  analysis: SourceAnalysis;
  shellAnalysis?: SourceAnalysis;
  settings: PreviewSettings;
  pageKey?: string;
  /** Played when its id changes: the page a Navigate opened entering. */
  transition?: { kind: PageTransition; id: number };
  components?: Record<string, SourceAnalysis>;
  componentVariants?: Record<string, string>;
}) {
  const host = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState({ width: 400, height: 700 });
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () =>
      setAvailable({
        width: element.clientWidth,
        height: element.clientHeight,
      });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const live = useLivePreview();
  // No device frame only where the place has none (a phone's editor, the
  // desktop's preview window). Browser mode adds a bar.
  const browserBar = browser ?? !!settings.browser;
  // A phone or tablet turned on its side: its screen's sides swapped, a
  // slimmer status bar.
  const turned = !frameless && !!settings.landscape && settings.device !== "desktop";
  const screen = previewScreen(settings.device, settings.screens);
  const spec = {
    ...previewDevices[settings.device],
    width: screen.width,
    height: screen.height,
    label: screen.label + " - " + screen.ratio,
  };
  const [screenMenu, setScreenMenu] = useState<{ x: number; y: number }>();
  const device = turned
    ? {
        ...spec,
        width: spec.height,
        height: spec.width,
        status: Math.min(spec.status, 24),
        label: spec.label + " / landscape",
      }
    : spec;
  // A phone's or tablet's keyboard, up while an input in the preview has focus.
  const touch = !frameless && settings.device !== "desktop";
  const [typing, setTyping] = useState<HTMLElement | null>(null);
  const keyboardHeight = touch && typing ? keyboardHeightFor(settings.device, turned) : 0;
  useEffect(() => {
    if (!touch) setTyping(null);
  }, [touch]);
  useEffect(() => {
    // The focused field stays in sight above the keyboard.
    if (typing) requestAnimationFrame(() => typing.scrollIntoView({ block: "nearest" }));
  }, [typing, keyboardHeight]);
  const onFocusIn = useCallback(
    (event: FocusEvent) => {
      if (touch && takesTyping(event.target)) setTyping(event.target as HTMLElement);
    },
    [touch],
  );
  const onFocusOut = useCallback((event: FocusEvent) => {
    if (!takesTyping(event.relatedTarget)) setTyping(null);
  }, []);
  const width = frameless ? Math.max(1, available.width) : device.width,
    outerWidth = width + device.bezel * 2,
    outerHeight = device.height + device.bezel * 2;
  // The desktop is a laptop: its screen on a keyboard deck a little wider.
  const laptop = !frameless && settings.device === "desktop";
  const fitScale = (width: number, height: number) =>
    Math.max(0.05, Math.min(1, (available.width - 24) / width, (available.height - 38) / height));
  // Its keyboard shows while it shrinks the screen by less than a tenth;
  // otherwise (or when it's turned off) the base is clipped to its edge.
  const fullBase = laptopBase(outerWidth);
  const keyboard =
    settings.laptopKeyboard !== false &&
    fitScale(fullBase.width, outerHeight + fullBase.height) >= fitScale(fullBase.width, outerHeight + LAPTOP_HINGE + LAPTOP_LIP) * 0.9;
  const base = keyboard ? fullBase : { ...fullBase, height: LAPTOP_HINGE + LAPTOP_LIP };
  // The keyboard folds away or out: the laptop animates while it does (only
  // then, so resizing the window doesn't lag behind).
  // The class goes on in the very render that changes it: a transition
  // takes its timing from the style it changes to.
  const [stillFolding, setFolding] = useState(false);
  const shownKeyboard = useRef(keyboard);
  const folding = stillFolding || shownKeyboard.current !== keyboard;
  useEffect(() => {
    if (shownKeyboard.current === keyboard) return;
    shownKeyboard.current = keyboard;
    setFolding(true);
    const timer = window.setTimeout(() => setFolding(false), 480);
    return () => window.clearTimeout(timer);
  }, [keyboard]);
  const totalWidth = laptop ? base.width : outerWidth,
    totalHeight = laptop ? outerHeight + base.height : outerHeight;
  const scale = fitScale(totalWidth, totalHeight);
  const minHeight = frameless
    ? Math.max(1, available.height - (browserBar ? BROWSER_BAR : 0))
    : device.height - device.status - device.home - (browserBar && settings.device !== "desktop" ? BROWSER_BAR : 0);
  const renderSettings = frameless
    ? { ...settings, device: "mobile" as const }
    : settings;
  useEffect(() => {
    viewport.current?.scrollTo({ top: 0 });
  }, [pageKey, settings.device, settings.landscape, frameless]);
  useEffect(() => {
    const element = viewport.current;
    const frames = transition && enterFrames[transition.kind];
    if (!element || !frames || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = element.animate(frames, {
      duration: 300,
      easing: "cubic-bezier(0.33, 1, 0.68, 1)",
    });
    return () => animation.cancel();
    // Only a new transition plays: not a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transition?.id]);
  const errors = [
    ...analysis.diagnostics,
    ...(shellAnalysis?.diagnostics ?? []),
    ...Object.values(components ?? {}).flatMap(
      (component) => component.diagnostics,
    ),
  ].filter((issue) => issue.severity === "error");
  const content = (
    <div
      ref={viewport}
      onFocus={onFocusIn}
      onBlur={onFocusOut}
      data-select-elements={selectElements || undefined}
      onClickCapture={(event) => {
        if (!selectElements && !event.altKey) return;
        if (onSelectNotice && event.target instanceof Element && event.target.closest("[data-studio-notice]")) {
          event.preventDefault();
          event.stopPropagation();
          onSelectNotice();
          return;
        }
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("[data-studio-source]")
            : null;
        if (!target || !event.currentTarget.contains(target) || !onSelectSource)
          return;
        event.preventDefault();
        event.stopPropagation();
        onSelectSource({
          documentId: target.dataset.studioSource ?? "",
          from: Number(target.dataset.studioFrom),
          to: Number(target.dataset.studioTo),
        });
      }}
      onContextMenuCapture={(event) => {
        if (onSourceMenu && selectElements && !(event.ctrlKey || event.metaKey)) {
          const target =
            event.target instanceof Element ? event.target.closest<HTMLElement>("[data-studio-source]") : null;
          if (!target || !event.currentTarget.contains(target)) return;
          event.preventDefault();
          event.stopPropagation();
          onSourceMenu(
            { documentId: target.dataset.studioSource ?? "", from: Number(target.dataset.studioFrom), to: Number(target.dataset.studioTo) },
            event.clientX,
            event.clientY,
          );
          return;
        }
        if (!onOpenComponentAt || !(event.ctrlKey || event.metaKey)) return;
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("[data-studio-source]")
            : null;
        if (!target || !event.currentTarget.contains(target)) return;
        event.preventDefault();
        event.stopPropagation();
        const origins = JSON.parse(target.dataset.studioOrigins ?? "[]") as SourceSelection[];
        onOpenComponentAt(origins.length ? origins : [{ documentId: target.dataset.studioSource ?? "", from: Number(target.dataset.studioFrom), to: Number(target.dataset.studioTo) }]);
      }}
      className="studio-preview-viewport"
      role="region"
      aria-label={
        frameless ? "Scrollable preview" : "Scrollable device preview"
      }
      tabIndex={0}
      style={
        frameless
          ? undefined
          : {
              top: device.status + (browserBar && settings.device !== "desktop" ? BROWSER_BAR : 0),
              bottom: keyboardHeight || device.home,
            }
      }
    >
      {live?.mode === "live" && live.status !== "ready" && (
        <div className="studio-live-banner" role="status">
          {live.status === "loading"
            ? "Loading live catalogue..."
            : live.error ||
              "Live data unavailable. Open Live storefront data to reconnect."}
        </div>
      )}
      {errors.length ? (
        <div className="studio-preview-error" role="status">
          <strong>Fix source to update the preview</strong>
          <p>{errors[0].message}</p>
          <small>Your source is still saved locally.</small>
        </div>
      ) : (
        <div
          className="studio-preview-canvas"
          style={{ width: "100%", minHeight }}
        >
          <div
            className={`studio-source-stage${shellAnalysis ? " studio-app-stage" : ""}`}
            style={{ minHeight }}
          >
            {shellAnalysis && (
              <SourceRenderer
                documentId="shared-shell"
                selectedSource={selectedSource}
                analysis={shellAnalysis}
                settings={renderSettings}
                width={width}
                height={minHeight}
                components={components}
                componentVariants={componentVariants}
                config={config}
              />
            )}
            <SourceRenderer
              documentId={documentId}
              selectedSource={selectedSource}
              pageData={pageData}
              analysis={analysis}
              settings={renderSettings}
              width={width}
              height={minHeight}
              components={components}
              componentVariants={componentVariants}
              config={config}
            />
          </div>
        </div>
      )}
    </div>
  );
  return (
    <div
      ref={host}
      className={`studio-preview-host${frameless ? " is-frameless" : ""}`}
    >
      {/* The project's typeface (Config's font), loaded for the preview. */}
      {config?.font && FONT_FAMILY.test(config.font) && <link rel="stylesheet" href={googleFontHref(config.font)} />}
      {frameless ? (
        <div
          className={`studio-preview-device studio-preview-unframed fixture-content fixture-theme-${settings.theme}${browserBar ? " has-browser" : ""}`}
          style={configVariables(config, settings.theme)}
        >
          {browserBar && <BrowserBar address={address} />}
          {content}
        </div>
      ) : (
        <>
          <div
            className={`studio-preview-device studio-device-${settings.device} fixture-content fixture-theme-${settings.theme}${folding ? " is-folding" : ""}`}
            style={{
              ...configVariables(config, settings.theme),
              width: totalWidth * scale,
              height: totalHeight * scale,
            }}
          >
            <div
              className={laptop ? "studio-laptop" : "studio-device-scaler"}
              style={{ width: totalWidth, height: totalHeight, transform: "scale(" + scale + ")" }}
            >
            <div
              className="studio-device-shell"
              style={{
                width: outerWidth,
                height: outerHeight,
                padding: device.bezel,
              }}
            >
              <div
                className="studio-device-screen"
                style={{ width, height: device.height }}
              >
                <div
                  className="studio-device-status"
                  style={{ height: device.status }}
                  aria-label="Example device status bar"
                >
                  {settings.device === "desktop" ? (
                    <>
                      <span className="studio-browser-lights">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="studio-browser-address">
                        {PREVIEW_HOST + address}
                      </span>
                      <span>+ </span>
                    </>
                  ) : (
                    <>
                      <strong>9:41</strong>
                      {settings.device === "mobile" && !turned && (
                        <span className="studio-device-camera" />
                      )}
                      <span>
                        <MdSignalCellularAlt />
                        <MdWifi />
                        <MdBatteryFull />
                      </span>
                    </>
                  )}
                </div>
                {/* A phone's or tablet's browser: its bar under the status bar
                    (a desktop's status bar is a browser's already). */}
                {browserBar && settings.device !== "desktop" && <BrowserBar address={address} top={device.status} />}
                {content}
                {!!keyboardHeight && typing && (
                  <DeviceKeyboard height={keyboardHeight} home={device.home} target={typing} onDone={() => typing.blur()} />
                )}
                {!!device.home && !keyboardHeight && (
                  <div
                    className="studio-device-home"
                    style={{ height: device.home }}
                  >
                    <i />
                  </div>
                )}
              </div>
            </div>
            {laptop && <LaptopBase screenWidth={outerWidth} keyboard={keyboard} />}
            </div>
          </div>
          {onSettingsChange ? (
            <button
              type="button"
              className="studio-preview-size is-picker"
              aria-haspopup="menu"
              title="Pick a screen: smaller or larger phones, tablets and desktops"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                setScreenMenu({ x: box.left, y: box.top });
              }}
            >
              {width}×{device.height} / {Math.round(scale * 100)}% / {device.label} ▾
            </button>
          ) : (
            <span className="studio-preview-size">
              {width}px / {Math.round(scale * 100)}% / live source /{" "}
              {device.label}
            </span>
          )}
          {screenMenu && onSettingsChange && (
            <StudioContextMenu
              label="Screens"
              x={screenMenu.x}
              y={screenMenu.y}
              items={(["mobile", "tablet", "desktop"] as const).flatMap((kind) =>
                previewScreens[kind].map((option, index) => {
                  const current = kind === settings.device && option.id === screen.id;
                  return {
                    label: option.label,
                    hint: (current ? "✓ " : "") + option.width + "×" + option.height + " · " + option.ratio,
                    section: index === 0 ? { mobile: "Phones", tablet: "Tablets", desktop: "Desktops" }[kind] : undefined,
                    onSelect: () =>
                      onSettingsChange({ device: kind, screens: { ...settings.screens, [kind]: option.id } }),
                  };
                }),
              )}
              onClose={() => setScreenMenu(undefined)}
            />
          )}
        </>
      )}
    </div>
  );
}

const PREVIEW_HOST = "preview.upskale.app";
/** The browser bar's height, taken from the page's height. */
const BROWSER_BAR = 36;

/** A browser's bar: its lights and the page's address. */
function BrowserBar({ address, top = 0 }: { address: string; top?: number }) {
  return (
    <div className="studio-browser-bar" style={{ height: BROWSER_BAR, top }} aria-label="Browser address bar">
      <span className="studio-browser-lights" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="studio-browser-address" title={PREVIEW_HOST + address}>
        {PREVIEW_HOST + address}
      </span>
    </div>
  );
}

/**
 * A laptop's base, seen from the front as it lies open: a deck as deep as
 * LAPTOP_DEPTH, tilted away (rotateX) under a perspective, so its far edge
 * meets the screen's hinge and its near edge is wider; then its front lip.
 * What it takes on screen, worked out from that projection.
 */
const LAPTOP_PERSPECTIVE = 2200;
const LAPTOP_TILT = 62; // degrees from upright
const LAPTOP_DEPTH = 440;
const LAPTOP_HINGE = 12;
const LAPTOP_LIP = 18;
function laptopBase(screenWidth: number) {
  const tilt = (LAPTOP_TILT * Math.PI) / 180;
  const near = LAPTOP_PERSPECTIVE / (LAPTOP_PERSPECTIVE - LAPTOP_DEPTH * Math.sin(tilt));
  const deck = Math.round(LAPTOP_DEPTH * Math.cos(tilt) * near);
  const nearWidth = Math.round(screenWidth * near);
  return { width: nearWidth + 4, height: LAPTOP_HINGE + deck + LAPTOP_LIP, deck, nearWidth };
}

/** A laptop's keyboard rows: each key's width, in key units. */
const KEY_ROWS: number[][] = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
  [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.75],
  [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
  [1.25, 1.25, 1.25, 6, 1.25, 1.25, 1.25, 1.25],
];

/**
 * The open laptop's base under the desktop screen: the hinge it opens on,
 * the deck lying back from it (a mechanical keyboard, a trackpad) and the
 * front lip. Drawn only: nothing on it takes a click.
 */
function LaptopBase({ screenWidth, keyboard = true }: { screenWidth: number; keyboard?: boolean }) {
  const base = laptopBase(screenWidth);
  return (
    <div
      className={"studio-laptop-base" + (keyboard ? "" : " is-clipped")}
      style={{ width: base.width, height: keyboard ? base.height : LAPTOP_HINGE + LAPTOP_LIP }}
      aria-hidden="true"
    >
      <div className="studio-laptop-hinge" style={{ width: screenWidth * 0.96, height: LAPTOP_HINGE }} />
      {/* Clipped: the deck folds flat to nothing, the hinge onto the front lip. */}
      <div className="studio-laptop-plane" style={{ height: keyboard ? base.deck : 0 }}>
        <div
          className="studio-laptop-deck"
          style={{
            width: screenWidth,
            height: LAPTOP_DEPTH,
            transform: `perspective(${LAPTOP_PERSPECTIVE}px) rotateX(${keyboard ? LAPTOP_TILT : 90}deg)`,
          }}
        >
          <div className="studio-laptop-keyboard">
            {KEY_ROWS.map((row, index) => (
              <div key={index} className="studio-laptop-row">
                {row.map((size, key) => (
                  <span key={key} className="studio-laptop-key" style={{ flexGrow: size }} />
                ))}
              </div>
            ))}
          </div>
          <div className="studio-laptop-trackpad" />
        </div>
      </div>
      <div className="studio-laptop-lip" style={{ width: base.nearWidth, height: LAPTOP_LIP }}>
        <i />
      </div>
    </div>
  );
}

/** Whether an element takes typing: a text field, a text area, editable text. */
function takesTyping(element: EventTarget | null): boolean {
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  if (element instanceof HTMLInputElement)
    return !element.readOnly && !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image", "hidden"].includes(element.type);
  return element instanceof HTMLElement && element.isContentEditable;
}

/** How tall a device's keyboard stands, upright or on its side. */
function keyboardHeightFor(device: PreviewSettings["device"], turned: boolean): number {
  if (device === "tablet") return turned ? 380 : 320;
  return turned ? 200 : 290;
}

const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** Types into a field the way the user's typing does, so React sees it. */
function typeInto(target: HTMLElement, edit: (value: string, start: number, end: number) => [string, number]) {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
    if (target.isContentEditable) document.execCommand("insertText", false, edit("", 0, 0)[0]);
    return;
  }
  const start = target.selectionStart ?? target.value.length,
    end = target.selectionEnd ?? start;
  const [value, caret] = edit(target.value, start, end);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), "value")?.set;
  setter?.call(target, value);
  target.dispatchEvent(new Event("input", { bubbles: true }));
  try {
    target.setSelectionRange(caret, caret);
  } catch {
    // Some input types (email, number) have no selection.
  }
}

/**
 * A phone's or tablet's on-screen keyboard, up while a field in the preview
 * has focus. Its keys type into that field; pressing one never takes focus.
 */
function DeviceKeyboard({ height, home, target, onDone }: { height: number; home: number; target: HTMLElement; onDone: () => void }) {
  const [shift, setShift] = useState(false);
  const insert = (text: string) => {
    typeInto(target, (value, start, end) => [value.slice(0, start) + text + value.slice(end), start + text.length]);
    if (shift) setShift(false);
  };
  const erase = () =>
    typeInto(target, (value, start, end) =>
      start !== end ? [value.slice(0, start) + value.slice(end), start] : [value.slice(0, Math.max(0, start - 1)) + value.slice(start), Math.max(0, start - 1)],
    );
  const key = (label: string, onPress: () => void, className = "") => (
    <button
      key={label}
      type="button"
      tabIndex={-1}
      className={"studio-keyboard-key" + (className ? " " + className : "")}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {label}
    </button>
  );
  return (
    <div
      className="studio-device-keyboard"
      style={{ height, paddingBottom: Math.max(home, 6) }}
      role="group"
      aria-label="Example on-screen keyboard"
      onMouseDown={(event) => event.preventDefault()}
    >
      {KEYBOARD_ROWS.map((row, index) => (
        <div key={row} className="studio-keyboard-row">
          {index === 2 && key("⇧", () => setShift(!shift), "is-wide" + (shift ? " is-on" : ""))}
          {[...row].map((letter) => {
            const char = shift ? letter.toUpperCase() : letter;
            return key(char, () => insert(char));
          })}
          {index === 2 && key("⌫", erase, "is-wide")}
        </div>
      ))}
      <div className="studio-keyboard-row">
        {key("@", () => insert("@"), "is-wide")}
        {key(",", () => insert(","))}
        {key("space", () => insert(" "), "is-space")}
        {key(".", () => insert("."))}
        {key(target instanceof HTMLTextAreaElement ? "return" : "done", target instanceof HTMLTextAreaElement ? () => insert("\n") : onDone, "is-wide is-action")}
      </div>
    </div>
  );
}
