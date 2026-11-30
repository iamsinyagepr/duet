// duet dev's editor over the running site. Its one control is a round
// button with Upskale's mark (Launcher): editing on or off, the page's tree,
// the theme, and data lists to add.
//
// Editing, hovering a widget outlines it and clicking selects it; Shift +
// click selects several, which can be wrapped together, moved into another
// widget or deleted (MultiBar). Ctrl (Cmd) is for moving, never selecting:
// Ctrl+drag, pressed anywhere, moves the selected widget before, after or
// into another (a Positioned's, into place), and a Ctrl+click selects nothing. A selected widget's handles
// resize it. Alt+click selects the selected widget's parent. Right-clicking opens Studio's context menu: on the
// selected widget or inside it, the selected widget's; on another widget,
// that one's, selected first. Ctrl+right-click, its properties; a property
// opens on its own card (PropertyCard), saved with Done. The tree's rows
// have the same menu, for widgets the pointer can't reach (an empty Box or
// Column). Double-clicking a Text or a label edits its words in place, any
// other widget opens its size to type; while editing, the page's text can't
// be selected.
//
// Every edit rewrites a .duet file through duet dev, which rebuilds, and the
// page updates in place.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { bothWindows, boxToChrome, chromeRoot, inChrome, isElement, portalWindow, toChrome } from "../host/portal";
import { CodeContextMenu } from "../studio/console/components/studio/code-context-menu/CodeContextMenu";
import type { CodeMenuRequest } from "../studio/components/studio/CodeContextMenu";
import StudioContextMenu, { type MenuItem } from "../studio/components/studio/StudioContextMenu";
import { ConfigDialog } from "../studio/console/components/studio/config-dialog/ConfigDialog";
import { componentStarters } from "../studio/lib/studio/componentTemplates";
import { migrateImports } from "../studio/lib/studio/migrateImports";
import { parseSource } from "../studio/lib/studio/parser";
import { componentReferences } from "../studio/lib/studio/projectComponents";
import { setActiveProjectConfig, type StudioConfig } from "../studio/lib/studio/projectConfig";
import { moveSourceBlock, type DropPlacement } from "../studio/lib/studio/sourceMoves";
import {
  addDataImport,
  callLocations,
  cdslString,
  editArguments,
  setArgument,
  setArguments,
  definitionOf,
  deleteNode,
  deleteNodes,
  insertWidget,
  locateCall,
  moveNodesInto,
  widgetSlots,
  wrapNode,
  wrapNodes,
  type MultiWrapper,
  type SourceEdit,
} from "../studio/lib/studio/sourceEdits";
import { nodeLabel, propertyRows } from "../studio/lib/studio/visualModel";
import { Conflict, getProject, openTerminal, saveConfig, saveSource, subscribe, uploadImage, type ProjectState } from "../host/channel";
import { imports, storeFor, type DataList } from "./dataLists";
import { Launcher } from "./Launcher";
import { boxOf, elementFor, elementsFor, markedElementAt, markOf, markValue, parentMarked, parseMark, ATTRIBUTE, type Box, type Mark } from "./marks";
import { MultiBar, type MoveTarget } from "./MultiBar";
import { PropertyCard, type PropertyCardRequest } from "./PropertyCard";
import { Tree, type TreeDocument } from "./Tree";
import { createSaveQueue } from "./saveQueue";
import { Devices, DEVICE_FRAME } from "./Devices";

const COMPONENT_PREFIX = "component:";
/** This editor is in a device of the Devices view (an iframe of the page), not on the page itself. */
const IN_DEVICE = window.name === DEVICE_FRAME;
/**
 * Where a choice is kept for the tab: the editor in a device keeps its own
 * (its selection, its undo history), but edits as the page's does.
 */
const keyFor = (key: string) => (IN_DEVICE && key !== "editing" ? "duet-editor:device:" : "duet-editor:") + key;
const remembered = (key: string) => {
  try {
    return sessionStorage.getItem(keyFor(key));
  } catch {
    return null;
  }
};
const remember = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(keyFor(key));
    else sessionStorage.setItem(keyFor(key), value);
  } catch {
    /* not remembered */
  }
};
const same = (a: Mark, b: Mark) => a.documentId === b.documentId && a.from === b.from && a.to === b.to;

interface Menu {
  mark: Mark;
  request: CodeMenuRequest;
  only?: "add";
}

/** One saved edit, for Undo and Redo: the file as it was, and as the edit left it. */
interface Step {
  documentId: string;
  before: string;
  after: string;
}
const HISTORY_LIMIT = 100;

/** The words a double-click edits in place: a Text's child, or a widget's label. */
type WordsProperty = "child" | "label";

/** A drag under way: the widget, and where it would go. */
interface Drag {
  mark: Mark;
  label: string;
  x: number;
  y: number;
  target?: { mark: Mark; placement: DropPlacement; box: Box; horizontal: boolean };
}

/**
 * A Positioned widget being dragged to a new place: where it was (its box's
 * edges in its Stack, as drawn), where the pointer went down, and how far
 * it has gone since.
 */
interface Nudging {
  mark: Mark;
  element: HTMLElement;
  pointer: { x: number; y: number };
  from: { left: number; top: number; right: number; bottom: number };
  dx: number;
  dy: number;
  /** The sides its place is told from, as written (left and top when neither is). */
  sides: { x: "left" | "right"; y: "top" | "bottom" };
  /** Its preview's name. */
  id: string;
}

/** A side of a Stack a Positioned can be held to. */
type Side = "left" | "right" | "top" | "bottom";

/**
 * The sides a Positioned is held to, as written: one, both (stretched
 * between them) or neither (placed by its Stack's alignment).
 */
interface Anchors {
  x: "left" | "right" | "both" | null;
  y: "top" | "bottom" | "both" | null;
  /** Pinned to the window (fixed: true); "worked out" when an expression says. */
  fixed: boolean | "worked out";
}

const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/**
 * Where a widget's size is written: its own width and height, the SizedBox
 * or Positioned it's the child of, or (wrap) a SizedBox put around it when
 * it's let go. width and height say which it can have.
 */
interface Sizer {
  kind: "self" | "parent" | "wrap";
  mark: Mark;
  width: boolean;
  height: boolean;
}

/** The size box's widget, where it opened, and its width and height as written (blank when they aren't). */
interface SizeBoxState {
  mark: Mark;
  sizer: Sizer;
  x: number;
  y: number;
  width: string;
  height: string;
  drawn: { width: number; height: number };
}

/** A widget being resized by a handle: its size as drawn when it started, and now. */
interface Resizing {
  mark: Mark;
  sizer: Sizer;
  element: HTMLElement;
  edges: { x: boolean; y: boolean };
  pointer: { x: number; y: number };
  from: { width: number; height: number };
  width: number;
  height: number;
  /** Its preview's name. */
  id: string;
}

/** The attribute an element being moved or resized carries, for the editor's preview rule. */
const PREVIEW = "data-duet-preview";

/** A number as written (12, or -12), null when it isn't written, undefined when it's worked out. */
function writtenNumber(arg: { type: string; value?: unknown; op?: string; child?: { type: string; value?: unknown } } | undefined): number | null | undefined {
  if (!arg) return null;
  if (arg.type === "literal" && typeof arg.value === "number") return arg.value;
  if (arg.type === "unary" && arg.op === "-" && arg.child?.type === "literal" && typeof arg.child.value === "number") return -arg.child.value;
  return undefined;
}

export function App({ host }: { host: HTMLElement }) {
  const [project, setProject] = useState<ProjectState>();
  const [editing, setEditing] = useState(() => remembered("editing") === "1");
  const [hover, setHover] = useState<Box>();
  // The widget hovered, for its outline's label.
  const [hoverMark, setHoverMark] = useState<Mark>();
  // What's selected: one widget, or several in one file. The last is the one
  // a card or the menu is about.
  const [selection, setSelection] = useState<Mark[]>(() =>
    (remembered("selection") ?? "").split("|").map(parseMark).filter((mark): mark is Mark => !!mark),
  );
  const [boxes, setBoxes] = useState<(Box | undefined)[]>([]);
  // A list item's other drawn copies, outlined too when it's "All"; and how
  // many copies each selected widget has on screen.
  const [copyBoxes, setCopyBoxes] = useState<Box[]>([]);
  const [copies, setCopies] = useState<number[]>([]);
  const [menu, setMenu] = useState<Menu>();
  // Ctrl+right-click: the widget's properties, at the pointer.
  const [properties, setProperties] = useState<{ mark: Mark; x: number; y: number }>();
  // One property on its card, beside the widget.
  const [card, setCard] = useState<PropertyCardRequest>();
  // Where the card opens: where the menu it came from was opened, else beside its widget.
  const [cardAt, setCardAt] = useState<{ x: number; y: number }>();
  const [treeOpen, setTreeOpen] = useState(() => remembered("tree") === "1");
  const [themeOpen, setThemeOpen] = useState(false);
  // A widget outlined from elsewhere: a row of the tree, a Move to target.
  const [pointed, setPointed] = useState<Mark>();
  const [pointedBox, setPointedBox] = useState<Box>();
  const [drag, setDrag] = useState<Drag>();
  // A Positioned widget being dragged into place: what its label says.
  const [nudge, setNudge] = useState<{ x: number; y: number; text: string; moving?: boolean }>();
  // An image file dragged over the page: the Image it would replace, or why it can't.
  const [fileDrop, setFileDrop] = useState<{ box?: Box; problem?: string }>();
  const [error, setError] = useState("");
  // The Devices view open: the page on a device, with its own editor; this one steps back.
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  // An edit saved, and the page not yet showing it (duet dev rebuilding,
  // Vite reloading): the selection's outline pulses until it does.
  const [pending, setPending] = useState(false);
  // "Updating…" only for an update that's taking a while: most land in a
  // fraction of a second, and a word flashing on each would be noise.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), 250);
    return () => clearTimeout(timer);
  }, [pending]);
  const latest = useRef<ProjectState>();
  latest.current = project;
  // The edits made here, newest last: Undo takes from undo, Redo from redo.
  // Kept for the tab, as the selection is: a rebuild can reload the page.
  const [history, setHistory] = useState<{ undo: Step[]; redo: Step[] }>(() => {
    try {
      const kept = JSON.parse(remembered("history") ?? "null");
      if (kept && Array.isArray(kept.undo) && Array.isArray(kept.redo)) return kept;
    } catch {
      /* none kept */
    }
    return { undo: [], redo: [] };
  });
  const historyRef = useRef(history);
  historyRef.current = history;
  const primary = selection.at(-1);
  const setSelected = (mark: Mark | undefined) => setSelection(mark ? [mark] : []);

  // Each file's saves in order, edits made meanwhile saved together (saveQueue.ts).
  const saves = useRef(createSaveQueue(saveSource)).current;
  const refresh = useCallback(() => {
    getProject()
      .then((next) => {
        // A file with edits still being saved keeps them: what's on disk is older.
        const files = next.files.map((file) => {
          const unsaved = saves.unsaved(file.documentId);
          return unsaved === undefined ? file : { ...file, source: unsaved };
        });
        setProject({ ...next, files });
        setError("");
      })
      .catch((problem) => setError(problem instanceof Error ? problem.message : "duet dev isn't answering."));
  }, []);
  // Told of each rebuild on the one connection to duet dev (a pending edit
  // listens here: a connection of its own could open after the news).
  const rebuiltListeners = useRef(new Set<() => void>());
  useEffect(() => {
    refresh();
    return subscribe(() => {
      refresh();
      rebuiltListeners.current.forEach((listener) => listener());
    });
  }, [refresh]);

  useEffect(() => remember("editing", editing ? "1" : null), [editing]);
  useEffect(() => remember("tree", treeOpen ? "1" : null), [treeOpen]);
  useEffect(() => remember("selection", selection.length ? selection.map(markValue).join("|") : null), [selection]);
  useEffect(() => {
    // The newest steps that fit in about 2 MB (each holds its file twice).
    let kept = history;
    let text = JSON.stringify(kept);
    while (text.length > 2_000_000 && kept.undo.length + kept.redo.length > 0) {
      kept = kept.undo.length ? { ...kept, undo: kept.undo.slice(1) } : { ...kept, redo: kept.redo.slice(1) };
      text = JSON.stringify(kept);
    }
    remember("history", kept.undo.length || kept.redo.length ? text : null);
  }, [history]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const sources = useMemo(() => Object.fromEntries((project?.files ?? []).map((f) => [f.documentId, f.source])), [project]);
  const componentSources = useMemo(
    () =>
      Object.fromEntries(
        (project?.files ?? []).filter((f) => f.documentId.startsWith(COMPONENT_PREFIX)).map((f) => [f.documentId.slice(COMPONENT_PREFIX.length), f.source]),
      ),
    [project],
  );
  const pageSources = useMemo(
    () => Object.fromEntries((project?.pages ?? []).map((p) => [p.id, sources[p.id] ?? ""])),
    [project, sources],
  );
  const components = useMemo(() => {
    // The language service reads the project's own tokens from here.
    setActiveProjectConfig(project?.config);
    return componentReferences(componentSources);
  }, [project?.config, componentSources]);
  const pagePaths = useMemo(() => (project?.pages ?? []).map((p) => p.path).filter((path) => !path.includes("$")), [project]);
  const currentComponent = (documentId: string) =>
    documentId.startsWith(COMPONENT_PREFIX) ? documentId.slice(COMPONENT_PREFIX.length) : undefined;
  const contextFor = (documentId: string) => ({ components, currentComponent: currentComponent(documentId) });
  const fileOf = (documentId: string) => project?.files.find((f) => f.documentId === documentId);
  const isPage = (documentId: string) => !!project?.pages.some((page) => page.id === documentId);
  const labelOf = (documentId: string) =>
    currentComponent(documentId) ?? project?.pages.find((p) => p.id === documentId)?.name ?? (documentId === "shared-shell" ? "Shell" : "Page");
  const fail = (problem: unknown, otherwise: string) => setError(problem instanceof Error ? problem.message : otherwise);

  /**
   * Saves an edit made on documentId's source, then selects what it
   * selected (or `select`). A page's source first gets any import it now
   * needs (migrateImports): a widget reading the cart, a store or a menu
   * brings its data with it. Returns the source saved, or undefined.
   */
  const apply = useCallback(
    (documentId: string, edit: SourceEdit, select?: Mark[]): string | undefined => {
      const state = latest.current;
      const before = state?.files.find((f) => f.documentId === documentId)?.source;
      if (!state || before === undefined) return undefined;
      let source = edit.source;
      if (state.pages.some((page) => page.id === documentId)) {
        try {
          source = migrateImports(source);
        } catch {
          /* left as the edit made it: the checker says what's missing */
        }
      }
      const shifted = source === edit.source ? edit : { source, selection: edit.selection };
      // At once, here; the page follows when duet dev has rebuilt. (latest too,
      // so an edit made before the next render is made on this one.)
      const shown = { ...state, files: state.files.map((f) => (f.documentId === documentId ? { ...f, source } : f)) };
      latest.current = shown;
      setProject(shown);
      // Undoable; a new edit ends what could be redone.
      const step: Step = { documentId, before, after: source };
      setHistory((current) => ({ undo: [...current.undo, step].slice(-HISTORY_LIMIT), redo: [] }));
      setSelection((current) => select ?? (() => {
        const kept = reselect(documentId, shifted, current.at(-1));
        // The same copy of a list's item as before the edit, or all of them.
        const before = current.at(-1);
        return kept ? [{ ...kept, instance: before?.instance, all: before?.all }] : [];
      })());
      setSaving(true);
      setPending(true);
      saves
        .enqueue(documentId, source, before)
        .then(() => setError(""))
        .catch((problem) => {
          setPending(false);
          // Never saved: nothing to undo.
          setHistory((current) => ({ ...current, undo: current.undo.filter((item) => item !== step) }));
          setError(
            problem instanceof Conflict
              ? "That file changed on disk while you were editing it. It's been reloaded: make the change again."
              : problem instanceof Error
                ? problem.message
                : "The change couldn't be saved.",
          );
          refresh();
        })
        .finally(() => setSaving(false));
      return source;
    },
    [refresh],
  );

  /**
   * Undo (or Redo) the last edit: its file back as it was (or as the edit
   * left it), saved like any edit. Only while the file is still what that
   * edit left: changed since (in an editor, say), it's left alone and the
   * step dropped, rather than lose that change.
   */
  function travel(direction: "undo" | "redo") {
    const stack = historyRef.current[direction];
    const step = stack.at(-1);
    const state = latest.current;
    if (!step || !state) return;
    const current = state.files.find((f) => f.documentId === step.documentId)?.source;
    const expected = direction === "undo" ? step.after : step.before;
    const target = direction === "undo" ? step.before : step.after;
    const rest = stack.slice(0, -1);
    if (current !== expected) {
      setHistory((history) => ({ ...history, [direction]: rest }));
      setError(
        `${fileOf(step.documentId)?.path ?? "That file"} has changed since that edit, so it wasn't ${direction === "undo" ? "undone" : "redone"}.`,
      );
      return;
    }
    // Whatever was selected or open may not be in the file any more.
    setCard(undefined);
    setMenu(undefined);
    setProperties(undefined);
    setSelection([]);
    const shown = { ...state, files: state.files.map((f) => (f.documentId === step.documentId ? { ...f, source: target } : f)) };
    latest.current = shown;
    setProject(shown);
    setHistory((history) =>
      direction === "undo" ? { undo: rest, redo: [...history.redo, step] } : { undo: [...history.undo, step], redo: rest },
    );
    setSaving(true);
    setPending(true);
    saves
      .enqueue(step.documentId, target, current)
      .then(() => setError(""))
      .catch((problem) => {
        setPending(false);
        setError(problem instanceof Error ? problem.message : `That couldn't be ${direction === "undo" ? "undone" : "redone"}.`);
        refresh();
      })
      .finally(() => setSaving(false));
  }

  // The selection's outlines follow the page as it reflows and rebuilds;
  // so does a widget outlined from the tree or a Move to list.
  useEffect(() => {
    if (!selection.length && !pointed) {
      setBoxes([]);
      setPointedBox(undefined);
      return;
    }
    let frame = 0;
    const track = () => {
      setBoxes(selection.map((mark) => {
        const element = elementFor(mark);
        return element ? boxOf(element) : undefined;
      }));
      const others: Box[] = [];
      const counts = selection.map((mark) => {
        const drawn = elementsFor(mark);
        if (mark.all)
          drawn.forEach((element, index) => {
            const box = index !== (mark.instance ?? 0) ? boxOf(element) : undefined;
            if (box) others.push(box);
          });
        return drawn.length;
      });
      setCopyBoxes((current) => (JSON.stringify(current) === JSON.stringify(others) ? current : others));
      setCopies((current) => (current.join() === counts.join() ? current : counts));
      const element = pointed && elementFor(pointed);
      setPointedBox(element ? boxOf(element) : undefined);
      frame = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(frame);
  }, [selection, pointed]);

  // Pending ends when the page shows the edit: after duet dev says it has
  // rebuilt, the first change to the page (not the overlay) is Vite's
  // reload. A build that fails changes nothing (its error shows instead),
  // so it ends after a while regardless.
  useEffect(() => {
    if (!pending) return;
    let observer: MutationObserver | undefined;
    const done = () => {
      observer?.disconnect();
      requestAnimationFrame(() => setPending(false));
    };
    const rebuilt = () => {
      if (observer) return;
      observer = new MutationObserver((mutations) => {
        if (mutations.some((mutation) => !host.contains(mutation.target) && mutation.target !== host)) {
          settle();
          done();
        }
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    };
    const listeners = rebuiltListeners.current;
    listeners.add(rebuilt);
    const fallback = setTimeout(done, 4000);
    return () => {
      listeners.delete(rebuilt);
      observer?.disconnect();
      clearTimeout(fallback);
    };
  }, [pending, host]);

  // Saved and shown, failed, or given up on: no preview outlives it.
  useEffect(() => {
    if (!pending) settle();
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  // Not until the project has loaded (nothing to check a widget against),
  // nor while the latest build failed (the page isn't what's on disk).
  const pausedNow = () => !latest.current || latest.current.failing.length > 0;

  /**
   * Whether a mark is a widget in its source as it is now (where an edit is
   * made). Between a save and the rebuild it reaches the page, the page's
   * marks are the last build's and can point elsewhere: those are never
   * used. It says so once; the page catches up by itself.
   */
  function confirmed(mark: Mark): boolean {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    let ok = false;
    try {
      ok = source !== undefined && !!locateCall(source, mark);
    } catch {
      ok = false;
    }
    if (!ok) {
      setError("The page is a moment behind its files. Try again once it has updated.");
      refresh();
    }
    return ok;
  }

  /** Clicked: the widget alone, or (Shift, Ctrl) added to or taken from the selection. */
  function select(mark: Mark, add: boolean) {
    if (!confirmed(mark)) return;
    setMenu(undefined);
    setProperties(undefined);
    if (!add) return setSelected(mark);
    setSelection((current) => {
      if (current.length && current[0].documentId !== mark.documentId) {
        setNotice(`Several widgets are selected within one file: this one is in ${labelOf(mark.documentId)}.`);
        return [mark];
      }
      return current.some((item) => same(item, mark)) ? current.filter((item) => !same(item, mark)) : [...current, mark];
    });
  }

  /**
   * The widget a widget is in: the nearest marked element around it on the
   * page (which also leaves a component for the page using it), else, when
   * it isn't drawn, the nearest call around it in its file that is.
   */
  function parentOf(mark: Mark): Mark | undefined {
    let element = elementFor(mark);
    while (element) {
      element = parentMarked(element);
      const around = element && markOf(element);
      if (around && !same(around, mark)) return around;
    }
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    const root = source !== undefined ? parseSource(source).root : undefined;
    if (!root) return undefined;
    const ancestors = callLocations(root)
      .map(({ node }) => node)
      .filter((node) => node !== root && node.from <= mark.from && mark.to <= node.to && !(node.from === mark.from && node.to === mark.to))
      .sort((x, y) => x.to - x.from - (y.to - y.from))
      .map((node) => ({ documentId: mark.documentId, from: node.from, to: node.to }));
    return ancestors.find((item) => elementFor(item)) ?? ancestors[0];
  }

  /**
   * The Image an image file dropped here would replace: the widget under
   * the pointer, or one a couple of levels out (an Image in a tappable
   * Box). Its src must be an address written in the file (or none): one
   * read from data (item.image_url) is every item's, not this one's.
   */
  function imageAt(target: EventTarget | null): { mark: Mark; box?: Box; problem?: string } | undefined {
    let element = markedElementAt(target);
    for (let level = 0; element && level < 3; level++, element = parentMarked(element)) {
      const mark = markOf(element);
      const source = mark && latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
      const node = mark && source !== undefined ? locateCall(source, mark)?.node : undefined;
      if (!mark || !node || node.name !== "Image") continue;
      const src = node.args.src;
      const plain = !src || (src.type === "literal" && typeof src.value === "string" && !src.segments?.some((part) => typeof part !== "string"));
      return {
        mark,
        box: boxOf(element),
        problem: plain ? undefined : `This image comes from ${source!.slice(src!.from, src!.to)}: change it in the data, or set its src to a file first.`,
      };
    }
    return undefined;
  }

  /**
   * Whether the widget at mark (drawn by element) is the one at around or
   * inside it: written inside it in its file, or drawn inside it on the
   * page (a component's widgets, inside the page widget that uses it).
   */
  function inside(mark: Mark, element: HTMLElement, around: Mark): boolean {
    if (mark.documentId === around.documentId && mark.from >= around.from && mark.to <= around.to) return true;
    const outer = elementFor(around);
    return !!outer && outer.contains(element);
  }

  /**
   * The words a double-click is on: a Text's (its child), or a widget's label
   * (a Switch's, a Button's, a Checkbox's...). The widget under the pointer,
   * or one level out.
   */
  function wordsAt(target: EventTarget | null): { element: HTMLElement; mark: Mark; property: WordsProperty } | undefined {
    let element = markedElementAt(target);
    for (let level = 0; element && level < 2; level++, element = parentMarked(element)) {
      const mark = markOf(element);
      const source = mark && latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
      const node = mark && source !== undefined ? locateCall(source, mark)?.node : undefined;
      if (!mark || !node) continue;
      if (node.name === "Text") return { element, mark, property: "child" };
      if (node.args.label) return { element, mark, property: "label" };
    }
    return undefined;
  }

  /** An image file dropped on an Image: uploaded into public/uploads, and the Image's src set to it. */
  function dropImage(mark: Mark, file: File) {
    if (!confirmed(mark)) return;
    // Selected first: its outline (and "Updating…") stay on it until the page shows the new image.
    setSelected(mark);
    setPending(true);
    setNotice(`Uploading ${file.name}…`);
    uploadImage(file)
      .then(({ url }) => {
        const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
        if (source === undefined) return;
        apply(mark.documentId, setArgument(source, mark, "src", cdslString(url)));
        setNotice(`${file.name} is this image now (${url}).`);
      })
      .catch((problem) => {
        setPending(false);
        fail(problem, "That image couldn't be uploaded.");
      });
  }

  // --- Editing words in place ----------------------------------------------------
  // Double-clicking a Text, or a widget's label (a Switch's, a Button's...),
  // written as plain words makes them editable where they are: Enter (or
  // clicking away) saves, Esc puts them back, Shift+Enter is a new line (a
  // Text's). React's own text node goes back in when it's done, holding the
  // new words, so the page shows them at once and the rebuild's update to
  // that node matches.
  const textEdit = useRef<{ element: HTMLElement; mark: Mark; finish(save: boolean): void }>();

  /**
   * The text node in widget that shows words, and is the widget's own (not
   * a widget inside it): the one under the pointer first. A label is drawn
   * differently by each widget (in a span, beside an icon, before a ▾), so
   * it's found by its words, not by where it sits.
   */
  function wordsNode(widget: HTMLElement, words: string, target: EventTarget | null): Text | undefined {
    const ours = (node: Node): node is Text =>
      node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim() === words.trim() && markedElementAt(node) === widget;
    if (target instanceof Node) {
      for (const node of target.nodeType === Node.TEXT_NODE ? [target] : [...target.childNodes]) if (ours(node)) return node;
    }
    const walker = document.createTreeWalker(widget, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (ours(node)) return node;
    return undefined;
  }

  function editWords(widget: HTMLElement, mark: Mark, property: WordsProperty, target: EventTarget | null) {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    const node = source !== undefined ? locateCall(source, mark)?.node : undefined;
    if (!node || card || textEdit.current || !confirmed(mark)) return;
    const what = property === "child" ? "text" : "label";
    const value = node.args[property];
    if (!value) return;
    if (!(value.type === "literal" && typeof value.value === "string" && !value.segments?.some((part) => typeof part !== "string")))
      return setNotice(`This ${what} comes from ${source!.slice(value.from, value.to)}: change that, or its ${property} property, instead.`);

    // What's made editable, and how the page gets its own nodes back: a
    // Text's paragraph as it is; a label's words wrapped, for now, in a span
    // of their own, so the icon or the switch beside them stays as it was.
    let element: HTMLElement;
    // rewrite sets the page's words: new ones, or (null) those it had.
    // restore puts its nodes back where they were, with those words.
    let rewrite: (words: string | null) => void;
    let restore: (words: string | null) => void;
    if (property === "child") {
      const paragraph = widget.querySelector<HTMLElement>(".studio-text");
      if (!paragraph) return;
      element = paragraph;
      const nodes = [...paragraph.childNodes];
      const text = nodes.length === 1 && nodes[0].nodeType === Node.TEXT_NODE ? nodes[0] : undefined;
      const written = text?.nodeValue ?? "";
      rewrite = (words) => {
        if (text) text.nodeValue = words ?? written;
      };
      restore = (words) => {
        rewrite(words);
        paragraph.replaceChildren(...nodes);
      };
    } else {
      const text = wordsNode(widget, value.value as string, target);
      if (!text?.parentNode) return setNotice(`This ${what} isn't shown as written here: change it in its ${property} property instead.`);
      const parent = text.parentNode;
      const wrapper = document.createElement("span");
      parent.insertBefore(wrapper, text);
      wrapper.appendChild(text);
      element = wrapper;
      const written = text.nodeValue ?? "";
      const [, before, , after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(written) ?? ["", "", "", ""];
      rewrite = (words) => {
        text.nodeValue = words === null ? written : before + words + after;
      };
      restore = (words) => {
        rewrite(words);
        parent.insertBefore(text, wrapper);
        wrapper.remove();
      };
    }

    setMenu(undefined);
    setProperties(undefined);
    setSelected(mark);
    const original = element.innerText.replace(/\n$/, "").trim();
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Enter" && (!event.shiftKey || property === "label")) {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
      // The page's shortcuts (and a button's Enter or Space) aren't for these keys.
      event.stopPropagation();
    };
    // A click while typing places the caret: it doesn't press the button,
    // flip the switch or follow the link the words are in.
    const hold = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const blur = () => finish(true);
    const finish = (save: boolean) => {
      if (textEdit.current?.element !== element) return;
      textEdit.current = undefined;
      element.removeEventListener("keydown", keys);
      element.removeEventListener("keyup", keys);
      element.removeEventListener("click", hold);
      element.removeEventListener("blur", blur);
      const words = element.innerText.replace(/\n$/, "").trim();
      element.removeAttribute("contenteditable");
      delete element.dataset.duetTextEditing;
      window.getSelection()?.removeAllRanges();
      // The page's own nodes back, with the words they had (typing changed
      // them in place); the new ones go in only once they're saved.
      restore(save && words !== original && words ? words : null);
      if (!save || words === original) return;
      if (!words) return setNotice(property === "child" ? "A text can't be empty: delete the widget instead." : "A label can't be empty: remove it in the widget's properties instead.");
      const now = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
      if (now === undefined) return;
      try {
        apply(mark.documentId, setArgument(now, mark, property, cdslString(words)));
      } catch (problem) {
        rewrite(null);
        fail(problem, `That ${what} couldn't be saved.`);
      }
    };
    textEdit.current = { element, mark, finish };
    element.dataset.duetTextEditing = "";
    element.setAttribute("contenteditable", "plaintext-only");
    element.addEventListener("keydown", keys);
    element.addEventListener("keyup", keys);
    element.addEventListener("click", hold);
    element.addEventListener("blur", blur);
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    const picked = window.getSelection();
    picked?.removeAllRanges();
    picked?.addRange(range);
  }

  /** Whether an event happened in the text being edited in place. */
  const inTextEdit = (event: Event) => !!textEdit.current && event.composedPath().includes(textEdit.current.element);

  /** Alt+click: the selected widget's parent, selected in its place. */
  function selectParent() {
    if (!primary) return;
    const parent = parentOf(primary);
    if (!parent) return setNotice("This is the outermost widget on the page.");
    select(parent, false);
    elementFor(parent)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /** The menu (or, with properties, the properties) for a widget, at the pointer. */
  function menuFor(mark: Mark, x: number, y: number, properties: boolean) {
    if (card || !confirmed(mark)) return;
    setMenu(undefined);
    setProperties(undefined);
    if (properties) setProperties({ mark, x, y });
    else openMenu(mark, x, y);
  }

  // --- Dragging a selected widget -------------------------------------------------
  const pressed = useRef<{ mark: Mark; x: number; y: number } | undefined>(undefined);
  const swallowClick = useRef(false);
  const dragRef = useRef<Drag | undefined>(undefined);
  dragRef.current = drag;
  const nudging = useRef<Nudging | undefined>(undefined);
  const resizing = useRef<Resizing | undefined>(undefined);

  // --- Previews that last until the page shows the edit -----------------------------
  // A move or a resize is drawn by a rule of the editor's own (translate, or
  // width and height, !important) on the element, not by its inline style,
  // which is React's to write. Let go, the rule stays until the page shows
  // the saved edit, and goes as it does (before it's painted): nothing jumps
  // back to where it was in between. A save that fails, or a rebuild that
  // never comes, ends it too.
  const previewSheet = useRef<CSSStyleSheet | undefined>(undefined);
  const previews = useRef(new Map<string, { element: HTMLElement; css: string }>());
  const settling = useRef(new Set<() => void>());
  const previewCount = useRef(0);
  useEffect(() => {
    const sheet = new CSSStyleSheet();
    previewSheet.current = sheet;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
      previewSheet.current = undefined;
    };
  }, []);

  /** Draws (css) or ends (null) the preview called id on element. */
  function preview(id: string, element: HTMLElement, css: string | null) {
    if (css === null) {
      if (element.getAttribute(PREVIEW) === id) element.removeAttribute(PREVIEW);
      previews.current.delete(id);
    } else {
      element.setAttribute(PREVIEW, id);
      previews.current.set(id, { element, css });
    }
    // While anything is previewed, a widget dragged or grown past the page's
    // edge doesn't give the page a sideways scroll.
    const rules = [...previews.current].map(([key, p]) => `[${PREVIEW}="${key}"] { ${p.css} }`);
    if (rules.length) rules.unshift("html, body { overflow-x: clip !important; }");
    previewSheet.current?.replaceSync(rules.join("\n"));
  }

  /** Runs end once the page shows the edit just saved (or the save is over without it). */
  const untilShown = (end: () => void) => settling.current.add(end);
  const settle = () => {
    const ends = [...settling.current];
    settling.current.clear();
    ends.forEach((end) => end());
  };
  const [resizingNow, setResizingNow] = useState(false);

  // --- Resizing any widget by its handles -----------------------------------------
  // The selected widget has handles on its right edge, bottom edge and corner.
  // Dragging one resizes it on the page as it goes, its size shown; let go,
  // its width and height are written where they belong (sizerFor) as one
  // change. Esc puts it back. A size written as an expression isn't
  // overwritten: it says so.

  /** Where the widget at mark's size is written, or undefined when it can't be. */
  function sizerFor(mark: Mark): Sizer | undefined {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    const root = source !== undefined ? parseSource(source).root : undefined;
    const node = source !== undefined ? locateCall(source, mark)?.node : undefined;
    if (!root || !node || source === undefined) return undefined;
    const context = contextFor(mark.documentId);
    const takes = (call: typeof node) => {
      const { rows, available } = propertyRows(source, call, definitionOf(call, context));
      const names = new Set([...rows, ...available].map((row) => row.name));
      return { width: names.has("width"), height: names.has("height") };
    };
    const own = takes(node);
    if (own.width || own.height) return { kind: "self", mark, ...own };
    const holder = callLocations(root)
      .map(({ node: call }) => call)
      .find((call) => (call.name === "SizedBox" || call.name === "Positioned") && call.args.child?.from === mark.from && call.args.child?.to === mark.to);
    if (holder) return { kind: "parent", mark: { documentId: mark.documentId, from: holder.from, to: holder.to }, width: true, height: true };
    // The page's or component's own outermost widget can't be wrapped.
    const wrappable = callLocations(root).some(({ node: call }) => call !== node && call.from <= mark.from && mark.to <= call.to);
    return wrappable ? { kind: "wrap", mark, width: true, height: true } : undefined;
  }

  // The selected widget's sizer, worked out when the selection or the sources change (not every frame).
  const sizer = useMemo(
    () => (selection.length === 1 && primary ? sizerFor(primary) : undefined),
    [selection, sources], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // A size typed in: double-clicking a resize handle, or a widget with no
  // words to edit, opens a box with its width and height (as written, else
  // blank with its drawn size as the hint); Enter writes them, Esc or a
  // click away closes it. A field left empty, or as it was, isn't written.
  const [sizeBox, setSizeBox] = useState<SizeBoxState>();

  function openSizeBox(mark: Mark, pageX: number, pageY: number) {
    const { x, y } = toChrome(pageX, pageY);
    const found = sizerFor(mark);
    const outer = elementFor(mark);
    const box = outer && boxOf(outer);
    if (!found || !box) return;
    const source = latest.current?.files.find((f) => f.documentId === found.mark.documentId)?.source;
    const node = found.kind === "wrap" || source === undefined ? undefined : locateCall(source, found.mark)?.node;
    const written = (key: "width" | "height") => {
      const value = node ? writtenNumber(node.args[key] as Parameters<typeof writtenNumber>[0]) : null;
      return typeof value === "number" ? String(value) : "";
    };
    setMenu(undefined);
    setProperties(undefined);
    setSelected(mark);
    setSizeBox({ mark, sizer: found, x, y, width: written("width"), height: written("height"), drawn: { width: Math.round(box.width), height: Math.round(box.height) } });
  }

  function applySizeBox(values: { width: string; height: string }) {
    const box = sizeBox;
    setSizeBox(undefined);
    if (!box) return;
    const wanted: [string, number][] = [];
    for (const key of ["width", "height"] as const) {
      const text = values[key].trim();
      if (!text || !box.sizer[key] || text === box[key]) continue;
      const value = Number(text);
      if (!Number.isFinite(value) || value < 0) return setNotice(`${key === "width" ? "Width" : "Height"} is a number of pixels, 0 or more: \u201c${text}\u201d isn't one.`);
      wanted.push([key, Math.round(value)]);
    }
    writeSizes(box, wanted);
  }

  /** The element a widget draws (past duet dev's display: contents marks). */
  function drawnElement(mark: Mark): HTMLElement | undefined {
    let element: Element | null | undefined = elementFor(mark);
    while (element && element.getAttribute(ATTRIBUTE) !== null) element = element.firstElementChild;
    return element instanceof HTMLElement ? element : undefined;
  }

  function startResize(event: React.PointerEvent, edges: { x: boolean; y: boolean }) {
    if (event.button !== 0 || !primary || !sizer) return;
    event.preventDefault();
    event.stopPropagation();
    const outer = elementFor(primary);
    const element = drawnElement(primary);
    const box = outer && boxOf(outer);
    if (!element || !box) return;
    setMenu(undefined);
    setProperties(undefined);
    resizing.current = {
      mark: primary,
      sizer,
      element,
      edges,
      pointer: { x: event.clientX, y: event.clientY },
      from: { width: box.width, height: box.height },
      width: box.width,
      height: box.height,
      id: "size-" + ++previewCount.current,
    };
    setResizingNow(true);
    document.documentElement.setAttribute("data-duet-resizing", edges.x && edges.y ? "xy" : edges.x ? "x" : "y");
    const move = (moved: PointerEvent) => {
      const r = resizing.current;
      if (!r) return;
      moved.preventDefault();
      let css = "";
      if (r.edges.x) {
        r.width = Math.max(4, r.from.width + moved.clientX - r.pointer.x);
        css += `width: ${r.width}px !important; max-width: none !important; flex: none !important;`;
      }
      if (r.edges.y) {
        r.height = Math.max(4, r.from.height + moved.clientY - r.pointer.y);
        css += ` height: ${r.height}px !important; max-height: none !important;`;
      }
      preview(r.id, r.element, css);
      const shown = [r.edges.x ? Math.round(r.width) : "auto", r.edges.y ? Math.round(r.height) : "auto"].join(" × ");
      setNudge({ x: moved.clientX, y: moved.clientY, text: shown + (r.sizer.kind === "wrap" ? " · in a SizedBox" : "") });
    };
    const finish = (save: boolean) => {
      const r = resizing.current;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("keydown", key, true);
      if (!r) return;
      resizing.current = undefined;
      setResizingNow(false);
      setNudge(undefined);
      document.documentElement.removeAttribute("data-duet-resizing");
      // Saved: drawn at its new size until the page has it. Else, back now.
      const end = () => preview(r.id, r.element, null);
      if (save && writeSize(r)) untilShown(end);
      else end();
    };
    const up = () => finish(true);
    const key = (pressed: KeyboardEvent) => {
      if (pressed.key !== "Escape") return;
      pressed.preventDefault();
      pressed.stopPropagation();
      finish(false);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("keydown", key, true);
  }

  /** A resize, written: the sides that moved. Whether anything was. */
  function writeSize(r: Resizing): boolean {
    const wanted: [string, number][] = [];
    if (r.edges.x && r.sizer.width && Math.round(r.width) !== Math.round(r.from.width)) wanted.push(["width", Math.round(r.width)]);
    if (r.edges.y && r.sizer.height && Math.round(r.height) !== Math.round(r.from.height)) wanted.push(["height", Math.round(r.height)]);
    return writeSizes({ mark: r.mark, sizer: r.sizer }, wanted);
  }

  /** A size, written where its sizer says (the widget, the box around it, or a new SizedBox), as one change. */
  function writeSizes(r: { mark: Mark; sizer: Sizer }, wanted: [string, number][]): boolean {
    const source = latest.current?.files.find((f) => f.documentId === r.mark.documentId)?.source;
    if (source === undefined || !wanted.length) return false;
    try {
      if (r.sizer.kind === "wrap") {
        const wrapped = wrapNode(source, r.mark, "SizedBox");
        const root = parseSource(wrapped.source).root;
        const box = root && callLocations(root).find(({ node }) => node.name === "SizedBox" && node.from === r.mark.from)?.node;
        if (!box) throw new Error("The SizedBox around it couldn't be found: try again.");
        const sized = setArguments(wrapped.source, box, wanted.map(([key, value]) => [key, String(value)]));
        apply(r.mark.documentId, sized, childOf(r.mark.documentId, sized));
        setNotice(`Sized in a new SizedBox (${wanted.map(([key, value]) => `${key} ${value}`).join(", ")}): it takes no width or height of its own.`);
        return true;
      }
      const node = locateCall(source, r.sizer.mark)?.node;
      if (!node) throw new Error("Select it again and retry.");
      const entries: [string, string][] = [];
      const skipped: string[] = [];
      for (const [key, value] of wanted) {
        if (writtenNumber(node.args[key] as Parameters<typeof writtenNumber>[0]) === undefined)
          skipped.push(`its ${key} is ${source.slice(node.args[key].from, node.args[key].to)}, worked out`);
        else entries.push([key, String(value)]);
      }
      if (skipped.length) setNotice(`Not resized all the way: ${skipped.join("; ")}. Change that in its properties.`);
      if (!entries.length) return false;
      const edit = setArguments(source, r.sizer.mark, entries);
      // Resized by the box around it: it stays selected, not the box.
      apply(r.mark.documentId, edit, r.sizer.kind === "parent" ? childOf(r.mark.documentId, edit) : undefined);
      return true;
    } catch (problem) {
      fail(problem, "It couldn't be resized.");
      return false;
    }
  }

  // --- Dragging a Positioned widget into place ------------------------------------
  // A Positioned widget (or the widget it places) moves where it's dragged,
  // not before or after another: it follows the pointer, and on release its
  // left and top (or right and bottom, whichever it's written with) are
  // written to its source. One the Stack placed by its alignment gets a left
  // and a top where it was put. Esc puts it back.

  /**
   * The Positioned a widget moves as: the one whose child it is. A Positioned
   * isn't marked on the page (it draws only a box around its child), so it's
   * found in the source, and its box as the .studio-positioned around the
   * child.
   */
  function positionedFor(mark: Mark): { mark: Mark; element: HTMLElement } | undefined {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    const root = source !== undefined ? parseSource(source).root : undefined;
    if (!root) return undefined;
    const positioned = callLocations(root)
      .map(({ node }) => node)
      .find((node) => node.name === "Positioned" && node.args.child?.from === mark.from && node.args.child?.to === mark.to);
    const element = positioned && elementFor(mark)?.closest<HTMLElement>(".studio-positioned");
    const placed = element && (element.classList.contains("is-fixed") || element.offsetParent);
    return positioned && element && placed ? { mark: { documentId: mark.documentId, from: positioned.from, to: positioned.to }, element } : undefined;
  }

  /**
   * How far an element's edges are from the inside edges of what it's placed
   * in: its Stack, or (a fixed Positioned's) the window.
   */
  function edgesIn(element: HTMLElement, frame: HTMLElement | "window"): Record<Side, number> {
    const box = element.getBoundingClientRect();
    let inner = { left: 0, top: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    if (frame !== "window") {
      const around = frame.getBoundingClientRect();
      inner = { left: around.left + frame.clientLeft, top: around.top + frame.clientTop, width: frame.clientWidth, height: frame.clientHeight };
    }
    return {
      left: box.left - inner.left,
      top: box.top - inner.top,
      right: inner.left + inner.width - box.right,
      bottom: inner.top + inner.height - box.bottom,
    };
  }

  /** What a Positioned's offsets are measured from: the window when it's fixed, else its Stack. */
  const frameOf = (element: HTMLElement): HTMLElement | "window" =>
    element.classList.contains("is-fixed") || !element.offsetParent ? "window" : (element.offsetParent as HTMLElement);

  /** The Positioned around a widget, as written: its call in the source. */
  function positionedCall(mark: Mark) {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    const root = source !== undefined ? parseSource(source).root : undefined;
    return root
      ? callLocations(root)
          .map(({ node }) => node)
          .find((node) => node.name === "Positioned" && node.args.child?.from === mark.from && node.args.child?.to === mark.to)
      : undefined;
  }

  function startNudge(mark: Mark, element: HTMLElement, x: number, y: number): Nudging {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    const written = (source !== undefined ? locateCall(source, mark)?.node.args : undefined) ?? {};
    return {
      mark,
      element,
      pointer: { x, y },
      from: edgesIn(element, frameOf(element)),
      dx: 0,
      dy: 0,
      sides: { x: written.right && !written.left ? "right" : "left", y: written.bottom && !written.top ? "bottom" : "top" },
      id: "move-" + ++previewCount.current,
    };
  }

  /**
   * What a Positioned dragged by (dx, dy) writes: each side it's written
   * with moved by as much (left and right both, for one stretched between
   * them), else a left and a top where it was put. A side worked out by an
   * expression isn't moved, and says so.
   */
  function placementOf(n: Nudging): { entries: [string, string][]; problems: string[] } {
    const source = latest.current?.files.find((f) => f.documentId === n.mark.documentId)?.source;
    const node = source !== undefined ? locateCall(source, n.mark)?.node : undefined;
    if (!node || source === undefined) return { entries: [], problems: ["It isn't in its file any more: select it again."] };
    const entries: [string, string][] = [];
    const problems: string[] = [];
    const whole = (value: number) => String(Math.round(value));
    const axis = (start: "left" | "top", end: "right" | "bottom", by: number) => {
      if (Math.round(by) === 0) return;
      const values = [start, end].map((key) => {
        const arg = node.args[key];
        if (!arg) return null;
        // A number as written: 12, or -12 (a minus before one).
        if (arg.type === "literal" && typeof arg.value === "number") return arg.value;
        if (arg.type === "unary" && arg.op === "-" && arg.child.type === "literal" && typeof arg.child.value === "number") return -arg.child.value;
        return undefined;
      });
      const [a, b] = values;
      if (a === undefined || b === undefined) {
        const key = a === undefined ? start : end;
        problems.push(`its ${key} is ${source.slice(node.args[key].from, node.args[key].to)}, worked out: change that in its properties`);
        return;
      }
      if (a !== null) entries.push([start, whole(a + by)]);
      if (b !== null) entries.push([end, whole(b - by)]);
      if (a === null && b === null) entries.push([start, whole(n.from[start] + by)]);
    };
    axis("left", "right", n.dx);
    axis("top", "bottom", n.dy);
    return { entries, problems };
  }

  // --- Which sides a Positioned is held to -------------------------------------
  // Left or right, top or bottom: picking a side writes its distance from
  // that side of the Stack as it's drawn now and takes the other side's away,
  // so it doesn't move, and keeps that distance when the Stack changes size.
  // One stretched between both sides gets the width (or height) it's drawn
  // at, so it doesn't shrink to its content.

  /** The sides the Positioned around a widget is held to, or undefined when it's in none. */
  function anchorsOf(mark: Mark): Anchors | undefined {
    const node = positionedCall(mark);
    if (!node) return undefined;
    const pick = <A extends Side, B extends Side>(a: A, b: B) => (node.args[a] && node.args[b] ? "both" : node.args[a] ? a : node.args[b] ? b : null);
    const fixed = node.args.fixed;
    return {
      x: pick("left", "right"),
      y: pick("top", "bottom"),
      fixed: !fixed ? false : fixed.type === "literal" && fixed.value === true ? true : fixed.type === "literal" ? false : "worked out",
    };
  }

  /**
   * The Positioned around a widget pinned to the window (fixed: true), or
   * back in its Stack: each side it's held by written again from its new
   * frame, as it's drawn now, so it doesn't move. Back in its Stack only
   * when it's in one.
   */
  function setFixed(child: Mark, fixed: boolean) {
    const positioned = positionedFor(child);
    const source = latest.current?.files.find((f) => f.documentId === child.documentId)?.source;
    const root = source !== undefined ? parseSource(source).root : undefined;
    const location = positioned && root ? callLocations(root).find(({ node }) => node.from === positioned.mark.from && node.to === positioned.mark.to) : undefined;
    if (!positioned || !location || source === undefined) return setNotice("Its Positioned isn't on the page: select it again.");
    const node = location.node;
    let frame: HTMLElement | "window" = "window";
    if (!fixed) {
      const stack = location.parent?.name === "Stack" ? location.parent : undefined;
      const marked = stack && elementFor({ documentId: child.documentId, from: stack.from, to: stack.to });
      const element = marked && (marked.matches(".studio-stack") ? marked : marked.querySelector<HTMLElement>(".studio-stack"));
      if (!element) return setNotice("It isn't in a Stack, so it can only be pinned to the window: put it in a Stack first.");
      frame = element;
    }
    const edges = edgesIn(positioned.element, frame);
    const entries: [string, string | null][] = [["fixed", fixed ? "true" : null]];
    for (const [start, end] of [["left", "right"], ["top", "bottom"]] as [Side, Side][]) {
      const written = [start, end].filter((side) => node.args[side]);
      for (const side of written.length ? written : [start]) entries.push([side, String(Math.round(edges[side]))]);
    }
    try {
      const edit = editArguments(source, positioned.mark, entries);
      apply(child.documentId, edit, childOf(child.documentId, edit));
    } catch (problem) {
      fail(problem, fixed ? "It couldn't be pinned to the window." : "It couldn't be put back in its Stack.");
    }
  }

  /** The Positioned around a widget held to side (and not its opposite) from now on. */
  function setAnchor(child: Mark, side: Side) {
    const positioned = positionedFor(child);
    const source = latest.current?.files.find((f) => f.documentId === child.documentId)?.source;
    const node = positioned && source !== undefined ? locateCall(source, positioned.mark)?.node : undefined;
    if (!positioned || !node || source === undefined) return setNotice("Its Positioned isn't on the page: select it again.");
    const other = OPPOSITE[side];
    if (node.args[side] && !node.args[other]) return;
    const drawn = startNudge(positioned.mark, positioned.element, 0, 0).from;
    const entries: [string, string | null][] = [
      [side, String(Math.round(drawn[side]))],
      [other, null],
    ];
    const size = side === "left" || side === "right" ? "width" : "height";
    if (node.args[side] && node.args[other] && !node.args[size]) {
      const box = positioned.element.getBoundingClientRect();
      entries.push([size, String(Math.round(size === "width" ? box.width : box.height))]);
    }
    try {
      const edit = editArguments(source, positioned.mark, entries);
      apply(child.documentId, edit, childOf(child.documentId, edit));
    } catch (problem) {
      fail(problem, "Its anchor couldn't be changed.");
    }
  }

  // The selected widget's Positioned's sides, worked out when the selection or the sources change.
  const anchors = useMemo(
    () => (selection.length === 1 && primary ? anchorsOf(primary) : undefined),
    [selection, sources], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /**
   * After an edit to the box around a widget (a Positioned moved, a SizedBox
   * or Positioned resized, or a SizedBox put around it), the widget inside
   * it: what was selected, and stays selected, rather than the box.
   */
  function childOf(documentId: string, edit: SourceEdit): Mark[] | undefined {
    const root = parseSource(edit.source).root;
    const box = root && callLocations(root).find(({ node }) => node.from === edit.selection.from)?.node;
    const child = box?.args.child;
    return child ? [{ documentId, from: child.from, to: child.to }] : undefined;
  }

  /** A move, written. Whether anything was. */
  function placeNudged(n: Nudging): boolean {
    const { entries, problems } = placementOf(n);
    if (problems.length) setNotice(`This Positioned didn't move all the way: ${problems.join("; ")}.`);
    if (!entries.length) return false;
    const source = latest.current?.files.find((f) => f.documentId === n.mark.documentId)?.source;
    if (source === undefined) return false;
    try {
      const edit = setArguments(source, n.mark, entries);
      apply(n.mark.documentId, edit, childOf(n.mark.documentId, edit));
      return true;
    } catch (problem) {
      fail(problem, "It couldn't be moved there.");
      return false;
    }
  }

  function cancelNudge() {
    const n = nudging.current;
    if (!n) return;
    nudging.current = undefined;
    pressed.current = undefined;
    preview(n.id, n.element, null);
    setNudge(undefined);
    document.documentElement.removeAttribute("data-duet-grabbing");
  }

  /** Where a widget dragged over `element` would go: before, after or inside it. */
  function dropAt(element: HTMLElement, x: number, y: number, dragged: Mark): Drag["target"] {
    const mark = markOf(element);
    if (!mark || mark.documentId !== dragged.documentId) return undefined;
    // Not onto itself, nor into itself.
    if (mark.from >= dragged.from && mark.to <= dragged.to) return undefined;
    const box = boxOf(element);
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    if (!box || source === undefined) return undefined;
    const root = parseSource(source).root;
    const location = root && callLocations(root).find(({ node }) => node.from === mark.from && node.to === mark.to);
    if (!location) return undefined;
    const horizontal = !!location.parent && ["Row", "Wrap"].includes(location.parent.name);
    const takesChildren = widgetSlots(location.node, contextFor(mark.documentId)).some((slot) => slot.list);
    const inMiddle =
      x > box.left + box.width * 0.25 && x < box.left + box.width * 0.75 && y > box.top + box.height * 0.25 && y < box.top + box.height * 0.75;
    let placement: DropPlacement;
    if (takesChildren && (inMiddle || !location.list)) placement = "inside";
    else if (!location.list) return undefined;
    else if (horizontal) placement = x < box.left + box.width / 2 ? "before" : "after";
    else placement = y < box.top + box.height / 2 ? "before" : "after";
    return { mark, placement, box, horizontal };
  }

  function drop(current: Drag) {
    const target = current.target;
    if (!target) return;
    const source = latest.current?.files.find((f) => f.documentId === current.mark.documentId)?.source;
    if (source === undefined) return;
    try {
      const move = moveSourceBlock(
        source,
        current.mark,
        { documentId: target.mark.documentId, from: target.mark.from, to: target.mark.to },
        target.placement,
        components,
        currentComponent(current.mark.documentId),
      );
      apply(current.mark.documentId, move);
    } catch (problem) {
      fail(problem, "That couldn't be moved there.");
    }
  }

  // The page's own events, while editing. Not while Devices is open: the
  // editor in the device has them (the keys pressed in its menus and cards,
  // drawn here, among them).
  useEffect(() => {
    if (devicesOpen) return;
    // The editor's own pieces: here, or (in a Devices frame) in the window around it.
    const ours = (event: Event) => event.composedPath().includes(host) || inChrome(event);
    const active = () => editing && !pausedNow();
    const onMove = (event: MouseEvent) => {
      // Ctrl (or Cmd) held with a widget selected: anywhere on the page, a drag would move it.
      document.documentElement.toggleAttribute("data-duet-grab", (event.ctrlKey || event.metaKey) && active() && !ours(event) && !!primary);
      if (!active() || ours(event)) {
        setHoverMark(undefined);
        return setHover(undefined);
      }
      const element = markedElementAt(event.target);
      setHover(element ? boxOf(element) : undefined);
      setHoverMark(element ? markOf(element) : undefined);
    };
    const onDown = (event: PointerEvent) => {
      pressed.current = undefined;
      if (inTextEdit(event)) return;
      // Ctrl (Cmd on a Mac) + drag moves what's selected (the last selected,
      // of several), wherever the press is: a plain press only ever selects
      // (Shift, several), so selecting never moves anything by accident, and
      // moving never changes what's selected.
      if (!active() || ours(event) || card || event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (!primary) return setNotice("Select a widget first, then Ctrl+drag to move it.");
      if (confirmed(primary)) pressed.current = { mark: primary, x: event.clientX, y: event.clientY };
    };
    const onPointerMove = (event: PointerEvent) => {
      const start = pressed.current;
      if (!start) return;
      const current = dragRef.current;
      if (!current && !nudging.current && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
      event.preventDefault();
      if (!current && !nudging.current) {
        // A drag has started: of the selected widget, wherever it was pressed.
        document.documentElement.setAttribute("data-duet-grabbing", "");
        const positioned = positionedFor(start.mark);
        if (positioned) nudging.current = startNudge(positioned.mark, positioned.element, start.x, start.y);
      }
      const n = nudging.current;
      if (n) {
        n.dx = event.clientX - n.pointer.x;
        n.dy = event.clientY - n.pointer.y;
        // Drawn where it's going while it's dragged; written when it's let go.
        preview(n.id, n.element, `translate: ${n.dx}px ${n.dy}px !important;`);
        // Its place from the sides it's held to: a right gets smaller as it moves right.
        const shown = (side: Side, by: number) => `${side} ${Math.round(side === "left" || side === "top" ? n.from[side] + by : n.from[side] - by)}`;
        setNudge({ x: event.clientX, y: event.clientY, text: `${shown(n.sides.x, n.dx)} · ${shown(n.sides.y, n.dy)}`, moving: true });
        return;
      }
      const source = latest.current?.files.find((f) => f.documentId === start.mark.documentId)?.source;
      const label = (source !== undefined && locateCall(source, start.mark)?.node.name) || "widget";
      const under = document.elementsFromPoint(event.clientX, event.clientY).find((el) => !host.contains(el) && el !== host);
      const element = under ? markedElementAt(under) : undefined;
      setDrag({
        mark: start.mark,
        label,
        x: event.clientX,
        y: event.clientY,
        target: element ? dropAt(element, event.clientX, event.clientY, start.mark) : undefined,
      });
    };
    const onUp = () => {
      document.documentElement.removeAttribute("data-duet-grabbing");
      const n = nudging.current;
      if (n) {
        nudging.current = undefined;
        pressed.current = undefined;
        setNudge(undefined);
        swallowClick.current = true;
        // Saved: drawn where it was put until the page has it. Else, back now.
        const end = () => preview(n.id, n.element, null);
        if (placeNudged(n)) untilShown(end);
        else end();
        return;
      }
      const current = dragRef.current;
      pressed.current = undefined;
      if (!current) return;
      swallowClick.current = true;
      setDrag(undefined);
      drop(current);
    };
    const onClick = (event: MouseEvent) => {
      if (swallowClick.current) {
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // In the text being edited: placing the caret, not selecting.
      if (!active() || ours(event) || inTextEdit(event)) return;
      const element = markedElementAt(event.target);
      // Alt+click: the selected widget's parent, wherever the click is.
      if (event.altKey && primary) {
        event.preventDefault();
        event.stopPropagation();
        if (!card) selectParent();
        return;
      }
      if (!element) return;
      event.preventDefault();
      event.stopPropagation();
      // A card is open: Done or Cancel first, so its changes aren't lost.
      if (card) return;
      // Alt+click with nothing selected: the widget the click is in.
      const target = event.altKey ? parentMarked(element) ?? element : element;
      const mark = markOf(target);
      // Ctrl (Cmd) is for moving: a Ctrl+click selects nothing. Shift adds to the selection.
      if (event.ctrlKey || event.metaKey) return;
      if (mark) select(mark, event.shiftKey);
    };
    const onMenu = (event: MouseEvent) => {
      // In the text being edited: the browser's own menu (paste, spelling).
      if (!active() || ours(event) || inTextEdit(event)) return;
      // On the selected widget or anything inside it: its menu, the
      // selection as it is. On any other widget: that one, selected first.
      // Nowhere in particular: the selected widget's.
      const element = markedElementAt(event.target);
      const under = element && markOf(element);
      let mark = primary;
      if (under && !(primary && inside(under, element!, primary)) && !card && confirmed(under)) {
        setSelected(under);
        mark = under;
      }
      if (!mark) return;
      event.preventDefault();
      event.stopPropagation();
      // Ctrl (Cmd on a Mac) + right-click: just its properties.
      const at = toChrome(event.clientX, event.clientY);
      menuFor(mark, at.x, at.y, event.ctrlKey || event.metaKey);
    };
    // Ctrl (or Cmd) held, or let go: the page shows whether a drag would move what's under the pointer.
    const onModifier = (event: KeyboardEvent) => {
      if (event.key === "Control" || event.key === "Meta") document.documentElement.toggleAttribute("data-duet-grab", event.type === "keydown" && active() && !!primary);
    };
    const offModifier = () => document.documentElement.removeAttribute("data-duet-grab");
    const onKey = (event: KeyboardEvent) => {
      // Esc while dragging a Positioned into place: it goes back where it was.
      if (event.key === "Escape" && nudging.current) {
        event.preventDefault();
        event.stopPropagation();
        cancelNudge();
        return;
      }
      // The text being edited has its keys (Enter, Esc) to itself.
      if (textEdit.current) return;
      const path = event.composedPath();
      const typing = path.some((node) => isElement(node) && (/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName) || node.isContentEditable));
      if (event.key === "Escape") {
        // An open card or dialog takes its own Esc.
        if (card || themeOpen) return;
        if (dragRef.current) {
          pressed.current = undefined;
          setDrag(undefined);
        } else if (menu) setMenu(undefined);
        else if (properties) setProperties(undefined);
        else setSelection([]);
        return;
      }
      // Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes (Cmd on a Mac); a
      // field being typed in keeps its own.
      if (!typing && (event.ctrlKey || event.metaKey) && !event.altKey && editing && !card && !themeOpen) {
        const key = event.key.toLowerCase();
        if (key === "z" || key === "y") {
          event.preventDefault();
          event.stopPropagation();
          travel(key === "y" || event.shiftKey ? "redo" : "undo");
          return;
        }
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "e" || event.key === "E") setEditing((on) => !on);
      else if (event.key === "t" || event.key === "T") setTreeOpen((on) => !on);
      else if (event.key === "c" || event.key === "C") openCode();
      else if (event.key === "k" || event.key === "K") openClaude();
      else if ((event.key === "d" || event.key === "D") && !IN_DEVICE) setDevicesOpen((on) => !on);
      else if ((event.key === "Delete" || event.key === "Backspace") && active() && selection.length && !card && !ours(event)) {
        event.preventDefault();
        deleteSelection();
      }
    };
    // Capture: before the page's own handlers (a link, a button).
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("contextmenu", onMenu, true);
    // An image file dragged in from the desktop: over an Image, dropped
    // there to replace it. Anywhere else a drop does nothing (the browser
    // would open the file in place of the page).
    const files = (event: DragEvent) => !!event.dataTransfer && [...event.dataTransfer.types].includes("Files");
    const onDragOver = (event: DragEvent) => {
      if (!active() || ours(event) || !files(event)) return;
      event.preventDefault();
      const target = card ? undefined : imageAt(event.target);
      event.dataTransfer!.dropEffect = target && !target.problem ? "copy" : "none";
      setFileDrop(target ? { box: target.box, problem: target.problem } : { problem: "Drop an image file on an image to replace it." });
    };
    const onDragLeave = (event: DragEvent) => {
      // Left the window (not just one element for another).
      if (!event.relatedTarget) setFileDrop(undefined);
    };
    const onDrop = (event: DragEvent) => {
      if (!active() || ours(event) || !files(event)) return;
      event.preventDefault();
      event.stopPropagation();
      setFileDrop(undefined);
      const file = [...(event.dataTransfer?.files ?? [])].find((item) => item.type.startsWith("image/"));
      const target = card ? undefined : imageAt(event.target);
      if (!file) return setNotice("Only an image file can replace an image.");
      if (!target) return setNotice("Drop an image file on an image to replace it.");
      if (target.problem) return setNotice(target.problem);
      dropImage(target.mark, file);
    };
    // Double-clicking a Text, or a widget's label, edits its words where they
    // are; any other widget opens its size to type.
    const onDouble = (event: MouseEvent) => {
      if (!active() || ours(event) || inTextEdit(event) || card) return;
      const words = wordsAt(event.target);
      if (words) {
        event.preventDefault();
        event.stopPropagation();
        editWords(words.element, words.mark, words.property, event.target);
        return;
      }
      const element = markedElementAt(event.target);
      const mark = element && markOf(element);
      if (!mark || !confirmed(mark) || !sizerFor(mark)) return;
      event.preventDefault();
      event.stopPropagation();
      openSizeBox(mark, event.clientX, event.clientY);
    };
    window.addEventListener("dblclick", onDouble, true);
    bothWindows.addEventListener("keydown", onModifier, true);
    bothWindows.addEventListener("keyup", onModifier, true);
    window.addEventListener("blur", offModifier);
    window.addEventListener("dragover", onDragOver, true);
    window.addEventListener("dragleave", onDragLeave, true);
    window.addEventListener("drop", onDrop, true);
    bothWindows.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("contextmenu", onMenu, true);
      window.removeEventListener("dblclick", onDouble, true);
      bothWindows.removeEventListener("keydown", onModifier, true);
      bothWindows.removeEventListener("keyup", onModifier, true);
      // Not cleared here: these listeners are renewed as the editor's state
      // changes (a hover is enough), and Ctrl may still be held. Its keyup or
      // the window losing focus clears it; the rule is only there while editing.
      window.removeEventListener("blur", offModifier);
      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("dragleave", onDragLeave, true);
      window.removeEventListener("drop", onDrop, true);
      bothWindows.removeEventListener("keydown", onKey, true);
    };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Editing, the page's text can't be selected (a click or a drag picks a
  // widget, not words), but for words being edited in place: their caret and
  // their selection in Duet's colour (the editor's own accent, read from its
  // tokens on the host), so it's clear they're the editor's, not the page's.
  const failingNow = (project?.failing.length ?? 0) > 0;
  useEffect(() => {
    if (!editing || failingNow) return;
    const accent = getComputedStyle(host).getPropertyValue("--color-accent").trim() || "currentColor";
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "* { -webkit-user-select: none !important; user-select: none !important; }" +
        ` [data-duet-text-editing] { -webkit-user-select: text !important; user-select: text !important; cursor: text !important; outline: none; caret-color: ${accent}; }` +
        ` [data-duet-text-editing]::selection, [data-duet-text-editing] *::selection { background: color-mix(in srgb, ${accent} 35%, transparent); color: inherit; }` +
        // Ctrl (or Cmd) held: what's under the pointer can be dragged; dragging, it's held; resizing, the handle's way.
        " html[data-duet-grab]:not([data-duet-grabbing]), html[data-duet-grab]:not([data-duet-grabbing]) * { cursor: grab !important; }" +
        " html[data-duet-grabbing], html[data-duet-grabbing] * { cursor: grabbing !important; }" +
        // Dragging or resizing, no sideways scroll from what's past the page's edge.
        " html[data-duet-grabbing], html[data-duet-grabbing] body, html[data-duet-resizing], html[data-duet-resizing] body { overflow-x: clip !important; }" +
        ' html[data-duet-resizing="x"], html[data-duet-resizing="x"] * { cursor: ew-resize !important; }' +
        ' html[data-duet-resizing="y"], html[data-duet-resizing="y"] * { cursor: ns-resize !important; }' +
        ' html[data-duet-resizing="xy"], html[data-duet-resizing="xy"] * { cursor: nwse-resize !important; }',
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    };
  }, [editing, failingNow]);
  // Editing turned off with a Text open: its words are kept.
  useEffect(() => {
    if (!editing) textEdit.current?.finish(true);
  }, [editing]);

  // No text selected, and the hand that drags, while a drag is under way.
  useEffect(() => {
    if (!drag) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("* { user-select: none !important; cursor: grabbing !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    };
  }, [!!drag]); // eslint-disable-line react-hooks/exhaustive-deps

  function openMenu(mark: Mark, x: number, y: number, only?: "add") {
    const source = latest.current?.files.find((f) => f.documentId === mark.documentId)?.source;
    if (source === undefined || !confirmed(mark)) return;
    const context = contextFor(mark.documentId);
    const text = () => source.slice(mark.from, mark.to);
    const insertAfter = (snippet: string) => apply(mark.documentId, insertWidget(source, { from: mark.from, to: mark.to }, "after", snippet, context));
    setMenu({
      mark,
      only,
      request: {
        x,
        y,
        offset: mark.from,
        from: mark.from,
        to: mark.to,
        actions: {
          copy: () => void navigator.clipboard?.writeText(text()),
          cut: () => {
            void navigator.clipboard?.writeText(text());
            try {
              apply(mark.documentId, deleteNode(source, { from: mark.from, to: mark.to }, context));
            } catch (problem) {
              fail(problem, "That couldn't be cut.");
            }
          },
          paste: () =>
            void navigator.clipboard
              ?.readText()
              .then((snippet) => snippet.trim() && insertAfter(snippet.trim()))
              .catch((problem) => fail(problem, "That couldn't be pasted.")),
          selectAll: () => undefined,
        },
      },
    });
  }

  /**
   * Opens a property's card for the widget at mark: to add it, or to edit
   * it. At a point (where the menu it was chosen from was opened), else
   * beside the widget.
   */
  function openCard(mark: Mark, name: string, adding: boolean, at?: { x: number; y: number }) {
    setMenu(undefined);
    setProperties(undefined);
    setSelected(mark);
    setCardAt(at);
    setCard({ documentId: mark.documentId, from: mark.from, to: mark.to, name, adding });
  }

  // A card whose widget isn't in its file any more (deleted, or replaced by
  // an undo) has nothing to edit: it closes.
  useEffect(() => {
    if (!card) return;
    const source = sources[card.documentId];
    let there = false;
    try {
      there = source !== undefined && !!locateCall(source, card);
    } catch {
      there = false;
    }
    if (!there) setCard(undefined);
  }, [sources, card]);

  /** What an outline says it is: the widget ("Text · Contact us"), and the component it's in. */
  function markLabel(mark: Mark): string {
    const source = sources[mark.documentId];
    let node;
    try {
      node = source !== undefined ? locateCall(source, mark)?.node : undefined;
    } catch {
      node = undefined;
    }
    if (!node) return labelOf(mark.documentId);
    const own = currentComponent(mark.documentId);
    return own && node.name !== own ? `${nodeLabel(node)} · in ${own}` : nodeLabel(node);
  }

  /** The widget's properties as one searchable list: those set, then the ones it can still have. */
  function propertyItems(mark: Mark, at?: { x: number; y: number }): MenuItem[] {
    const source = sources[mark.documentId];
    const node = source !== undefined ? locateCall(source, mark)?.node : undefined;
    if (!node || source === undefined)
      return [{ label: "This widget isn't in its file any more", disabled: true, title: "It was deleted or moved since it was selected: select it again on the page." }];
    const { rows, available } = propertyRows(source, node, definitionOf(node, contextFor(mark.documentId)));
    const set = rows.filter((row) => Object.hasOwn(node.args, row.name));
    const written = (name: string) => {
      const text = source.slice(node.args[name].from, node.args[name].to).replace(/\s+/g, " ");
      return text.length > 26 ? text.slice(0, 25) + "…" : text;
    };
    const items: MenuItem[] = set.map((row, index) => ({
      section: index === 0 ? `${node.name} · set` : undefined,
      label: row.name,
      hint: written(row.name),
      onSelect: () => openCard(mark, row.name, false, at),
    }));
    // Where its children go, on the alignment grid: whichever of its
    // alignment properties is written, else one added.
    const aligners = ["Column", "Row", "Flex"].includes(node.name)
      ? ["mainAxisAlignment", "crossAxisAlignment", "justify", "align"]
      : ["Stack", "Box"].includes(node.name)
        ? ["alignment"]
        : [];
    if (aligners.length) {
      const written = aligners.find((name) => Object.hasOwn(node.args, name));
      items.unshift({
        section: "Layout",
        label: "Alignment",
        hint: "grid",
        title: `Where the ${node.name}'s ${aligners.length > 1 ? "children go, along it and across it" : "child goes"}: pick a cell of the grid`,
        onSelect: () => openCard(mark, written ?? aligners[0], !written, at),
      });
    }
    items.push(
      ...available.map((item, index) => ({
        section: index === 0 ? (set.length ? "Add" : `${node.name} · add`) : undefined,
        label: item.name,
        hint: item.required ? "required" : item.type,
        onSelect: () => openCard(mark, item.name, true, at),
      })),
    );
    if (!items.length) items.push({ section: node.name, label: "It takes no properties", disabled: true, title: `A ${node.name} has nothing to set: what it shows comes from where it is.` });
    return items;
  }

  // --- Several selected -----------------------------------------------------------
  const multi = selection.length > 1;
  const selectionDoc = selection[0]?.documentId;

  function deleteSelection() {
    const doc = selectionDoc;
    const source = doc !== undefined ? latest.current?.files.find((f) => f.documentId === doc)?.source : undefined;
    if (doc === undefined || source === undefined) return;
    try {
      const edit = selection.length > 1 ? deleteNodes(source, selection) : deleteNode(source, selection[0], contextFor(doc));
      apply(doc, edit, []);
    } catch (problem) {
      fail(problem, "That couldn't be deleted.");
    }
  }

  function wrapSelection(wrapper: MultiWrapper) {
    const doc = selectionDoc;
    const source = doc !== undefined ? sources[doc] : undefined;
    if (doc === undefined || source === undefined) return;
    try {
      const edit = wrapNodes(source, selection, wrapper);
      // The wrapper, selected: it starts where the edit's selection does.
      const wrapped = callLocations(parseSource(edit.source).root!).find(({ node }) => node.from === edit.selection.from)?.node;
      apply(doc, edit, wrapped ? [{ documentId: doc, from: wrapped.from, to: wrapped.to }] : []);
    } catch (problem) {
      fail(problem, "Those couldn't be wrapped together.");
    }
  }

  function moveSelection(target: Mark) {
    const doc = selectionDoc;
    const source = doc !== undefined ? sources[doc] : undefined;
    if (doc === undefined || source === undefined) return;
    try {
      apply(doc, moveNodesInto(source, selection, target, contextFor(doc)), []);
    } catch (problem) {
      fail(problem, "Those couldn't be moved there.");
    }
  }

  /** The widgets on the selection's page that take children, for Move to. */
  const moveTargets = useMemo<MoveTarget[]>(() => {
    if (!multi || selectionDoc === undefined) return [];
    const source = sources[selectionDoc];
    const root = source !== undefined ? parseSource(source).root : undefined;
    if (!root) return [];
    const context = contextFor(selectionDoc);
    const inside = (node: { from: number; to: number }) => selection.some((mark) => node.from >= mark.from && node.to <= mark.to);
    const hosts = callLocations(root)
      .map(({ node }) => node)
      .filter((node) => widgetSlots(node, context).some((slot) => slot.list) && !inside(node));
    return hosts.map((node) => ({
      mark: { documentId: selectionDoc, from: node.from, to: node.to },
      label: nodeLabel(node),
      depth: hosts.filter((other) => other !== node && other.from <= node.from && other.to >= node.to).length,
    }));
  }, [multi, selectionDoc, sources, selection, components]); // eslint-disable-line react-hooks/exhaustive-deps

  // The selection's boxes as last seen on the page. While an edit is
  // pending, the page still carries the old build's marks, so the edited
  // widget can't be found until the new one arrives: it's outlined (and
  // "Updating…" shown) where it last was.
  const lastBoxes = useRef<(Box | undefined)[]>([]);
  if (boxes.some(Boolean)) lastBoxes.current = boxes;
  else if (!pending) lastBoxes.current = [];
  const shownBoxes = pending && !boxes.some(Boolean) ? lastBoxes.current : boxes;

  const selectionBox = useMemo<Box | undefined>(() => {
    const present = boxes.filter((box): box is Box => !!box);
    if (!present.length) return undefined;
    const top = Math.min(...present.map((box) => box.top));
    const left = Math.min(...present.map((box) => box.left));
    const bottom = Math.max(...present.map((box) => box.top + box.height));
    const right = Math.max(...present.map((box) => box.left + box.width));
    return { top, left, width: right - left, height: bottom - top };
  }, [boxes]);

  // --- The tree ---------------------------------------------------------------------
  // The files the page on screen is drawn from, in the order they appear.
  const [onScreen, setOnScreen] = useState<string[]>([]);
  useEffect(() => {
    if (!treeOpen) return;
    const read = () => {
      const seen: string[] = [];
      document.querySelectorAll(`[${ATTRIBUTE}]`).forEach((element) => {
        const mark = markOf(element);
        if (mark && !seen.includes(mark.documentId)) seen.push(mark.documentId);
      });
      setOnScreen((current) => (current.join("|") === seen.join("|") ? current : seen));
    };
    read();
    const timer = setInterval(read, 1000);
    return () => clearInterval(timer);
  }, [treeOpen, project]);
  const treeDocuments = useMemo<TreeDocument[]>(
    () =>
      onScreen
        .filter((documentId) => sources[documentId] !== undefined)
        .map((documentId) => ({ documentId, label: `${labelOf(documentId)} · ${fileOf(documentId)?.path ?? ""}`, source: sources[documentId] })),
    [onScreen, sources], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // --- The code, and Claude: both open the Upskale terminal (upskale-agents) ----------
  // The code is edited, and Claude runs, in the terminal beside the browser:
  // agents in tabs and panes and a text editor with Duet's completion and
  // errors. This overlay keeps to editing the page itself.
  /** The file the page on screen is drawn from: its first page's. */
  const pageOnScreen = () => {
    for (const element of document.querySelectorAll(`[${ATTRIBUTE}]`)) {
      const mark = markOf(element);
      if (mark && project?.pages.some((page) => page.id === mark.documentId)) return mark.documentId;
    }
    return project?.pages[0]?.id ?? project?.files[0]?.documentId;
  };
  /** "Code": the selected widget's file at its line, else the page on screen, in the terminal's editor. */
  function openCode() {
    const picked = selection[0];
    const documentId = picked?.documentId ?? pageOnScreen();
    const file = documentId !== undefined ? fileOf(documentId) : undefined;
    const line = picked && file ? file.source.slice(0, picked.from).split("\n").length : undefined;
    openInTerminal(file?.path, line);
  }
  /** "Claude": the project's agents, in the terminal. */
  function openClaude() {
    openInTerminal();
  }
  /**
   * "Prompt at…" in a widget's menu: a request about it, sent to the
   * project's agent in the Upskale terminal (foreman) with where it is: the
   * file, the line and the widget, as Studio's desktop app sends it.
   */
  function promptAt(documentId: string) {
    const file = fileOf(documentId);
    if (!file) return undefined;
    const where = (at: { offset: number; widget?: string }) =>
      `${file.path}:${file.source.slice(0, at.offset).split("\n").length}${at.widget ? ` · ${at.widget}` : ""}`;
    return {
      label: where,
      send: async (text: string, at: { offset: number; widget?: string }) => {
        const prompt = `<duet-focus>
Open: ${where(at)}. That's what "this" or "here" means.
</duet-focus>

${text.trim()}`;
        const how = await openTerminal(undefined, undefined, prompt);
        setNotice(how === "focused" ? "Sent to the Upskale terminal." : "Opening the Upskale terminal with your prompt…");
        return "foreman" as const;
      },
    };
  }
  function openInTerminal(path?: string, line?: number) {
    openTerminal(path, line).then(
      (how) => setNotice(how === "focused" ? "Shown in the Upskale terminal that's already open." : "Opening the Upskale terminal…"),
      (problem: Error) => setNotice(problem.message),
    );
  }

  // --- Data lists -------------------------------------------------------------------
  /** The page a data list goes on: the selection's, else the page on screen. */
  const dataPage = (): string | undefined => {
    if (primary && isPage(primary.documentId)) return primary.documentId;
    const seen = new Set<string>();
    document.querySelectorAll(`[${ATTRIBUTE}]`).forEach((element) => {
      const mark = markOf(element);
      if (mark) seen.add(mark.documentId);
    });
    return [...seen].find(isPage);
  };

  function addDataList(list: DataList) {
    const doc = dataPage();
    const source = doc !== undefined ? sources[doc] : undefined;
    if (doc === undefined || source === undefined) return setError("Open a page of the site to add a data list to it.");
    try {
      const context = contextFor(doc);
      const root = parseSource(source).root;
      if (!root) throw new Error("This page's code has an error: fix it first.");
      // After the selected widget when it's in a list; else into the page's
      // first list of children.
      const after = primary?.documentId === doc ? callLocations(root).find(({ node }) => node.from === primary.from && node.to === primary.to) : undefined;
      let edit: SourceEdit;
      if (after?.list) edit = insertWidget(source, { from: after.node.from, to: after.node.to }, "after", list.widget, context);
      else {
        const host = callLocations(root).find(({ node }) => widgetSlots(node, context).some((slot) => slot.list));
        if (!host) throw new Error("This page has nothing that takes a list of children: add a Column first.");
        edit = insertWidget(source, { from: host.node.from, to: host.node.to }, "inside", list.widget, context);
      }
      const store = storeFor(edit.source);
      if (!imports(edit.source, list.name)) edit = addDataImport(edit.source, list.entry(store), list.client);
      const added = callLocations(parseSource(edit.source).root!).filter(
        ({ node }) => node.name === "ForEach" && node.args.items?.type === "ref" && node.args.items.name === list.name,
      );
      const node = added.at(-1)?.node;
      apply(doc, edit, node ? [{ documentId: doc, from: node.from, to: node.to }] : []);
      setNotice(
        list.client
          ? `${list.label} are the signed-in customer's: the page shows them once someone is signed in.`
          : store === "site.store" && list.entry(store).includes("site.store")
            ? `${list.label} come from the site's store: set providers.upskale.store in duet.json to choose which.`
            : `${list.label} added, with their data imported.`,
      );
    } catch (problem) {
      fail(problem, "That list couldn't be added.");
    }
  }

  // --- Theme ------------------------------------------------------------------------
  useEffect(() => {
    if (!themeOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setThemeOpen(false);
    };
    bothWindows.addEventListener("keydown", escape, true);
    return () => bothWindows.removeEventListener("keydown", escape, true);
  }, [themeOpen]);

  function applyTheme(config: StudioConfig, details: { name: string; description: string }) {
    saveConfig(config, details.name, details.description)
      .then(() => {
        setThemeOpen(false);
        setNotice("Theme saved to duet.json.");
        refresh();
      })
      .catch((problem) => fail(problem, "The theme couldn't be saved."));
  }

  // A build stopped by an error leaves the page on the last one that worked,
  // while the files on disk have moved on: editing waits until it's fixed.
  const failing = project?.failing ?? [];
  const paused = failing.length > 0;

  // The Devices view: the page on one device, with its own editor inside
  // it; this one steps back until it's closed.
  if (devicesOpen)
    return (
      <div className="studio-root duet-overlay">
        <Devices onClose={() => setDevicesOpen(false)} />
      </div>
    );
  return (
    <div className="studio-root duet-overlay" data-editing={editing || undefined}>
      {editing && !paused && !themeOpen && hover && !drag && (
        <div className="duet-box is-hover" style={boxStyle(hover)}>
          {hoverMark && !selection.some((mark) => sameMark(mark, hoverMark)) && <BoxLabel box={hover} text={markLabel(hoverMark)} />}
        </div>
      )}
      {editing &&
        !paused &&
        !themeOpen &&
        shownBoxes.map(
          (box, index) =>
            box && (
              <div key={index} className={"duet-box is-selected" + (multi ? " is-multi" : "") + (pending ? " is-pending" : "")} style={boxStyle(box)}>
                {!multi && index === 0 && sizer && !drag && !nudge?.moving && (
                  <ResizeHandles
                    sizer={sizer}
                    active={resizingNow}
                    onStart={startResize}
                    onType={(event) => primary && openSizeBox(primary, event.clientX, event.clientY)}
                  />
                )}
                {!multi && index === 0 && anchors && !drag && !nudge && !resizingNow && (
                  <AnchorPicker
                    anchors={anchors}
                    below={box.top + box.height + 40 < window.innerHeight}
                    onPick={(side) => primary && setAnchor(primary, side)}
                    onFixed={(fixed) => primary && setFixed(primary, fixed)}
                  />
                )}
                {selection[index] && (
                  <BoxLabel
                    box={box}
                    text={markLabel(selection[index])}
                    selected
                    copies={copies[index] ?? 1}
                    mark={selection[index]}
                    onCopies={(all) =>
                      setSelection((current) => current.map((mark, at) => (at === index ? { ...mark, all } : mark)))
                    }
                  />
                )}
              </div>
            ),
        )}
      {editing &&
        !paused &&
        !themeOpen &&
        copyBoxes.map((box, index) => <div key={"copy" + index} className="duet-box is-selected is-copy" style={boxStyle(box)} />)}
      {pointedBox && <div className="duet-box is-pointed" style={boxStyle(pointedBox)} />}
      {editing && !paused && fileDrop?.box && (
        <div className={"duet-box is-file-drop" + (fileDrop.problem ? " is-refused" : "")} style={boxStyle(fileDrop.box)}>
          <span className="duet-file-drop-label">{fileDrop.problem ? "Can't replace this one" : "Drop to replace this image"}</span>
        </div>
      )}
      {editing && !paused && pending && slow && (
        <span className="duet-updating" role="status" style={updatingStyle(shownBoxes.at(-1))}>
          Updating…
        </span>
      )}
      {drag?.target && <div className={`duet-drop is-${drag.target.placement}${drag.target.horizontal ? " is-horizontal" : ""}`} style={dropStyle(drag.target)} />}
      {nudge && (
        <div className="duet-drag-label" style={{ left: nudge.x + 14, top: nudge.y + 14 }}>
          {nudge.text}
        </div>
      )}
      {drag && (
        <div className="duet-drag-label" style={{ left: drag.x + 14, top: drag.y + 14 }}>
          {drag.target ? `${drag.target.placement === "inside" ? "Into" : drag.target.placement === "before" ? "Before" : "After"} this` : `Moving ${drag.label}`}
        </div>
      )}

      <Chrome editing={editing}>
      {editing && !paused && fileDrop && (fileDrop.problem || !fileDrop.box) && (
        <p className="duet-notice duet-file-drop-hint" role="status">
          {fileDrop.problem}
        </p>
      )}
      {sizeBox && (
        <SizeBox key={sizeBox.mark.documentId + ":" + sizeBox.mark.from} box={sizeBox} onApply={applySizeBox} onClose={() => setSizeBox(undefined)} />
      )}
      {paused && (
        <div className="duet-stale" role="status">
          <strong>
            {failing[0].path}
            {failing[0].line ? `:${failing[0].line}:${failing[0].column}` : ""}
          </strong>{" "}
          {failing[0].message}
          {failing.length > 1 && <span className="duet-stale-more"> and {failing.length - 1} more</span>}
          <span className="duet-stale-note">
            The page shows the last version that worked. Editing here picks up again once this is fixed.
          </span>
        </div>
      )}

      {editing && !paused && multi && !drag && !themeOpen && (
        <MultiBar
          count={selection.length}
          box={selectionBox && boxToChrome(selectionBox)}
          targets={moveTargets}
          onWrap={wrapSelection}
          onMove={moveSelection}
          onHoverTarget={setPointed}
          onDelete={deleteSelection}
          onClear={() => setSelection([])}
        />
      )}

      {editing && !paused && card && sources[card.documentId] !== undefined && (
        <PropertyCard
          key={`${card.documentId}:${card.from}:${card.name}:${card.adding}`}
          request={card}
          source={sources[card.documentId]}
          file={fileOf(card.documentId)?.path ?? ""}
          box={boxes.at(-1) && boxToChrome(boxes.at(-1)!)}
          point={cardAt}
          components={components}
          currentComponent={currentComponent(card.documentId)}
          config={project?.config}
          pagePaths={pagePaths}
          onDone={(edit) => {
            apply(card.documentId, edit);
            setCard(undefined);
          }}
          onCancel={() => setCard(undefined)}
        />
      )}

      {properties && !paused && (
        <StudioContextMenu
          label="Properties"
          searchable
          x={properties.x}
          y={properties.y}
          items={propertyItems(properties.mark, { x: properties.x, y: properties.y })}
          onClose={() => setTimeout(() => setProperties((open) => (open === properties ? undefined : open)))}
        />
      )}

      {menu && !paused && sources[menu.mark.documentId] !== undefined && (
        <CodeContextMenu
          request={menu.request}
          source={sources[menu.mark.documentId]}
          documentId={menu.mark.documentId}
          components={components}
          currentComponent={currentComponent(menu.mark.documentId)}
          componentSources={componentSources}
          pageSources={pageSources}
          templates={componentStarters.filter((template) => !template.blank)}
          onImportTemplate={() => {
            throw new Error("Add components as files in components/: duet dev doesn't import Studio's library yet.");
          }}
          readOnly={false}
          onPromptAt={promptAt(menu.mark.documentId)}
          onEdit={(edit) => {
            const documentId = menu.mark.documentId;
            const before = sources[documentId];
            const saved = apply(documentId, edit);
            if (saved === undefined || before === undefined) return;
            // An If or For each just added (or wrapped around the widget)
            // starts on a stand-in: its condition or list opens on its card.
            // Imports the save added sit above the edit: past them.
            const started = startedLogic(before, saved, edit.selection.from + saved.length - edit.source.length);
            if (started) openCard({ documentId, from: started.from, to: started.to }, started.property, false, { x: menu.request.x, y: menu.request.y });
          }}
          onError={setError}
          config={project?.config}
          onClose={() => setMenu(undefined)}
          only={menu.only}
          onProperty={(name, adding) => openCard(menu.mark, name, adding, { x: menu.request.x, y: menu.request.y })}
        />
      )}

      {treeOpen && (
        <Tree
          documents={treeDocuments}
          componentNames={Object.keys(componentSources)}
          selected={selection}
          onHover={setPointed}
          onSelect={(mark, add) => {
            if (!editing) setEditing(true);
            select(mark, add);
            elementFor(mark)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
          }}
          onMenu={(mark, x, y, properties) => {
            // A row's widget may draw nothing to point at (an empty Box):
            // its menu is here. The row is selected, as its menu is about it.
            if (!editing) setEditing(true);
            if (card || paused) return;
            if (!selection.some((item) => same(item, mark))) select(mark, false);
            menuFor(mark, x, y, properties);
          }}
          onClose={() => {
            setTreeOpen(false);
            setPointed(undefined);
          }}
        />
      )}

      {themeOpen && project && (
        // A drawer from the right, the window's height: its title and its
        // Apply stay where they are, and only what's between them scrolls.
        <div
          className="duet-drawer-layer"
          onPointerDown={(event) => {
            // A press beside the drawer, not on it, closes it.
            if (event.target === event.currentTarget) setThemeOpen(false);
          }}
        >
          <div className="duet-drawer" role="dialog" aria-modal="true" aria-label="Theme and settings">
            <ConfigDialog
              config={project.config}
              theme="light"
              readOnly={false}
              details={{ name: project.name, description: project.description ?? "" }}
              facts={[
                { label: "Settings file", value: "duet.json" },
                { label: "Pages", value: String(project.pages.length) },
              ]}
              onApply={applyTheme}
              onClose={() => setThemeOpen(false)}
            />
          </div>
        </div>
      )}

      <Launcher
        codeOpen={false}
        claudeOpen={false}
        onToggleCode={openCode}
        onToggleClaude={openClaude}
        devicesOpen={devicesOpen}
        onToggleDevices={IN_DEVICE ? undefined : () => setDevicesOpen((on) => !on)}
        editing={editing}
        status={paused ? "Paused: fix the error above" : multi ? `${selection.length} selected` : undefined}
        treeOpen={treeOpen}
        canAddData={project ? undefined : "Loading the project…"}
        onToggleEditing={() => {
          setEditing((on) => !on);
          setMenu(undefined);
        }}
        onToggleTree={() => setTreeOpen((on) => !on)}
        onOpenTheme={() => setThemeOpen(true)}
        onAddData={addDataList}
        history={editing && !paused ? { canUndo: history.undo.length > 0, canRedo: history.redo.length > 0 } : undefined}
        onUndo={() => travel("undo")}
        onRedo={() => travel("redo")}
      />

      {notice && !error && (
        <p className="duet-notice" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss">
            ×
          </button>
        </p>
      )}
      {error && (
        <p className="duet-error" role="alert">
          {error}
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            ×
          </button>
        </p>
      )}
      </Chrome>
    </div>
  );
}

/**
 * The editor's own pieces (the launcher, menus, cards, panels, notices): in
 * a Devices frame, drawn in the window around it, at their full size, rather
 * than on the device's screen (host/portal.ts); else here, with the rest.
 */
function Chrome({ editing, children }: { editing: boolean; children: ReactNode }) {
  const root = chromeRoot();
  useEffect(() => {
    root?.toggleAttribute("data-editing", editing);
  }, [root, editing]);
  return root ? createPortal(children, root) : <>{children}</>;
}

/**
 * The widget to keep selected after an edit. An edit's selection is where
 * Studio's editor puts the cursor (often an argument inside the widget), so
 * the widget is found again: the one starting where the selected one did
 * (an argument changed inside it), else the innermost one around the cursor
 * (a widget added, wrapped or replaced), else none.
 */
function reselect(documentId: string, edit: SourceEdit, current: Mark | undefined): Mark | undefined {
  try {
    const root = parseSource(edit.source).root;
    if (!root) return undefined;
    const calls = callLocations(root).map(({ node }) => node);
    if (current?.documentId === documentId) {
      const kept = calls.find((node) => node.from === current.from);
      if (kept) return { documentId, from: kept.from, to: kept.to };
    }
    const around = calls
      .filter((node) => node.from <= edit.selection.from && edit.selection.to <= node.to)
      .sort((a, b) => a.to - a.from - (b.to - b.from))[0];
    return around ? { documentId, from: around.from, to: around.to } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * An If or For each on the value it starts with (Add widget → Logic, Wrap
 * with → Logic): If(condition: true…), ForEach(items: []…) or its three
 * sample values: one that wasn't in the file before the edit (compared as
 * written, spacing aside, since a save can reformat the file), else, of
 * several, the one nearest where the edit left the cursor; with the
 * property to set.
 */
function startedLogic(before: string, after: string, near: number): { from: number; to: number; property: "condition" | "items" } | undefined {
  const starts = (source: string): { from: number; to: number; property: "condition" | "items"; text: string }[] => {
    try {
      const root = parseSource(source).root;
      if (!root) return [];
      return callLocations(root).flatMap(({ node }) => {
        const property = node.name === "If" ? "condition" : node.name === "ForEach" ? "items" : undefined;
        const arg = property && node.args[property];
        if (!property || !arg) return [];
        const text = source.slice(arg.from, arg.to).replace(/\s+/g, "");
        const stub = property === "condition" ? text === "true" : text === "[]" || text === '["First","Second","Third"]';
        const written = source.slice(node.from, node.to).replace(/\s+/g, "").replace(/,(?=[)\]])/g, "");
        return stub ? [{ from: node.from, to: node.to, property: property as "condition" | "items", text: written }] : [];
      });
    } catch {
      return [];
    }
  };
  // Only an edit that added one (Add widget or Wrap with): a delete or a
  // change inside one leaves as many or fewer, though one may read
  // differently now.
  const earlierStarts = starts(before);
  if (starts(after).length <= earlierStarts.length) return undefined;
  // The ones already there, each matched once.
  const earlier = earlierStarts.map((item) => item.text);
  const added = starts(after).filter((item) => {
    const index = earlier.indexOf(item.text);
    if (index < 0) return true;
    earlier.splice(index, 1);
    return false;
  });
  if (!added.length) return undefined;
  const distance = (node: { from: number; to: number }) => (near >= node.from && near <= node.to ? 0 : Math.min(Math.abs(near - node.from), Math.abs(near - node.to)));
  const found = added.sort((a, b) => distance(a) - distance(b))[0];
  return { from: found.from, to: found.to, property: found.property };
}

/**
 * Where "Updating…" sits: on the edited widget's top edge (just inside it
 * when that edge is at the top of the window), else at the top of the window.
 */
function updatingStyle(box: Box | undefined) {
  if (!box) return { top: 12, left: "50%", transform: "translateX(-50%)" };
  const top = box.top > 30 ? box.top - 26 : Math.max(4, box.top + 4);
  return { top, left: Math.max(4, Math.min(box.left, window.innerWidth - 110)) };
}

function boxStyle(box: Box) {
  return { top: box.top - 2, left: box.left - 2, width: box.width + 4, height: box.height + 4 };
}

function sameMark(a: Mark, b: Mark) {
  return a.documentId === b.documentId && a.from === b.from && a.to === b.to;
}

/**
 * An outline's label: what the widget is, above it, or inside its top when
 * the page's top is in the way. A widget drawn more than once (a list's
 * item) says which copy is picked, and offers all of them, or just this one.
 */
function BoxLabel({
  box,
  text,
  selected,
  copies = 1,
  mark,
  onCopies,
}: {
  box: Box;
  text: string;
  selected?: boolean;
  copies?: number;
  mark?: Mark;
  onCopies?: (all: boolean) => void;
}) {
  const inside = box.top < 22;
  const several = selected && copies > 1 && mark && onCopies;
  return (
    <span className={"duet-box-label" + (selected ? " is-selected" : "") + (inside ? " is-inside" : "") + (several ? " has-copies" : "")}>
      <span aria-hidden="true">{text}</span>
      {several && (
        <>
          <span className="duet-box-copies" aria-hidden="true">
            {mark.all ? `all ${copies}` : `${(mark.instance ?? 0) + 1} of ${copies}`}
          </span>
          <button
            type="button"
            className="duet-box-copies-toggle"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onCopies(!mark.all);
            }}
            title={mark.all ? "Outline only the one you picked" : "Outline every copy of this list's item"}
          >
            {mark.all ? "Just this one" : `All ${copies}`}
          </button>
        </>
      )}
    </span>
  );
}

/**
 * A selected Positioned's sides: Left or Right, Top or Bottom. The lit ones
 * are written; picking the other holds it by that side instead, where it is.
 * Both lit: stretched between them, and picking one holds it by that one.
 */
function AnchorPicker({
  anchors,
  below,
  onPick,
  onFixed,
}: {
  anchors: Anchors;
  below: boolean;
  onPick: (side: Side) => void;
  onFixed: (fixed: boolean) => void;
}) {
  const frame = anchors.fixed === true ? "window" : "Stack";
  const button = (side: Side, label: string, axis: "x" | "y") => {
    const held = anchors[axis];
    const on = held === side || held === "both";
    const title =
      held === side
        ? `Held by its ${side}: it keeps its distance from the ${frame}'s ${side}`
        : held === "both"
          ? `Stretched between both sides: hold it by its ${side} only`
          : `Hold it by its ${side} instead: its distance from the ${frame}'s ${side}, where it is now`;
    return (
      <button
        type="button"
        className={"duet-anchor" + (on ? " is-on" : "")}
        aria-pressed={on}
        title={title}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onPick(side);
        }}
      >
        {label}
      </button>
    );
  };
  return (
    <span className={"duet-anchors" + (below ? "" : " is-inside")} role="group" aria-label="Which sides it's held to">
      <span className="duet-anchors-pair">
        {button("left", "Left", "x")}
        {button("right", "Right", "x")}
      </span>
      <span className="duet-anchors-pair">
        {button("top", "Top", "y")}
        {button("bottom", "Bottom", "y")}
      </span>
      <span className="duet-anchors-pair">
        <button
          type="button"
          className={"duet-anchor" + (anchors.fixed === true ? " is-on" : "")}
          aria-pressed={anchors.fixed === true}
          disabled={anchors.fixed === "worked out"}
          title={
            anchors.fixed === "worked out"
              ? "Whether it's pinned is worked out (its fixed is an expression): change that in its properties"
              : anchors.fixed
                ? "Pinned to the window: it stays put as the page scrolls. Click to put it back in its Stack"
                : "Pin it to the window (fixed): it stays put as the page scrolls, above the page"
          }
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onFixed(anchors.fixed !== true);
          }}
        >
          Window
        </button>
      </span>
    </span>
  );
}

/** Where a dragged widget would land: a line on the target's edge, or around it for inside. */
function dropStyle(target: NonNullable<Drag["target"]>) {
  const { box, placement, horizontal } = target;
  if (placement === "inside") return boxStyle(box);
  if (horizontal) return { top: box.top, height: box.height, left: (placement === "before" ? box.left : box.left + box.width) - 2, width: 4 };
  return { left: box.left, width: box.width, top: (placement === "before" ? box.top : box.top + box.height) - 2, height: 4 };
}

/**
 * The selected widget's resize handles: its right edge (width), its bottom
 * edge (height) and its corner (both), each only when it can be sized that
 * way. Each says, as its tooltip, what it sets and where.
 */
function ResizeHandles({
  sizer,
  active,
  onStart,
  onType,
}: {
  sizer: Sizer;
  active: boolean;
  onStart: (event: React.PointerEvent, edges: { x: boolean; y: boolean }) => void;
  onType: (event: React.MouseEvent) => void;
}) {
  const where =
    (sizer.kind === "wrap" ? " (it takes no size of its own: it goes in a SizedBox)" : sizer.kind === "parent" ? " (on the SizedBox or Positioned around it)" : "") +
    ". Double-click to type it.";
  return (
    <span className={"duet-resize-handles" + (active ? " is-active" : "")} onDoubleClick={onType}>
      {sizer.width && <span className="duet-resize is-x" title={"Drag to set its width" + where} onPointerDown={(event) => onStart(event, { x: true, y: false })} />}
      {sizer.height && <span className="duet-resize is-y" title={"Drag to set its height" + where} onPointerDown={(event) => onStart(event, { x: false, y: true })} />}
      {sizer.width && sizer.height && (
        <span className="duet-resize is-xy" title={"Drag to set its width and height" + where} onPointerDown={(event) => onStart(event, { x: true, y: true })} />
      )}
    </span>
  );
}

/**
 * Typing a widget's size: its width and height in pixels. Enter applies,
 * Esc or a click away closes it.
 */
function SizeBox({ box, onApply, onClose }: { box: SizeBoxState; onApply: (values: { width: string; height: string }) => void; onClose: () => void }) {
  const [width, setWidth] = useState(box.width);
  const [height, setHeight] = useState(box.height);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    first.current?.select();
  }, []);
  const where = box.sizer.kind === "wrap" ? "It takes no size of its own: it goes in a new SizedBox. " : box.sizer.kind === "parent" ? "Set on the SizedBox or Positioned around it. " : "";
  const left = Math.max(8, Math.min(box.x + 12, portalWindow().innerWidth - 220));
  const top = Math.max(8, Math.min(box.y + 12, portalWindow().innerHeight - 150));
  return (
    <form
      className="duet-size-box"
      style={{ left, top }}
      onSubmit={(event) => {
        event.preventDefault();
        onApply({ width, height });
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          onApply({ width, height });
        } else if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      {box.sizer.width && (
        <label>
          <span>Width</span>
          <input ref={first} inputMode="decimal" value={width} placeholder={String(box.drawn.width)} onChange={(event) => setWidth(event.target.value)} />
        </label>
      )}
      {box.sizer.height && (
        <label>
          <span>Height</span>
          <input
            ref={box.sizer.width ? undefined : first}
            inputMode="decimal"
            value={height}
            placeholder={String(box.drawn.height)}
            onChange={(event) => setHeight(event.target.value)}
          />
        </label>
      )}
      <small>{where}Enter to apply, Esc to close.</small>
    </form>
  );
}
