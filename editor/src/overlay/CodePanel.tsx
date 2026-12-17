// The project's code, in Studio's code editor (synced: highlighting,
// completion, hover help and the language service's checks), docked beside
// the page. A file saves on Ctrl+S (or Save); one changed on disk (by
// another editor, or Claude) comes in as it is, unless it has unsaved edits
// here, which say so. Several files open as tabs (App keeps which, and
// remembers them); a tab's unsaved edits stay with it while another is shown.
// No header: + after the tabs opens a file, the bar at the bottom formats,
// wraps and saves, and × beside the resize handle closes it.
import { MdAdd, MdClose, MdFormatAlignLeft, MdOutlineDescription, MdSave, MdSearch, MdWrapText } from "react-icons/md";
import { createPortal } from "react-dom";
import { portalRoot } from "../host/portal";
import { CustomCode } from "./CustomCode";
import { useEditorTheme } from "./theme";
import { portalWindow } from "../host/portal";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { CdslEditor } from "../studio/console/components/studio/cdsl-editor/CdslEditor";
import type { ReferenceEntry } from "../studio/lib/studio/registry";
import type { SourceRange } from "../studio/components/studio/CdslEditor";
import { importScope } from "../studio/lib/studio/pageData";
import { readPageFields } from "../studio/lib/studio/pageSource";
import { storage } from "../studio/platform";
import { Conflict, saveSource, type ProjectState } from "../host/channel";

const WIDTH_KEY = "code-panel-width";
const WRAP_KEY = "code-panel-wrap";
const COMPONENT_PREFIX = "component:";

export function CodePanel({
  project,
  components,
  documentId,
  tabs,
  reveal,
  onDocument,
  onCloseTab,
  onCursor,
  onClose,
}: {
  project: ProjectState;
  components: ReadonlyMap<string, ReferenceEntry>;
  /** The file open: a page's id, component:Name, or lib. */
  documentId: string;
  /** The files open, as tabs, in order (documentId among them). */
  tabs: string[];
  /** Where to bring into view (a selected widget's source). */
  reveal?: SourceRange;
  onDocument: (documentId: string) => void;
  /** A tab closed (its edits, if any, dropped: asked first). */
  onCloseTab: (documentId: string) => void;
  /** Where the cursor is, for Claude's focus note. */
  onCursor: (where: { path: string; line: number }) => void;
  onClose: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const file = project.files.find((candidate) => candidate.documentId === documentId) ?? project.files[0];
  const [text, setText] = useState(file?.source ?? "");
  // What the edits here were made on: the file as it was on disk.
  const [base, setBase] = useState(file?.source ?? "");
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string }>();
  const [formatRequest, setFormatRequest] = useState(0);
  const [width, setWidth] = useState(() => Number(storage.get(WIDTH_KEY)) || Math.round(portalWindow().innerWidth * 0.42));
  // How wide it is, for what makes room beside it (Devices moves a phone to its left).
  useEffect(() => {
    const root = portalWindow().document.documentElement;
    root.style.setProperty("--duet-code-width", width + "px");
    return () => {
      root.style.removeProperty("--duet-code-width");
    };
  }, [width]);
  // Long lines wrap at the panel's width (on unless turned off), kept from one visit to the next.
  const [wrap, setWrap] = useState(() => storage.get(WRAP_KEY) !== "off");
  const { theme } = useEditorTheme();
  useEffect(() => storage.set(WRAP_KEY, wrap ? "on" : "off"), [wrap]);
  const dirty = text !== base;
  const disk = file?.source ?? "";
  const changedOnDisk = disk !== base;

  // Each tab's edits while another is shown: its text, and what it was made on.
  const drafts = useRef(new Map<string, { text: string; base: string }>());
  const live = useRef({ text, base });
  live.current = { text, base };
  // Another tab shown: this one's edits kept, that one's back (or it as it is on disk).
  const opened = useRef(file?.documentId);
  useEffect(() => {
    if (opened.current === file?.documentId) return;
    const left = opened.current;
    if (left && live.current.text !== live.current.base) drafts.current.set(left, live.current);
    else if (left) drafts.current.delete(left);
    opened.current = file?.documentId;
    const kept = file && drafts.current.get(file.documentId);
    setText(kept ? kept.text : disk);
    setBase(kept ? kept.base : disk);
    setStatus(undefined);
  }, [file?.documentId, disk]);
  // Where each file was scrolled to, kept for the project (in this browser):
  // a tab shown again, or the code opened again, is where it was left. Unless
  // it opened to show something (a selected widget: reveal), which wins.
  const editorBox = useRef<HTMLDivElement>(null);
  const scrollKey = `duet-editor:code-scroll:${project.name}`;
  const scrolls = useRef<Record<string, number> | undefined>(undefined);
  if (!scrolls.current) {
    try {
      scrolls.current = JSON.parse(localStorage.getItem(scrollKey) ?? "{}") as Record<string, number>;
    } catch {
      scrolls.current = {};
    }
  }
  const revealing = useRef(reveal);
  revealing.current = reveal;
  useEffect(() => {
    const box = editorBox.current;
    const id = file?.documentId;
    if (!box || !id) return;
    let scroller: HTMLElement | null = null;
    let frame = 0;
    let saving: ReturnType<typeof setTimeout> | undefined;
    const target = revealing.current ? 0 : (scrolls.current?.[id] ?? 0);
    const onScroll = () => {
      if (!scroller) return;
      scrolls.current = { ...scrolls.current, [id]: Math.round(scroller.scrollTop) };
      clearTimeout(saving);
      saving = setTimeout(() => {
        try {
          localStorage.setItem(scrollKey, JSON.stringify(scrolls.current));
        } catch {
          /* not kept */
        }
      }, 300);
    };
    // The editor is drawn over a few frames: asked until it's there and tall enough to be scrolled.
    let tries = 0;
    const restore = () => {
      scroller ??= box.querySelector<HTMLElement>(".cm-scroller");
      if (scroller && target) scroller.scrollTop = target;
      const there = scroller && (!target || Math.abs(scroller.scrollTop - target) < 2);
      if (!there && tries++ < 40) {
        frame = requestAnimationFrame(restore);
        return;
      }
      scroller?.addEventListener("scroll", onScroll, { passive: true });
    };
    restore();
    return () => {
      cancelAnimationFrame(frame);
      scroller?.removeEventListener("scroll", onScroll);
      if (saving) {
        clearTimeout(saving);
        try {
          localStorage.setItem(scrollKey, JSON.stringify(scrolls.current));
        } catch {
          /* not kept */
        }
      }
    };
  }, [file?.documentId, scrollKey]);
  const unsaved = (id: string) => (id === file?.documentId ? text !== base : drafts.current.has(id));
  const closeTab = (id: string) => {
    const path = project.files.find((candidate) => candidate.documentId === id)?.path ?? id;
    if (unsaved(id) && !window.confirm(`${path} has unsaved edits. Close it and lose them?`)) return;
    drafts.current.delete(id);
    onCloseTab(id);
  };
  // Changed on disk: taken in, unless there are edits here.
  useEffect(() => {
    if (changedOnDisk && !dirty) {
      setText(disk);
      setBase(disk);
    }
  }, [disk, changedOnDisk, dirty]);

  const save = async () => {
    if (!file || !dirty) return;
    try {
      await saveSource(file.documentId, text, base);
      setBase(text);
      setStatus({ tone: "ok", text: "Saved" });
    } catch (problem) {
      setStatus({
        tone: "error",
        text: problem instanceof Conflict ? "It changed on disk since: reload it, or copy your edits first." : problem instanceof Error ? problem.message : "It couldn't be saved.",
      });
    }
  };
  const latestSave = useRef(save);
  latestSave.current = save;

  const componentName = file?.documentId.startsWith(COMPONENT_PREFIX) ? file.documentId.slice(COMPONENT_PREFIX.length) : undefined;
  const isPage = !!project.pages.some((page) => page.id === file?.documentId);
  const dataScope = useMemo(() => (isPage ? importScope(readPageFields(text).data) : undefined), [isPage, text]);
  const problems = (project.diagnostics[file?.documentId ?? ""] ?? []).filter((d) => d.severity === "error");

  // Its left edge resizes it. The handle captures the pointer, so the drag
  // keeps going over the page (and the device frame's own window) beneath.
  const resizing = useRef<{ x: number; width: number }>();
  const resize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizing.current = { x: event.clientX, width };
  };
  const resizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = resizing.current;
    if (!start) return;
    setWidth(Math.max(320, Math.min(portalWindow().innerWidth - 120, start.width + start.x - event.clientX)));
  };
  const resizeEnd = () => {
    if (!resizing.current) return;
    resizing.current = undefined;
    setWidth((current) => {
      storage.set(WIDTH_KEY, String(current));
      return current;
    });
  };
  const resetWidth = () => {
    const usual = Math.round(portalWindow().innerWidth * 0.42);
    storage.set(WIDTH_KEY, "");
    setWidth(usual);
  };

  if (!file) return null;
  return (
    <aside
      className="duet-code-panel"
      style={{ width }}
      aria-label="Code"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void latestSave.current();
        }
        // Keys typed here are the editor's, not the page's shortcuts.
        event.stopPropagation();
      }}
    >
      <div
        className="duet-code-resize"
        onPointerDown={resize}
        onPointerMove={resizeMove}
        onPointerUp={resizeEnd}
        onPointerCancel={resizeEnd}
        onDoubleClick={resetWidth}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the code panel"
        title="Drag to resize · double-click for its usual width"
      />
      <button type="button" className="duet-code-panel-close" onClick={onClose} aria-label="Close the code panel" title="Close">
        <MdClose aria-hidden="true" />
      </button>
      <div className="duet-code-tabs" role="tablist" aria-label="Open files">
        {tabs
          .map((id) => project.files.find((candidate) => candidate.documentId === id))
          .filter((tab) => tab !== undefined)
          .map((tab) => {
            const name = tab.path.slice(tab.path.lastIndexOf("/") + 1);
            const selected = tab.documentId === file.documentId;
            return (
              <div
                key={tab.documentId}
                className={"duet-code-tab" + (selected ? " is-active" : "")}
                title={tab.path}
                onAuxClick={(event) => {
                  if (event.button === 1) closeTab(tab.documentId);
                }}
              >
                <button type="button" role="tab" aria-selected={selected} onClick={() => onDocument(tab.documentId)}>
                  {name}
                  {unsaved(tab.documentId) && <span className="duet-code-dirty" aria-label="Unsaved edits" />}
                </button>
                <button type="button" className="duet-code-tab-close" aria-label={`Close ${tab.path}`} title="Close (middle-click)" onClick={() => closeTab(tab.documentId)}>
                  ×
                </button>
              </div>
            );
          })}
        <button type="button" className="duet-code-tab-add" aria-label="Open a file" title="Open a file" onClick={() => setPicking(true)}>
          <MdAdd aria-hidden="true" />
        </button>
      </div>
      {picking && (
        <FileSwitcher
          files={project.files}
          current={file.documentId}
          onOpen={(id) => {
            setPicking(false);
            onDocument(id);
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {changedOnDisk && dirty && (
        <p className="duet-code-conflict" role="alert">
          {file.path} changed on disk.{" "}
          <button
            type="button"
            onClick={() => {
              setText(disk);
              setBase(disk);
              setStatus(undefined);
            }}
          >
            Take it, dropping your edits
          </button>
        </p>
      )}
      <div className="duet-code-editor studio-code-editor" ref={editorBox}>
        {file.language ? (
          <CustomCode
            key={file.documentId}
            value={text}
            language={file.language}
            theme={theme}
            wrap={wrap}
            onChange={(source) => {
              setText(source);
              setStatus(undefined);
            }}
            onCursor={(position) => {
              setCursor(position);
              onCursor({ path: file.path, line: position.line });
            }}
          />
        ) : (
        <CdslEditor
          key={file.documentId}
          value={text}
          onChange={(source) => {
            setText(source);
            setStatus(undefined);
          }}
          onCursor={(position) => {
            setCursor(position);
            onCursor({ path: file.path, line: position.line });
          }}
          onLimit={() => setStatus({ tone: "error", text: "A file is at most 64 KB." })}
          readOnly={false}
          theme={theme}
          wrap={wrap}
          typesFile={file.documentId === "types"}
          reveal={reveal}
          formatRequest={formatRequest}
          onEditHandled={() => {}}
          onFormatError={(message) => setStatus({ tone: "error", text: message })}
          components={components}
          componentName={componentName}
          dataScope={dataScope}
          onOpenComponent={(name) => {
            const target = COMPONENT_PREFIX + name;
            if (project.files.some((candidate) => candidate.documentId === target)) onDocument(target);
          }}
        />
        )}
      </div>
      <footer className="duet-code-foot">
        <span>
          {file.language
            ? file.language === "tsx"
              ? "React, for the website: the site's build checks it"
              : "Flutter, for the apps: flutter analyze checks it"
            : problems.length
              ? `${problems.length} ${problems.length === 1 ? "error" : "errors"}`
              : "No errors"}
          {!file.language && problems[0] ? `: ${problems[0].message}` : ""}
        </span>
        <span className="duet-code-spacer" />
        {status && <span className={status.tone === "error" ? "duet-code-error" : "duet-code-ok"}>{status.text}</span>}
        <span>
          Ln {cursor.line}, Col {cursor.column}
        </span>
        {!file.language && (
          <button type="button" className="duet-code-icon" onClick={() => setFormatRequest((n) => n + 1)} aria-label="Format" title="Format (Shift+Alt+F)">
            <MdFormatAlignLeft aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className={"duet-code-icon" + (wrap ? " is-on" : "")}
          aria-pressed={wrap}
          aria-label="Word wrap"
          title={wrap ? "Word wrap is on: long lines wrap at the panel's width" : "Word wrap is off: long lines scroll sideways"}
          onClick={() => setWrap((on) => !on)}
        >
          <MdWrapText aria-hidden="true" />
        </button>
        <button type="button" className={"duet-code-icon" + (dirty ? " is-dirty" : "")} disabled={!dirty} onClick={() => void save()} aria-label="Save" title="Save (Ctrl+S)">
          <MdSave aria-hidden="true" />
        </button>
      </footer>
    </aside>
  );
}

/** The project's files, to search and open in a tab: pages first. */
function FileSwitcher({
  files,
  current,
  onOpen,
  onClose,
}: {
  files: ProjectState["files"];
  current: string;
  onOpen: (documentId: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const needle = query.trim().toLowerCase();
  const rank = (path: string) => (path.startsWith("pages/") ? 0 : path.startsWith("components/") ? 1 : 2);
  const shown = files
    .filter((each) => !needle || each.path.toLowerCase().includes(needle))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const keyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(1, shown.length));
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault();
      onOpen(shown[active].documentId);
    }
  };
  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages" role="dialog" aria-modal="true" aria-label="Open a file" onKeyDown={keyDown}>
        <header className="duet-pages-head">
          <MdSearch aria-hidden="true" />
          <input
            autoFocus
            aria-label="Search files"
            placeholder="Open a file…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
          />
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        <ul className="duet-pages-list" ref={list} role="listbox" aria-label="Files">
          {shown.length === 0 && <li className="duet-pages-empty">No file matches</li>}
          {shown.map((each, index) => (
            <li key={each.documentId} role="presentation">
              <div
                role="option"
                aria-selected={index === active}
                data-index={index}
                className={"duet-pages-item" + (index === active ? " is-active" : "") + (each.documentId === current ? " is-current" : "")}
                onMouseEnter={() => setActive(index)}
                onClick={() => onOpen(each.documentId)}
              >
                <MdOutlineDescription aria-hidden="true" />
                <span className="duet-pages-name">{each.path.slice(each.path.lastIndexOf("/") + 1)}</span>
                {each.documentId === current && <span className="duet-pages-badge">Open</span>}
                <small>{each.path}</small>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    portalRoot(),
  );
}
