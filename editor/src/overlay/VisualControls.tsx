// Visual controls on a property's card, in place of Studio's plain field for it:
// what the property does, drawn, to click or drag instead of picking a
// name from a list.
//
//   alignment of a Column, Row or Flex   a 3 × 3 grid: a cell sets where its
//                                        children go on both axes at once
//                                        (mainAxisAlignment along its
//                                        direction, crossAxisAlignment
//                                        across it), with stretch and the
//                                        three ways of spacing them out
//   alignment of a Stack or Box          the same grid: its Anchor
//   a Text's align                       left, centre, right, justified
//   padding, margin                      the box with a side on each edge
//   gap, spacing                         the Space steps, drawn to scale
//   a number (width, height, opacity…)   dragged left and right, or a slider
//                                        where it has a range
//   an Icon's name, web or mobile        the icon on each platform: one for
//                                        both, or the website's and the
//                                        app's own, each picked from every
//                                        icon of its library
//
// Each writes Duet through onSet (one property) or onSetMany (several, as
// one change), into the card's draft: Done saves it, Cancel drops it.
import { bothWindows } from "../host/portal";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CallExpr, Expr } from "../studio/lib/studio/parser";
import type { FieldContext } from "../studio/components/studio/VisualFields";
import { tokenSize } from "../studio/components/studio/VisualFields";
import { tokenChoices, type PropertyRow } from "../studio/lib/studio/visualModel";
import { IconPickerCard } from "../studio/console/components/studio/value-cards/ValueCards";
import { StudioIcon } from "../studio/console/components/studio/studio-icon/StudioIcon";

type Entries = [string, string | null][];

interface Props {
  node: CallExpr;
  row: PropertyRow;
  context: FieldContext;
  onSet: (text: string) => void;
  onSetMany: (entries: Entries) => void;
}

/** The token a value names in a family: Space.md → "md". */
function tokenOf(expr: Expr | undefined, family: string): string | undefined {
  return expr?.type === "ref" && expr.name.startsWith(family + ".") ? expr.name.slice(family.length + 1) : undefined;
}

/** A number as written: 12, or -12. */
function numberOf(expr: Expr | undefined): number | undefined {
  if (expr?.type === "literal" && typeof expr.value === "number") return expr.value;
  if (expr?.type === "unary" && expr.op === "-" && expr.child.type === "literal" && typeof expr.child.value === "number") return -expr.child.value;
  return undefined;
}

const FLEX_PROPS = ["mainAxisAlignment", "crossAxisAlignment", "align", "justify"];

/** The visual control for a widget's property, or null when it has none. */
export function VisualControl(props: Props) {
  const { node, row } = props;
  // A value worked out by an expression is the field's to edit.
  if (row.value.mode === "expression") return null;
  let control: ReactNode = null;
  if (node.name === "Icon" && PLATFORM_ICONS.some(([key]) => key === row.name)) control = <PlatformIcons {...props} />;
  else if (flexAxis(node) && FLEX_PROPS.includes(row.name)) control = <FlexGrid {...props} />;
  else if ((node.name === "Stack" || node.name === "Box") && row.name === "alignment") control = <AnchorGrid {...props} />;
  else if (node.name === "Text" && row.name === "align") control = <TextAlignBar {...props} />;
  else if (row.type === "Space or Insets") control = <InsetsBox {...props} />;
  else if (row.spec.kind === "token" && row.spec.family === "Space") control = <SpaceSteps {...props} />;
  else if (row.spec.kind === "number") control = <NumberScrub {...props} />;
  return control && <div className="duet-visual">{control}</div>;
}

// --- Per platform ----------------------------------------------------------------

/**
 * An Icon on each platform: name on every one, web on the website (and the
 * preview), mobile in the Flutter app. A platform without its own shows
 * name's.
 */
const PLATFORM_ICONS = [
  ["name", "Both", "Every platform: the website and the app, unless one has its own"],
  ["web", "Web", "The website's own (and the preview's): its name on the website"],
  ["mobile", "Mobile", "The app's own: its name in the Flutter app"],
] as const;

function PlatformIcons({ node, context, onSetMany }: Props) {
  const [picking, setPicking] = useState<{ key: string; label: string; x: number; y: number }>();
  const written = (key: string) => {
    const value = node.args[key];
    return value?.type === "ref" ? value.name : undefined;
  };
  const shared = written("name");
  const library = context.config?.iconLibrary;
  return (
    <>
      <div className="duet-platforms" role="group" aria-label="The icon on each platform">
        {PLATFORM_ICONS.map(([key, label, title]) => {
          const own = written(key);
          const shown = own ?? (key === "name" ? undefined : shared);
          // name can go only when both platforms have their own.
          const removable = !!own && (key !== "name" || (!!written("web") && !!written("mobile")));
          return (
            <div key={key} className={"duet-platform" + (own ? " is-own" : "")}>
              <button
                type="button"
                className="duet-platform-pick"
                title={title + (own ? `: ${own}` : key === "name" ? "" : `. Now the same as name${shared ? ` (${shared})` : ""}: pick one of its own`)}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  setPicking({ key, label, x: box.left, y: box.bottom + 6 });
                }}
              >
                <span className="duet-platform-label">{label}</span>
                <span className="duet-platform-icon">
                  {shown ? <StudioIcon token={shown} library={library} aria-hidden="true" /> : <span className="duet-platform-none">none</span>}
                </span>
                <small>{own ? own.replace(/^Icons\./, "") : key === "name" ? "pick one" : "same as Both"}</small>
              </button>
              {removable && (
                <button
                  type="button"
                  className="duet-platform-clear"
                  aria-label={key === "name" ? "No icon for every platform" : `${label}: the same as Both`}
                  title={key === "name" ? "No icon for every platform: each has its own" : "The same as Both again"}
                  onClick={() => onSetMany([[key, null]])}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
      <span className="duet-visual-caption">
        Both is drawn on every platform; Web and Mobile, when they have their own, draw that one instead on the website or in the app.
      </span>
      {picking && (
        <IconPickerCard
          x={picking.x}
          y={picking.y}
          title={picking.key === "name" ? "The icon on every platform" : `The ${picking.label === "Web" ? "website's" : "app's"} own icon`}
          config={context.config}
          onPick={(token) => {
            onSetMany([[picking.key, token]]);
            setPicking(undefined);
          }}
          onClose={() => setPicking(undefined)}
        />
      )}
    </>
  );
}

// --- Alignment -------------------------------------------------------------------

type Place = "start" | "center" | "end";
const PLACES: Place[] = ["start", "center", "end"];

function flexAxis(node: CallExpr): "vertical" | "horizontal" | undefined {
  if (node.name === "Column") return "vertical";
  if (node.name === "Row") return "horizontal";
  if (node.name === "Flex") return tokenOf(node.args.direction, "Axis") === "vertical" ? "vertical" : "horizontal";
  return undefined;
}

const JUSTIFY: Record<string, string> = { between: "spaceBetween", around: "spaceAround", evenly: "spaceEvenly" };

/** Where a Column, Row or Flex puts its children now: along it (main) and across it (cross). */
function flexPlacement(node: CallExpr) {
  const justify = tokenOf(node.args.justify, "Justify");
  const main = tokenOf(node.args.mainAxisAlignment, "MainAxisAlignment") ?? (justify && (JUSTIFY[justify] ?? justify)) ?? "start";
  const cross =
    tokenOf(node.args.crossAxisAlignment, "CrossAxisAlignment") ?? tokenOf(node.args.align, "Align") ?? (node.name === "Flex" ? "center" : "stretch");
  return { main, cross };
}

/**
 * The 3 × 3 grid for a Column, Row or Flex. Its rows are top to bottom and
 * its columns left to right whichever way it runs: in a Column a cell's row
 * is along it (main) and its column across (cross); in a Row the other way
 * round. Centre centres both; centre left, in a Row, is main start and cross
 * centre; in a Column, main centre and cross start.
 */
function FlexGrid({ node, onSetMany }: Props) {
  const axis = flexAxis(node)!;
  const vertical = axis === "vertical";
  const { main, cross } = flexPlacement(node);
  const spread = !PLACES.includes(main as Place);
  const stretch = cross === "stretch";
  const at = (r: number, c: number) => ({ main: PLACES[vertical ? r : c], cross: PLACES[vertical ? c : r] });
  const write = (nextMain: string, nextCross: string): void =>
    onSetMany([
      ["mainAxisAlignment", `MainAxisAlignment.${nextMain}`],
      ["crossAxisAlignment", `CrossAxisAlignment.${nextCross}`],
      // The short names say the same thing: one way of writing it.
      ["justify", null],
      ["align", null],
    ]);
  const state = (r: number, c: number) => {
    const cell = at(r, c);
    const mainOn = spread || cell.main === main;
    const crossOn = stretch || cell.cross === cross;
    if (mainOn && crossOn) return spread || stretch ? "band" : "on";
    return "";
  };
  const words = (place: string, along: boolean) =>
    along ? (vertical ? { start: "top", center: "middle", end: "bottom" } : { start: "left", center: "centre", end: "right" })[place as Place]
      : (vertical ? { start: "left", center: "centre", end: "right" } : { start: "top", center: "middle", end: "bottom" })[place as Place];
  const crossFixed = stretch ? "center" : cross;
  const mainFixed = spread ? "center" : main;
  return (
    <>
      <div className="duet-visual-row">
        <Grid
          kind={vertical ? "column" : "row"}
          state={state}
          title={(r, c) => {
            const cell = at(r, c);
            return `Children at the ${words(cell.main, true)} ${vertical ? "of" : "along"} the ${node.name}, ${words(cell.cross, false)} across it`;
          }}
          onPick={(r, c) => {
            const cell = at(r, c);
            write(cell.main, cell.cross);
          }}
        />
        <div className="duet-visual-side">
          <span className="duet-visual-caption">{vertical ? "Runs top to bottom" : "Runs left to right"}</span>
          <ToggleButton
            on={stretch}
            title={`Children as ${vertical ? "wide" : "tall"} as the ${node.name}`}
            onClick={() => write(mainFixed, stretch ? "center" : "stretch")}
          >
            <Glyph kind={vertical ? "stretch-x" : "stretch-y"} /> Stretch
          </ToggleButton>
        </div>
      </div>
      <div className="duet-visual-caption">Space them out {vertical ? "down it" : "along it"}</div>
      <div className="duet-visual-segment">
        {(["spaceBetween", "spaceAround", "spaceEvenly"] as const).map((way) => (
          <ToggleButton
            key={way}
            on={main === way}
            title={
              way === "spaceBetween"
                ? "The first and last at its ends, the space shared between them"
                : way === "spaceAround"
                  ? "Each with as much space on either side (half at the ends)"
                  : "Equal space between them and at the ends"
            }
            onClick={() => write(main === way ? "start" : way, crossFixed)}
          >
            <Glyph kind={way} vertical={vertical} /> {way.slice(5)}
          </ToggleButton>
        ))}
      </div>
    </>
  );
}

const ANCHORS = [
  ["topLeft", "top", "topRight"],
  ["left", "center", "right"],
  ["bottomLeft", "bottom", "bottomRight"],
];

/** A Stack's or Box's Anchor: where it puts what's in it. */
function AnchorGrid({ node, onSet }: Props) {
  const current = tokenOf(node.args.alignment, "Anchor") ?? (node.name === "Stack" ? "topLeft" : undefined);
  const words = (name: string) => name.replace(/([A-Z])/g, " $1").toLowerCase();
  return (
    <div className="duet-visual-row">
      <Grid
        kind="anchor"
        state={(r, c) => (ANCHORS[r][c] === current ? "on" : "")}
        title={(r, c) => (ANCHORS[r][c] === "center" ? "In the middle" : `At the ${words(ANCHORS[r][c])}`)}
        onPick={(r, c) => onSet(`Anchor.${ANCHORS[r][c]}`)}
      />
      <div className="duet-visual-side">
        <span className="duet-visual-caption">
          {node.name === "Stack" ? "Where its children go (a Positioned goes where it's put)" : "Where its child goes in it"}
        </span>
      </div>
    </div>
  );
}

/** Nine cells, each a button; what's on (or in a band, stretched or spaced out) drawn in it. */
function Grid({
  kind,
  state,
  title,
  onPick,
}: {
  kind: "column" | "row" | "anchor";
  state: (r: number, c: number) => string;
  title: (r: number, c: number) => string;
  onPick: (r: number, c: number) => void;
}) {
  return (
    <div className={"duet-grid is-" + kind} role="group" aria-label="Alignment">
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => {
          const on = state(r, c);
          return (
            <button
              key={r * 3 + c}
              type="button"
              className={"duet-grid-cell" + (on ? " is-" + on : "")}
              aria-pressed={on === "on"}
              title={title(r, c)}
              onClick={() => onPick(r, c)}
            >
              {on ? (
                <span className="duet-grid-glyph" aria-hidden="true">
                  <i />
                  {kind !== "anchor" && <i />}
                  {kind !== "anchor" && <i />}
                </span>
              ) : (
                <span className="duet-grid-dot" aria-hidden="true" />
              )}
            </button>
          );
        }),
      )}
    </div>
  );
}

const TEXT_ALIGNS = [
  ["start", "Left"],
  ["center", "Centre"],
  ["end", "Right"],
  ["justify", "Justified"],
] as const;

function TextAlignBar({ node, onSet }: Props) {
  const written = tokenOf(node.args.align, "TextAlign") ?? tokenOf(node.args.align, "Align");
  const current = written === "left" ? "start" : written === "right" ? "end" : written;
  return (
    <div className="duet-visual-segment" role="group" aria-label="Text alignment">
      {TEXT_ALIGNS.map(([value, label]) => (
        <ToggleButton key={value} on={current === value} title={label} onClick={() => onSet(`TextAlign.${value}`)}>
          <Glyph kind={"text-" + value} /> {label}
        </ToggleButton>
      ))}
    </div>
  );
}

// --- Space -----------------------------------------------------------------------

/** gap, spacing: the Space steps, each drawn as wide as it is, and a number dragged. */
function SpaceSteps(props: Props) {
  const { node, row, context, onSet } = props;
  const current = tokenOf(node.args[row.name], "Space");
  const steps = tokenChoices("Space", context.config);
  return (
    <>
      <div className="duet-space-steps" role="group" aria-label={row.name}>
        {steps.map((step) => {
          const size = tokenSize("Space", step, context) ?? 0;
          return (
            <button
              key={step}
              type="button"
              className={"duet-space-step" + (current === step ? " is-on" : "")}
              aria-pressed={current === step}
              title={`Space.${step}: ${size}px`}
              onClick={() => onSet(`Space.${step}`)}
            >
              <span className="duet-space-bar" style={{ width: Math.min(40, Math.max(2, size)) }} aria-hidden="true" />
              <span>{step}</span>
            </button>
          );
        })}
      </div>
      {row.spec.allowsNumber && <NumberScrub {...props} />}
    </>
  );
}

type Side = "top" | "right" | "bottom" | "left";
const SIDES: Side[] = ["top", "right", "bottom", "left"];

/** Each side of an Insets (or one Space, or one number, for all four) as text: "16", "md". */
function insetsOf(expr: Expr | undefined): Record<Side, string> {
  const one = (value: Expr | undefined): string | undefined => {
    const token = tokenOf(value, "Space");
    if (token) return token;
    const number = numberOf(value);
    return number === undefined ? undefined : String(number);
  };
  const all = one(expr);
  if (all !== undefined) return { top: all, right: all, bottom: all, left: all };
  if (expr?.type === "call" && expr.name === "Insets") {
    const a = expr.args;
    return {
      top: one(a.top) ?? one(a.y) ?? "0",
      bottom: one(a.bottom) ?? one(a.y) ?? "0",
      left: one(a.left) ?? one(a.x) ?? "0",
      right: one(a.right) ?? one(a.x) ?? "0",
    };
  }
  return { top: "0", right: "0", bottom: "0", left: "0" };
}

/**
 * padding and margin: the box, a field on each side and one in the middle
 * for all four. It's written as short as it reads: one value, Insets(x, y),
 * or each side.
 */
function InsetsBox({ node, row, context, onSet }: Props) {
  const sides = insetsOf(node.args[row.name]);
  const steps = tokenChoices("Space", context.config);
  const valid = (text: string) => /^-?\d+(\.\d+)?$/.test(text) || steps.includes(text);
  const duet = (text: string) => (/^-?\d+(\.\d+)?$/.test(text) ? String(Number(text)) : `Space.${text}`);
  const write = (next: Record<Side, string>) => {
    const { top, right, bottom, left } = next;
    if (top === right && right === bottom && bottom === left) return onSet(duet(top));
    if (top === bottom && left === right) return onSet(`Insets(x: ${duet(left)}, y: ${duet(top)})`);
    onSet(`Insets(top: ${duet(top)}, right: ${duet(right)}, bottom: ${duet(bottom)}, left: ${duet(left)})`);
  };
  const same = SIDES.every((side) => sides[side] === sides.top);
  const field = (side: Side | "all") => (
    <SideField
      key={side}
      className={"duet-insets-" + side}
      label={side === "all" ? `All four sides of the ${row.name}` : `The ${row.name} at the ${side}`}
      value={side === "all" ? (same ? sides.top : "") : sides[side]}
      placeholder={side === "all" ? "all" : "0"}
      valid={valid}
      size={(text) => (/^-?\d/.test(text) ? Number(text) : (tokenSize("Space", text, context) ?? 0))}
      onCommit={(text) => write(side === "all" ? { top: text, right: text, bottom: text, left: text } : { ...sides, [side]: text })}
    />
  );
  return (
    <>
      <div className={"duet-insets is-" + row.name}>
        <span className="duet-insets-name">{row.name}</span>
        {SIDES.map(field)}
        <div className="duet-insets-inner">{field("all")}</div>
      </div>
      <div className="duet-space-steps is-compact" role="group" aria-label={`All four sides of the ${row.name}`}>
        {steps.map((step) => (
          <button
            key={step}
            type="button"
            className={"duet-space-step" + (same && sides.top === step ? " is-on" : "")}
            title={`Space.${step} on every side: ${tokenSize("Space", step, context) ?? 0}px`}
            onClick={() => onSet(`Space.${step}`)}
          >
            {step}
          </button>
        ))}
      </div>
    </>
  );
}

/** One side's value: typed (a number or a Space step), arrows to step it, or dragged up and down. */
function SideField({
  className,
  label,
  value,
  placeholder,
  valid,
  size,
  onCommit,
}: {
  className: string;
  label: string;
  value: string;
  placeholder: string;
  valid: (text: string) => boolean;
  size: (text: string) => number;
  onCommit: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (next = text) => {
    const trimmed = next.trim();
    if (trimmed === value || trimmed === "") return setText(value);
    if (valid(trimmed)) onCommit(trimmed);
    else setText(value);
  };
  const scrub = useScrub((delta) => String(Math.max(0, Math.round(size(value) + delta))), (next) => setText(next), (next) => commit(next));
  return (
    <input
      className={"duet-insets-field " + className + (valid(text) || text === "" ? "" : " is-invalid")}
      aria-label={label}
      title={label + ": type a number or a Space step (md), drag up or down, or use the arrows"}
      value={text}
      placeholder={placeholder}
      onPointerDown={(event) => {
        // Being typed in, a drag selects its text.
        const root = event.currentTarget.getRootNode() as Document | ShadowRoot;
        if (root.activeElement !== event.currentTarget) scrub(event);
      }}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => commit()}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
        else if (event.key === "Escape") setText(value);
        else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const by = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
          commit(String(Math.max(0, Math.round(size(text) + by))));
        }
      }}
    />
  );
}

/**
 * Dragging a field to change its number: a press that moves more than a
 * few pixels scrubs (up or right adds, Shift ten times as fast) and
 * commits on release; one that doesn't is a click into the field.
 */
function useScrub(valueAt: (delta: number) => string, onMove: (text: string) => void, onEnd: (text: string) => void) {
  return (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY };
    const target = event.currentTarget;
    let moved = false;
    let last = "";
    const move = (next: PointerEvent) => {
      const dx = next.clientX - start.x;
      const dy = start.y - next.clientY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) {
        moved = true;
        target.setPointerCapture?.(event.pointerId);
        (target as HTMLInputElement).blur?.();
      }
      next.preventDefault();
      last = valueAt((Math.abs(dx) > Math.abs(dy) ? dx : dy) * (next.shiftKey ? 10 : 1) / 2);
      onMove(last);
    };
    const up = () => {
      bothWindows.removeEventListener("pointermove", move, true);
      bothWindows.removeEventListener("pointerup", up, true);
      if (moved && last) onEnd(last);
    };
    bothWindows.addEventListener("pointermove", move, true);
    bothWindows.addEventListener("pointerup", up, true);
  };
}

// --- Numbers ---------------------------------------------------------------------

interface Range {
  min?: number;
  max?: number;
  step: number;
  unit?: string;
  presets?: number[];
  /** A slider between min and max, rather than a number dragged without end. */
  slider?: boolean;
}

const SIZES = [16, 24, 32, 48, 64, 96, 128, 200, 320];

function rangeFor(name: string): Range {
  if (name === "opacity") return { min: 0, max: 1, step: 0.05, slider: true, presets: [0, 0.25, 0.5, 0.75, 1] };
  if (name === "rotate") return { min: -180, max: 180, step: 1, unit: "°", slider: true, presets: [-90, -45, 0, 45, 90, 180] };
  if (name === "scale") return { min: 0, max: 3, step: 0.05, unit: "×", slider: true, presets: [0.5, 0.9, 1, 1.1, 1.5, 2] };
  if (name === "aspectRatio") return { min: 0.25, max: 4, step: 0.05, slider: true, presets: [1, 4 / 3, 3 / 2, 16 / 9, 3 / 4] };
  if (name === "lineHeight") return { min: 0.8, max: 3, step: 0.05, slider: true, presets: [1, 1.2, 1.5, 1.8, 2] };
  if (name === "transition") return { min: 0, max: 1000, step: 10, unit: "ms", slider: true, presets: [0, 150, 250, 400, 600] };
  if (name === "maxLines" || name === "level") return { min: 1, max: name === "level" ? 6 : 10, step: 1, slider: true };
  if (/^(width|height|minWidth|minHeight|maxWidth|maxHeight)$/.test(name)) return { min: 0, step: 1, unit: "px", presets: SIZES };
  if (/^(top|right|bottom|left)$/.test(name)) return { step: 1, unit: "px", presets: [0, 8, 16, 24, 48] };
  if (/Spacing|Thickness|size$/i.test(name)) return { min: 0, step: 0.5, unit: "px" };
  return { step: 1 };
}

const round = (value: number, step: number) => {
  const places = Math.max(0, -Math.floor(Math.log10(step)));
  return Number((Math.round(value / step) * step).toFixed(places));
};

/** A number dragged left and right (or a slider where it has a range), with steps to click. */
function NumberScrub({ node, row, onSet }: Props) {
  const range = rangeFor(row.name);
  const written = numberOf(node.args[row.name]);
  const [value, setValue] = useState(written);
  useEffect(() => setValue(written), [written]);
  const clamp = (next: number) => Math.min(range.max ?? Infinity, Math.max(range.min ?? -Infinity, round(next, range.step)));
  const write = (next: number) => onSet(String(clamp(next)));
  const startValue = useRef(0);
  const scrub = useScrub(
    (delta) => String(clamp(startValue.current + delta * range.step)),
    (text) => setValue(Number(text)),
    (text) => write(Number(text)),
  );
  const shown = value === undefined ? "–" : Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "");
  // A value typed into the number, until Enter or leaving it writes it.
  const [typed, setTyped] = useState<string>();
  const commitTyped = () => {
    const text = typed?.trim();
    setTyped(undefined);
    if (!text || text === shown) return;
    const next = Number(text);
    if (Number.isFinite(next)) write(next);
  };
  return (
    <div className="duet-number">
      <div className="duet-number-row">
        <button type="button" className="duet-number-step" title={`Less (Shift: ten steps)`} onClick={(event) => write((value ?? 0) - range.step * (event.shiftKey ? 10 : 1))}>
          −
        </button>
        <span
          className="duet-number-scrub"
          role="slider"
          aria-label={row.name}
          aria-valuenow={value}
          aria-valuemin={range.min}
          aria-valuemax={range.max}
          tabIndex={0}
          title="Drag left or right to change it (Shift: faster)"
          onPointerDown={(event) => {
            // The number itself is typed into, not dragged.
            if ((event.target as Element).closest("input")) return;
            startValue.current = value ?? 0;
            scrub(event);
          }}
          onKeyDown={(event) => {
            if ((event.target as Element).closest("input")) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const by = (event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 1) * range.step * (event.shiftKey ? 10 : 1);
            write((value ?? 0) + by);
          }}
        >
          <span className="duet-number-grip" aria-hidden="true">⟷</span>
          <input
            className="duet-number-type"
            aria-label={row.name + ", typed"}
            inputMode="decimal"
            value={typed ?? (value === undefined ? "" : shown)}
            placeholder="–"
            size={Math.max(2, (typed ?? shown).length)}
            onFocus={(event) => {
              setTyped(value === undefined ? "" : shown);
              event.currentTarget.select();
            }}
            onChange={(event) => setTyped(event.target.value)}
            onBlur={() => commitTyped()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitTyped();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                event.stopPropagation();
                setTyped(undefined);
                event.currentTarget.blur();
              }
            }}
          />
          {range.unit && <small>{range.unit}</small>}
        </span>
        <button type="button" className="duet-number-step" title={`More (Shift: ten steps)`} onClick={(event) => write((value ?? 0) + range.step * (event.shiftKey ? 10 : 1))}>
          +
        </button>
      </div>
      {range.slider && range.min !== undefined && range.max !== undefined && (
        <input
          type="range"
          className="duet-number-slider"
          aria-label={row.name}
          min={range.min}
          max={range.max}
          step={range.step}
          value={value ?? range.min}
          onChange={(event) => setValue(Number(event.target.value))}
          onPointerUp={(event) => write(Number((event.target as HTMLInputElement).value))}
          onKeyUp={(event) => write(Number((event.target as HTMLInputElement).value))}
        />
      )}
      {range.presets && (
        <div className="duet-number-presets">
          {range.presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={"duet-number-preset" + (value !== undefined && Math.abs(value - preset) < 1e-9 ? " is-on" : "")}
              onClick={() => write(preset)}
            >
              {Number.isInteger(preset) ? preset : preset.toFixed(2).replace(/0+$/, "")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// --- Pieces ----------------------------------------------------------------------

function ToggleButton({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={"duet-visual-toggle" + (on ? " is-on" : "")} aria-pressed={on} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

/** Small drawings of what a choice does: bars for children, lines for text. */
function Glyph({ kind, vertical }: { kind: string; vertical?: boolean }) {
  const stroke = { stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, fill: "none" };
  let body: ReactNode = null;
  if (kind.startsWith("text-")) {
    const align = kind.slice(5);
    const lines = [12, 8, 11];
    body = lines.map((width, i) => {
      const w = align === "justify" ? 12 : width;
      const x = align === "center" ? 8 - w / 2 : align === "end" ? 14 - w : 2;
      return <line key={i} x1={x} x2={x + w} y1={4 + i * 4} y2={4 + i * 4} {...stroke} />;
    });
  } else if (kind === "stretch-x" || kind === "stretch-y") {
    body =
      kind === "stretch-x"
        ? [<rect key="a" x={2} y={3} width={12} height={3} rx={1} fill="currentColor" />, <rect key="b" x={2} y={9} width={12} height={3} rx={1} fill="currentColor" />]
        : [<rect key="a" x={3} y={2} width={3} height={12} rx={1} fill="currentColor" />, <rect key="b" x={9} y={2} width={3} height={12} rx={1} fill="currentColor" />];
  } else {
    // Three children spaced out: between (none at the ends), around (half), evenly (all equal).
    const spots = kind === "spaceBetween" ? [1, 7, 13] : kind === "spaceAround" ? [2.5, 7, 11.5] : [3.5, 7, 10.5];
    body = spots.map((at, i) =>
      vertical ? <rect key={i} x={4} y={at} width={8} height={2} rx={1} fill="currentColor" /> : <rect key={i} x={at} y={4} width={2} height={8} rx={1} fill="currentColor" />,
    );
  }
  return (
    <svg className="duet-glyph" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {body}
    </svg>
  );
}
