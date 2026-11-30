// The project's code, in Studio's code editor (synced: highlighting,
// completion, hover help and the language service's checks), docked beside
// the page. A file saves on Ctrl+S (or Save); one changed on disk (by
// another editor, or Claude) comes in as it is, unless it has unsaved edits
// here, which say so.
import { portalWindow, bothWindows } from "../host/portal";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CdslEditor } from "../studio/console/components/studio/cdsl-editor/CdslEditor";
import type { ReferenceEntry } from "../studio/lib/studio/registry";
import type { SourceRange } from "../studio/components/studio/CdslEditor";
import { importScope } from "../studio/lib/studio/pageData";
import { readPageFields } from "../studio/lib/studio/pageSource";
import { storage } from "../studio/platform";
import { Conflict, saveSource, type ProjectState } from "../host/channel";

const WIDTH_KEY = "code-panel-width";
const COMPONENT_PREFIX = "component:";

export function CodePanel({
  project,
  components,
  documentId,
  reveal,
  onDocument,
  onCursor,
  onClose,
}: {
  project: ProjectState;
  components: ReadonlyMap<string, ReferenceEntry>;
  /** The file open: a page's id, component:Name, or lib. */
  documentId: string;
  /** Where to bring into view (a selected widget's source). */
  reveal?: SourceRange;
  onDocument: (documentId: string) => void;
  /** Where the cursor is, for Claude's focus note. */
  onCursor: (where: { path: string; line: number }) => void;
  onClose: () => void;
}) {
  const file = project.files.find((candidate) => candidate.documentId === documentId) ?? project.files[0];
  const [text, setText] = useState(file?.source ?? "");
  // What the edits here were made on: the file as it was on disk.
  const [base, setBase] = useState(file?.source ?? "");
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string }>();
  const [formatRequest, setFormatRequest] = useState(0);
  const [width, setWidth] = useState(() => Number(storage.get(WIDTH_KEY)) || Math.round(portalWindow().innerWidth * 0.42));
  const dirty = text !== base;
  const disk = file?.source ?? "";
  const changedOnDisk = disk !== base;

  // Another file opened: its text, as it is on disk.
  const opened = useRef(file?.documentId);
  useEffect(() => {
    if (opened.current === file?.documentId) return;
    opened.current = file?.documentId;
    setText(disk);
    setBase(disk);
    setStatus(undefined);
  }, [file?.documentId, disk]);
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

  const resize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const start = width;
    const move = (e: PointerEvent) => setWidth(Math.max(320, Math.min(portalWindow().innerWidth - 120, start + startX - e.clientX)));
    const up = () => {
      bothWindows.removeEventListener("pointermove", move);
      bothWindows.removeEventListener("pointerup", up);
      setWidth((current) => {
        storage.set(WIDTH_KEY, String(current));
        return current;
      });
    };
    bothWindows.addEventListener("pointermove", move);
    bothWindows.addEventListener("pointerup", up);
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
      <div className="duet-code-resize" onPointerDown={resize} role="separator" aria-orientation="vertical" aria-label="Resize the code panel" />
      <header className="duet-code-head">
        <select
          className="duet-code-file"
          aria-label="File"
          value={file.documentId}
          onChange={(event) => {
            if (dirty && !window.confirm(`${file.path} has unsaved edits. Leave them?`)) return;
            onDocument(event.target.value);
          }}
        >
          {project.files.map((candidate) => (
            <option key={candidate.documentId} value={candidate.documentId}>
              {candidate.path}
            </option>
          ))}
        </select>
        {dirty && <span className="duet-code-dirty" title="Unsaved edits" aria-label="Unsaved edits" />}
        <span className="duet-code-spacer" />
        <button type="button" className="duet-code-button" onClick={() => setFormatRequest((n) => n + 1)} title="Format (Shift+Alt+F)">
          Format
        </button>
        <button type="button" className="duet-code-button is-primary" disabled={!dirty} onClick={() => void save()} title="Save (Ctrl+S)">
          Save
        </button>
        <button type="button" className="duet-code-close" onClick={onClose} aria-label="Close the code panel" title="Close">
          ×
        </button>
      </header>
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
      <div className="duet-code-editor studio-code-editor">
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
          theme="light"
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
      </div>
      <footer className="duet-code-foot">
        <span>
          {problems.length ? `${problems.length} ${problems.length === 1 ? "error" : "errors"}` : "No errors"}
          {problems[0] ? `: ${problems[0].message}` : ""}
        </span>
        <span className="duet-code-spacer" />
        {status && <span className={status.tone === "error" ? "duet-code-error" : "duet-code-ok"}>{status.text}</span>}
        <span>
          Ln {cursor.line}, Col {cursor.column}
        </span>
      </footer>
    </aside>
  );
}
