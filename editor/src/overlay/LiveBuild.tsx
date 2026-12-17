// Claude, building where it can be seen: while it works, a cursor of its own
// moves to the widget it's about to change, clicks it, and a glow holds on
// it while the change lands; what changed flashes once the page has it. A
// pill says what it's doing in a few words, with Stop, and the conversation
// a click away. People watching want to see the app change, not read a
// transcript: the chat panel steps aside while this runs (App).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SiClaude } from "react-icons/si";
import { boxToChrome, portalRoot, toChrome } from "../host/portal";
import type { ProjectState } from "../host/channel";
import { onClaudeStep, type ClaudeStep } from "./duetClaude";
import { ATTRIBUTE, boxOf, parseMark, type Box, type Mark } from "./marks";
import { pagesSeen, routeParams } from "./pages";

/** How long the cursor takes to get somewhere (CSS uses the same). */
const TRAVEL_MS = 650;

interface Target {
  element: HTMLElement;
  mark: Mark;
}

/** The marked elements on the page for a file, each with its mark. */
function marksOf(documentId: string): Target[] {
  const out: Target[] = [];
  for (const element of document.querySelectorAll<HTMLElement>(`[${ATTRIBUTE}]`)) {
    const mark = parseMark(element.getAttribute(ATTRIBUTE));
    if (mark?.documentId === documentId) out.push({ element, mark });
  }
  return out;
}

/** How far a box is from the middle of the screen: 0 when it's in view. */
function offScreen(box: Box): number {
  const above = -(box.top + box.height);
  const below = box.top - window.innerHeight;
  return Math.max(0, above, below);
}

/**
 * The smallest widget on screen whose source holds [from, to): what a change
 * there changes. A widget drawn more than once (a component in a list): the
 * copy nearest the screen, so the cursor doesn't leave what's in view.
 */
function targetAt(documentId: string, from: number, to: number): Target | undefined {
  const all = marksOf(documentId)
    .map((target) => ({ ...target, box: boxOf(target.element) }))
    .filter((target): target is Target & { box: Box } => Boolean(target.box));
  const holding = all.filter(({ mark }) => mark.from <= from && to <= mark.to);
  const pool = holding.length ? holding : all.filter(({ mark }) => mark.from <= from && from <= mark.to);
  const size = (target: Target) => target.mark.to - target.mark.from;
  const pick = (pool.length ? pool : all).sort((a, b) => size(a) - size(b) || offScreen(a.box) - offScreen(b.box));
  // Nothing holds it (a new block, a lib value): the file's biggest widget, in view if it can be.
  if (pool.length) return pick[0];
  const biggest = pick.filter((target) => size(target) === size(pick[pick.length - 1]));
  return biggest.sort((a, b) => offScreen(a.box) - offScreen(b.box))[0];
}

/** Whether a mark still fits the source (a widget's whole call), or the page is from an older one. */
function fits(source: string | undefined, mark: Mark): boolean {
  const text = source?.slice(mark.from, mark.to) ?? "";
  return /^[A-Z][A-Za-z0-9_.]*\s*\(/.test(text) && text.trimEnd().endsWith(")");
}

/** Where a file's text differs from a new version: [from, to) in the old one and [from, newTo) in the new. */
function changedRange(old: string, next: string): { from: number; to: number; newTo: number } {
  let from = 0;
  while (from < old.length && from < next.length && old[from] === next[from]) from++;
  let end = 0;
  while (end < old.length - from && end < next.length - from && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  return { from, to: old.length - end, newTo: next.length - end };
}

/** Whether a box is well in view: its top (or all of it) clear of the screen's edges and the pill at the bottom. */
function inView(box: Box): boolean {
  const shown = Math.min(box.height, window.innerHeight * 0.5);
  return box.top >= 56 && box.top + shown <= window.innerHeight - 110 && box.left >= 0 && box.left + Math.min(box.width, 40) <= window.innerWidth;
}

/**
 * What to scroll into view for a widget: a mark is often \`display: contents\`
 * (no box of its own, so scrolling to it does nothing), then its first
 * element that has one.
 */
function scrollable(element: HTMLElement): Element {
  if (element.getClientRects().length) return element;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Element).getClientRects().length) return node as Element;
  return element;
}

/** The editor page's scroll around a Devices frame (none when the page is the top window), to put back. */
function outerScroll(): { restore(): void } | undefined {
  try {
    if (window.parent === window) return undefined;
    const parent = window.parent;
    const { scrollX, scrollY } = parent;
    return { restore: () => parent.scrollTo(scrollX, scrollY) };
  } catch {
    return undefined;
  }
}

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** A widget's name, as its source starts: "Column", "DishCard". */
function widgetName(source: string | undefined, mark: Mark): string {
  return /^[A-Z][A-Za-z0-9_.]*/.exec(source?.slice(mark.from, mark.to) ?? "")?.[0] ?? "it";
}

/** A file's name for a caption: "the menu page", "DishCard". */
function fileLabel(project: ProjectState | undefined, path: string): string {
  const file = project?.files.find((candidate) => candidate.path === path);
  if (file?.documentId.startsWith("component:")) return file.documentId.slice("component:".length);
  const page = project?.pages.find((candidate) => candidate.id === file?.documentId);
  if (page) return `the ${page.name} page`;
  return path.split("/").pop() || "the project";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page's address to open it at: its route, or (with $parameters) where it was last seen; undefined if neither. */
function addressOf(page: { id: string; path: string }): string | undefined {
  return pagesSeen()[page.id] ?? (routeParams(page.path).length ? undefined : page.path);
}

/**
 * Where a file is drawn, to watch a change to it: its page's address, or for
 * a component the address of a page that places it (itself, or through a
 * component that does), the page on screen first. Undefined if none can be opened.
 */
function addressFor(project: ProjectState, documentId: string): string | undefined {
  const page = project.pages.find((candidate) => candidate.id === documentId);
  if (page) return addressOf(page);
  if (!documentId.startsWith("component:")) return undefined;
  const name = documentId.slice("component:".length);
  const uses = (source: string, component: string) => new RegExp(`(^|[^A-Za-z0-9_.])${component}\\(`).test(source);
  // The components that place it, then the pages that place one of them (or it).
  const placing = new Set([name]);
  for (const file of project.files)
    if (file.documentId.startsWith("component:") && uses(file.source, name)) placing.add(file.documentId.slice("component:".length));
  const pages = project.pages
    .filter((candidate) => {
      const source = project.files.find((file) => file.documentId === candidate.id)?.source ?? "";
      return [...placing].some((component) => uses(source, component));
    })
    .sort((a, b) => Number(b.path === location.pathname) - Number(a.path === location.pathname));
  for (const candidate of pages) {
    const address = addressOf(candidate);
    if (address) return address;
  }
  return undefined;
}

/** Another page of the site, opened as its own links do: in place (the router follows history), so the session watching Claude carries on. */
function openInPlace(address: string) {
  const state = (history.state ?? {}) as Record<string, unknown>;
  const index = typeof state.__TSR_index === "number" ? state.__TSR_index + 1 : 0;
  history.pushState({ ...state, key: Math.random().toString(36).slice(2), __TSR_key: undefined, __TSR_index: index }, "", address);
  window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
}

export function LiveBuild({
  project,
  sources,
  watching,
  onShowConversation,
  onStop,
}: {
  project: ProjectState | undefined;
  /** Each source as it is now, by document: where an edit's text is found. */
  sources: Record<string, string | undefined>;
  /** Whether to show the work (else Claude works in its panel, as a chat). */
  watching: boolean;
  onShowConversation(): void;
  onStop(): void;
}) {
  const [running, setRunning] = useState(false);
  const [caption, setCaption] = useState("");
  // Thinking: running, and nothing to show for it yet (or not for a while).
  const [thinking, setThinking] = useState(false);
  const lastStep = useRef(0);
  useEffect(() => {
    if (!running) {
      setThinking(false);
      return;
    }
    const timer = setInterval(() => setThinking(Date.now() - lastStep.current > 3500), 500);
    return () => clearInterval(timer);
  }, [running]);
  const [changes, setChanges] = useState(0);
  const [cursor, setCursor] = useState<{ x: number; y: number; shown: boolean }>({ x: 0, y: 0, shown: false });
  // What the cursor points at: it follows the element (a scroll, a reflow), a little in from its top left.
  const [aim, setAim] = useState<{ element: HTMLElement; dx: number; dy: number }>();
  const [clicks, setClicks] = useState(0);
  // The widget being changed (glowing), and the one just changed (flashing): elements, so their boxes follow a scroll.
  const [glowing, setGlowing] = useState<HTMLElement>();
  const [flashing, setFlashing] = useState<{ element: HTMLElement; nonce: number }>();
  const [boxes, setBoxes] = useState<{ glow?: Box; flash?: Box }>({});
  const [done, setDone] = useState<string>();

  const latest = useRef({ project, sources });
  latest.current = { project, sources };
  // Steps come faster than they can be shown: one at a time, in order.
  const queue = useRef<Promise<void>>(Promise.resolve());
  // Which request this is: what one finishing does after a pause isn't done to the next.
  const run = useRef(0);
  const enqueue = (work: () => Promise<void>) => {
    queue.current = queue.current.then(work).catch(() => {});
  };

  // To a widget: scrolled into view first if it isn't (and only then), the
  // scroll let settle, then the cursor goes to it and stays on it.
  const moveTo = async (element: HTMLElement) => {
    let box = boxOf(element);
    if (!box) return;
    if (!inView(box)) {
      const tall = box.height > window.innerHeight * 0.5;
      // In a Devices frame, scrolling into view scrolls the editor's page around it too: put back after.
      const outer = outerScroll();
      scrollable(element).scrollIntoView({ block: tall ? "start" : "center", inline: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
      // Settled: the same place for a few frames running (at most 1.5 s).
      let still = 0;
      for (let waited = 0; still < 4 && waited < 1500; waited += 16) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const now = boxOf(element);
        still = now && box && Math.abs(now.top - box.top) < 0.5 && Math.abs(now.left - box.left) < 0.5 ? still + 1 : 0;
        box = now ?? box;
      }
      outer?.restore();
    }
    // A point inside it, near its top left: where a person would click.
    setAim({ element, dx: Math.min(box.width / 2, 28), dy: Math.min(box.height / 2, 18) });
    await sleep(TRAVEL_MS);
  };

  // A change lands: once its file has the new text and the page has been
  // drawn from it, the widget there flashes. Asked again until it has (8 s).
  // Where: \`ready\` says whether a source has the change, and where it is in it.
  const flashWhenBuilt = async (documentId: string, ready: (source: string) => { from: number; to: number } | undefined) => {
    for (let tries = 0; tries < 40; tries++) {
      await sleep(200);
      const source = latest.current.sources[documentId];
      const range = source === undefined ? undefined : ready(source);
      if (!range) continue;
      const target = targetAt(documentId, range.from, range.to);
      // Not until the page is drawn from that source.
      if (!target || !fits(source, target.mark)) continue;
      setGlowing(undefined);
      setFlashing({ element: target.element, nonce: Date.now() });
      return;
    }
    setGlowing(undefined);
  };

  useEffect(
    () =>
      onClaudeStep((step: ClaudeStep) => {
        if (step.kind === "start") {
          run.current++;
          setRunning(true);
          setThinking(true);
          // Thinking until its first step.
          lastStep.current = 0;
          setDone(undefined);
          setChanges(0);
          setCaption("Getting started…");
          // In from the bottom, where the request was typed.
          setAim(undefined);
          setCursor({ ...toChrome(window.innerWidth / 2, window.innerHeight - 60), shown: true });
          return;
        }
        lastStep.current = Date.now();
        setThinking(false);
        if (step.kind === "end") {
          const ended = run.current;
          enqueue(async () => {
            setRunning(false);
            setGlowing(undefined);
            setDone(step.failed ? "Stopped before it finished" : "Done");
            await sleep(2600);
            if (run.current !== ended) return;
            setAim(undefined);
            setCursor((at) => ({ ...at, shown: false }));
            setDone(undefined);
          });
          return;
        }
        enqueue(async () => {
          const { project: current, sources: now } = latest.current;
          if (step.kind === "say") {
            setCaption(step.text);
            await sleep(400);
          } else if (step.kind === "look") {
            setCaption("Looking through the project");
          } else if (step.kind === "read") {
            // Only the caption: reading changes nothing, so the cursor stays where the last change was.
            setCaption(`Reading ${fileLabel(current, step.path)}`);
          } else if (step.kind === "edit") {
            setChanges((count) => count + 1);
            const file = current?.files.find((candidate) => candidate.path === step.path);
            if (!file) {
              setCaption(`Changing ${fileLabel(current, step.path)}`);
              return;
            }
            // Where in the file: an Edit's old text (waited for a moment if an
            // earlier change hasn't reached the page yet), a Write's changed lines.
            let source = now[file.documentId] ?? file.source;
            let range: { from: number; to: number } | undefined;
            let flashAt: (next: string) => { from: number; to: number } | undefined;
            if (step.before) {
              for (let tries = 0; tries < 12 && !source.includes(step.before); tries++) {
                await sleep(150);
                source = latest.current.sources[file.documentId] ?? source;
              }
              const at = source.indexOf(step.before);
              if (at >= 0) range = { from: at, to: at + step.before.length };
              const after = step.after;
              flashAt = (next) => {
                if (at >= 0 && next.slice(at, at + after.length) === after && next !== source) return { from: at, to: at + after.length };
                const found = after ? next.indexOf(after) : -1;
                return found >= 0 && next !== source ? { from: found, to: found + after.length } : undefined;
              };
            } else {
              const change = changedRange(source, step.after);
              range = { from: change.from, to: change.to };
              flashAt = (next) => (next === step.after ? { from: change.from, to: Math.max(change.from, change.newTo) } : undefined);
            }
            const find = () => {
              if (!range) return undefined;
              const found = targetAt(file.documentId, range.from, range.to);
              return found && fits(latest.current.sources[file.documentId] ?? source, found.mark) ? found : undefined;
            };
            let target = find();
            // The page a moment behind the file (a rebuild under way): asked again.
            for (let tries = 0; tries < 8 && !target && range && marksOf(file.documentId).length; tries++) {
              await sleep(150);
              target = find();
            }
            // Not on this page: to the page it's on (a component's: one that places it), to watch it there.
            const address = !target && current ? addressFor(current, file.documentId) : undefined;
            if (address && address !== location.pathname + location.search) {
              setCaption(file.documentId.startsWith("component:") ? `Going to a page with ${fileLabel(current, step.path)}` : `Going to ${fileLabel(current, step.path)}`);
              setGlowing(undefined);
              openInPlace(address);
              for (let tries = 0; tries < 60 && !target; tries++) {
                await sleep(150);
                target = find();
              }
            }
            if (!target) {
              setCaption(`Changing ${fileLabel(current, step.path)} (not on this page)`);
              return;
            }
            setCaption(`Changing ${widgetName(source, target.mark)}${file.documentId.startsWith("component:") ? "" : ` on ${fileLabel(current, step.path)}`}`);
            await moveTo(target.element);
            setClicks((n) => n + 1);
            setGlowing(target.element);
            await sleep(300);
            void flashWhenBuilt(file.documentId, flashAt);
          }
        });
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // The glow and the flash follow their widgets (a scroll, a rebuild's reflow).
  // So does the cursor, on what it's aimed at.
  useEffect(() => {
    if (!glowing && !flashing && !aim) {
      setBoxes({});
      return;
    }
    let frame = 0;
    const track = () => {
      const inChrome = (box: Box | undefined) => box && boxToChrome(box);
      const glow = glowing?.isConnected ? inChrome(boxOf(glowing)) : undefined;
      const flash = flashing?.element.isConnected ? inChrome(boxOf(flashing.element)) : undefined;
      setBoxes((was) => (same(was.glow, glow) && same(was.flash, flash) ? was : { glow, flash }));
      const at = aim?.element.isConnected ? boxOf(aim.element) : undefined;
      if (aim && at) {
        // Where that is in the chrome's window (a Devices frame draws the chrome outside it).
        const point = toChrome(at.left + aim.dx, at.top + aim.dy);
        setCursor((was) => (was.shown && Math.abs(was.x - point.x) < 0.5 && Math.abs(was.y - point.y) < 0.5 ? was : { ...point, shown: true }));
      }
      frame = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(frame);
  }, [glowing, flashing, aim]);
  // A flash is over in a moment.
  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(undefined), 1400);
    return () => clearTimeout(timer);
  }, [flashing]);

  if (!watching) return null;
  return (
    <>
      {boxes.glow && <div className="duet-live-glow" style={around(boxes.glow, 4)} />}
      {boxes.flash && <div key={flashing?.nonce} className="duet-live-flash" style={around(boxes.flash, 4)} />}
      <div
        className={"duet-live-cursor" + (cursor.shown ? " is-shown" : "")}
        style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 20 22" width="20" height="22">
          <path d="M2 1.5 L17 11.5 L10.2 12.6 L13.6 20 L10.8 21.2 L7.4 13.8 L2.2 18.4 Z" />
        </svg>
        {clicks > 0 && <span key={clicks} className="duet-live-click" />}
        <span className="duet-live-tag">Claude</span>
      </div>
      {(running || done) &&
        createPortal(
          <div className={"duet-live-pill" + (done ? " is-done" : "") + (thinking && running ? " is-thinking" : "")} role="status" aria-live="polite">
            <SiClaude className="duet-live-mark" aria-hidden="true" />
            <span className="duet-live-caption">{done ? `${done}${changes ? ` · ${changes} ${changes === 1 ? "change" : "changes"}` : ""}` : caption}</span>
            {running && changes > 0 && <small>{changes}</small>}
            <button type="button" onClick={onShowConversation}>
              {done ? "See what it said" : "Show conversation"}
            </button>
            {running && (
              <button type="button" className="is-stop" onClick={onStop}>
                Stop
              </button>
            )}
          </div>,
          portalRoot(),
        )}
    </>
  );
}

function around(box: Box, by: number) {
  return { top: box.top - by, left: box.left - by, width: box.width + by * 2, height: box.height + by * 2 };
}

function same(a: Box | undefined, b: Box | undefined) {
  return a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);
}
