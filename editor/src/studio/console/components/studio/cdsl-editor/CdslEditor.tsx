// Synced from Duet Studio (studio/src/console/components/studio/cdsl-editor/CdslEditor.tsx). Edit it there, then npm run sync.
import { portalRoot } from "../../../../../host/portal";
import { foldAll, unfoldAll, foldGutter, foldKeymap, unfoldEffect, foldedRanges } from "@codemirror/language";
import { referenceAt } from "../../../../lib/studio/editorReference";
import { Prec } from "@codemirror/state";
import { keymap, tooltips, closeHoverTooltips } from "@codemirror/view";
import { undoDepth, redoDepth, isolateHistory, undo, redo } from "@codemirror/commands";
import { formatSource, formattedPosition } from "../../../../lib/studio/formatter";
import type { SourceEditRequest } from "../../../../lib/studio/sourceMoves";
import { indentWithTab } from "@codemirror/commands";
import { completionStatus, acceptCompletion } from "@codemirror/autocomplete";
import { editorNonce } from "../../../../lib/studio/editorNonce";
import CodeMirror from "@uiw/react-codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useRef, useEffect, useCallback, useMemo } from "react";
import type { ReferenceEntry } from "../../../../lib/studio/registry";
import { cdslExtensions, projectComponentRegistry, editingComponentName, editingTypesFile, pageDataScope } from "../../../../lib/studio/editorLanguage";
import { sourceBytes, MAX_SOURCE_BYTES } from "../../../../lib/studio/types";
import type { CodeMenuRequest } from "../../../../components/studio/CodeContextMenu";
import type { SourceRange, CodeCommand } from "../../../../components/studio/CdslEditor";
import { minimalChange } from "../../../functions/studio/cdsl-editor/index";
import { sourceHighlight, highlightSource } from "../../../constants/studio/cdsl-editor/index";

const NO_DATA: Record<string, string> = {};

export function CdslEditor({
  value,
  onChange,
  onCursor,
  onLimit,
  readOnly,
  theme,
  reveal,
  highlight,
  formatRequest = 0,
  editRequest,
  historyRequest,
  onEditHandled,
  onFormatError,
  components,
  componentName,
  dataScope,
  onOpenComponent,
  onHistory,
  onContextMenu,
  zoom = 1,
  wrap = false,
  typesFile = false,
  command,
}: {
  value: string;
  onChange: (source: string) => void;
  onCursor: (
    position: { line: number; column: number },
    userSelected?: boolean,
  ) => void;
  onLimit: () => void;
  readOnly: boolean;
  theme: "light" | "dark";
  reveal?: SourceRange;
  highlight?: { from: number; to: number };
  formatRequest?: number;
  editRequest?: SourceEditRequest;
  onEditHandled: (nonce: number) => void;
  /** Undo or redo from outside (the Visual editor), in this editor's history. */
  historyRequest?: { kind: "undo" | "redo"; nonce: number };
  onFormatError: (message: string) => void;
  components?: ReadonlyMap<string, ReferenceEntry>;
  componentName?: string;
  /** The page's imports, as names its Duet may read (pageData's importScope). */
  dataScope?: Record<string, string>;
  onOpenComponent: (name: string) => void;
  /** How many steps can be undone and redone, whenever that changes. */
  onHistory?: (depth: { undo: number; redo: number }) => void;
  /** Right-click (or the menu key): the code actions menu. Shift+right-click keeps the browser's. */
  onContextMenu?: (request: CodeMenuRequest) => void;
  /** Text size, as a factor of 12px. */
  zoom?: number;
  /** Long lines wrap at the editor's width instead of scrolling sideways. */
  wrap?: boolean;
  /** The file is types.duet: checked as the project's types. */
  typesFile?: boolean;
  command?: CodeCommand;
}) {
  const menuHandler = useRef(onContextMenu);
  menuHandler.current = onContextMenu;
  const reported = useRef("");
  const reportHistory = (state: EditorView["state"]) => {
    const depth = { undo: undoDepth(state), redo: redoDepth(state) };
    const key = depth.undo + ":" + depth.redo;
    if (key === reported.current) return;
    reported.current = key;
    onHistory?.(depth);
  };
  const view = useRef<EditorView>();
  const handledEdit = useRef<number>();
  function applySourceEdit(editor: EditorView) {
    if (!editRequest || handledEdit.current === editRequest.nonce) return;
    handledEdit.current = editRequest.nonce;
    if (
      editor.state.readOnly ||
      editor.state.doc.toString() !== editRequest.before
    ) {
      onFormatError("The source changed. Try the edit again.");
      onEditHandled(editRequest.nonce);
      return;
    }
    editor.dispatch({
      // Only what changed, so the view (and scroll) stays where it was.
      changes: minimalChange(editRequest.before, editRequest.source),
      selection: {
        anchor: editRequest.selection.from,
        head: editRequest.selection.to,
      },
      annotations: isolateHistory.of("full"),
      effects: EditorView.scrollIntoView(editRequest.selection.from, { y: "nearest" }),
    });
    onEditHandled(editRequest.nonce);
  }
  useEffect(() => {
    if (view.current) applySourceEdit(view.current);
  }, [editRequest]);
  const handledCommand = useRef(command?.nonce);
  useEffect(() => {
    const editor = view.current;
    if (!command || !editor || handledCommand.current === command.nonce) return;
    handledCommand.current = command.nonce;
    if (command.kind === "foldAll") foldAll(editor);
    else if (command.kind === "unfoldAll") unfoldAll(editor);
    else editor.dispatch({ effects: EditorView.scrollIntoView(editor.state.selection.main.head, { y: "center" }) });
    editor.focus();
  }, [command]);
  const handledHistory = useRef(historyRequest?.nonce);
  useEffect(() => {
    if (!historyRequest || !view.current || handledHistory.current === historyRequest.nonce) return;
    handledHistory.current = historyRequest.nonce;
    (historyRequest.kind === "undo" ? undo : redo)(view.current);
  }, [historyRequest]);
  const format = useCallback(
    (editor: EditorView) => {
      if (editor.state.readOnly) return false;
      try {
        const before = editor.state.doc.toString(),
          after = formatSource(before);
        onFormatError("");
        if (before !== after) {
          const selection = editor.state.selection.main;
          editor.dispatch({
            changes: minimalChange(before, after),
            selection: {
              anchor: formattedPosition(before, after, selection.anchor),
              head: formattedPosition(before, after, selection.head),
            },
            annotations: isolateHistory.of("full"),
            scrollIntoView: true,
          });
        }
        editor.focus();
      } catch (error) {
        onFormatError(
          error instanceof Error
            ? error.message
            : "Source could not be formatted.",
        );
      }
      return true;
    },
    [onFormatError],
  );
  const handledFormat = useRef(formatRequest);
  useEffect(() => {
    if (handledFormat.current === formatRequest) return;
    handledFormat.current = formatRequest;
    if (view.current) format(view.current);
  }, [formatRequest, format]);
  const extensions = useMemo(
    () => [
      ...cdslExtensions,
      ...editorNonce,
      sourceHighlight,
      foldGutter({
        markerDOM: (open) => {
          const marker = document.createElement("span");
          marker.textContent = open ? "\u25be" : "\u25b8";
          marker.title = open ? "Collapse code block" : "Expand code block";
          return marker;
        },
      }),
      Prec.highest(keymap.of(foldKeymap)),
      tooltips({ parent: portalRoot() }),
      projectComponentRegistry.of(components ?? new Map()),
      editingComponentName.of(componentName),
      editingTypesFile.of(typesFile),
      pageDataScope.of(dataScope ?? NO_DATA),
      Prec.highest(
        keymap.of([
          { key: "Shift-Alt-f", run: format },
          {
            key: "Tab",
            run: (editor) =>
              completionStatus(editor.state) === "active"
                ? acceptCompletion(editor)
                : (indentWithTab.run?.(editor) ?? false),
            shift: indentWithTab.shift,
          },
        ]),
      ),
      Prec.highest(
        EditorView.domEventHandlers({
          contextmenu: (event, editor) => {
            const open = menuHandler.current;
            if (!open || event.shiftKey) return false;
            // From the keyboard there is no pointer: use the cursor.
            const keyboard = event.clientX === 0 && event.clientY === 0;
            const position = keyboard
              ? editor.state.selection.main.head
              : editor.posAtCoords({ x: event.clientX, y: event.clientY });
            if (position === null) return false;
            event.preventDefault();
            let selection = editor.state.selection.main;
            // A click outside the selection moves the cursor there first.
            if (selection.empty || position < selection.from || position > selection.to) {
              editor.dispatch({ selection: { anchor: position }, userEvent: "select.pointer" });
              selection = editor.state.selection.main;
            }
            // The menu, not a hover tooltip over it.
            editor.dispatch({ effects: closeHoverTooltips });
            const coords = keyboard ? editor.coordsAtPos(position) : null;
            const text = () => editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to);
            open({
              x: coords ? coords.left : event.clientX,
              y: coords ? coords.bottom : event.clientY,
              offset: position,
              from: selection.from,
              to: selection.to,
              actions: {
                copy: () => void navigator.clipboard?.writeText(text()).catch(() => undefined),
                cut: () => {
                  if (editor.state.readOnly) return;
                  void navigator.clipboard?.writeText(text()).catch(() => undefined);
                  editor.dispatch(editor.state.replaceSelection(""), { userEvent: "delete.cut" });
                  editor.focus();
                },
                paste: () =>
                  void navigator.clipboard
                    ?.readText()
                    .then((pasted) => {
                      if (editor.state.readOnly) return;
                      editor.dispatch(editor.state.replaceSelection(pasted), { userEvent: "input.paste" });
                      editor.focus();
                    })
                    .catch(() => undefined),
                selectAll: () => {
                  editor.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
                  editor.focus();
                },
              },
            });
            return true;
          },
          mousedown: (event, editor) => {
            if (event.button !== 0 || (!event.ctrlKey && !event.metaKey))
              return false;
            const position = editor.posAtCoords({
              x: event.clientX,
              y: event.clientY,
            });
            if (position === null) return false;
            const reference = referenceAt(
              editor.state.doc.toString(),
              position,
              1,
              components,
              componentName,
            );
            if (!reference || !/^[A-Z]/.test(reference.entry.name))
              return false;
            event.preventDefault();
            onOpenComponent(reference.entry.name);
            return true;
          },
        }),
      ),
      EditorView.contentAttributes.of({
        "aria-label": "Component source editor",
      }),
      EditorState.transactionFilter.of((transaction) => {
        if (
          transaction.docChanged &&
          sourceBytes(transaction.newDoc.toString()) > MAX_SOURCE_BYTES
        ) {
          onLimit();
          return [];
        }
        return transaction;
      }),
      EditorView.theme(
        {
          "&": {
            height: "100%",
            backgroundColor: "var(--color-surface)",
            color: "var(--color-ink)",
          },
          ".cm-scroller": {
            fontFamily: "var(--font-mono)",
            // In the theme, so a new size reconfigures the editor and its lines are measured again.
            fontSize: 12 * zoom + "px",
            lineHeight: "1.85",
          },
          ".cm-content": {
            padding: "18px 0",
            caretColor: "var(--color-accent)",
          },
          ".cm-gutters": {
            backgroundColor: "var(--color-surface)",
            color: "var(--color-steel)",
            border: "none",
          },
          ".cm-lineNumbers .cm-gutterElement": {
            padding: "0 14px 0 12px",
            minWidth: "46px",
          },
          ".cm-foldGutter .cm-gutterElement": {
            padding: "0 5px",
            cursor: "pointer",
          },
          ".cm-foldGutter span": {
            display: "inline-block",
            width: "14px",
            textAlign: "center",
            fontSize: "14px",
          },
          ".cm-foldGutter .cm-gutterElement:hover": {
            color: "var(--color-accent)",
          },
          ".cm-foldPlaceholder": {
            backgroundColor: "var(--color-canvas)",
            color: "var(--color-steel)",
            borderColor: "var(--color-hairline)",
          },
          ".cm-activeLine, .cm-activeLineGutter": {
            backgroundColor:
              "color-mix(in srgb, var(--color-accent) 5%, transparent)",
          },
          "&.cm-focused": { outline: "none" },
          ".cm-selectionBackground": {
            backgroundColor:
              "color-mix(in srgb, var(--color-accent) 20%, transparent) !important",
          },
          ".cm-panels": {
            backgroundColor: "var(--color-canvas)",
            color: "var(--color-ink)",
          },
          ".cm-search input, .cm-search button": {
            color: "var(--color-ink)",
            backgroundColor: "var(--color-surface)",
            borderColor: "var(--color-hairline)",
          },
        },
        { dark: theme === "dark" },
      ),
      ...(wrap ? [EditorView.lineWrapping] : []),
    ],
    [onLimit, theme, format, components, componentName, dataScope, onOpenComponent, zoom, wrap, typesFile],
  );
  function revealSource(editor: EditorView, range: SourceRange) {
    const from = Math.min(range.from, editor.state.doc.length),
      to = Math.min(range.to, editor.state.doc.length);
    const unfold: ReturnType<typeof unfoldEffect.of>[] = [];
    foldedRanges(editor.state).between(
      0,
      editor.state.doc.length,
      (start, end) => {
        if (start <= from && end >= from)
          unfold.push(unfoldEffect.of({ from: start, to: end }));
      },
    );
    editor.dispatch({
      selection: { anchor: from, head: to },
      effects: [...unfold, EditorView.scrollIntoView(from, { y: "center" })],
    });
    if (range.focus !== false) editor.focus();
  }
  useEffect(() => {
    if (reveal && view.current) revealSource(view.current, reveal);
  }, [reveal]);
  useEffect(() => {
    // Source selection can update React during a CodeMirror transaction.
    // Apply its decoration after that transaction has finished.
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled)
        view.current?.dispatch({ effects: highlightSource.of(highlight) });
    });
    return () => {
      cancelled = true;
    };
  }, [highlight?.from, highlight?.to]);
  return (
    <CodeMirror
      className="studio-code-editor"
      value={value}
      onChange={onChange}
      height="100%"
      theme="none"
      readOnly={readOnly}
      editable={!readOnly}
      indentWithTab={false}
      basicSetup={{
        foldGutter: false,
        foldKeymap: false,
        tabSize: 2,
        highlightActiveLine: true,
        highlightActiveLineGutter: true,
      }}
      extensions={extensions}
      onCreateEditor={(editor) => {
        view.current = editor;
        reportHistory(editor.state);
        applySourceEdit(editor);
        if (reveal) revealSource(editor, reveal);
        editor.dispatch({ effects: highlightSource.of(highlight) });
      }}
      onUpdate={(update) => {
        if (update.docChanged || update.transactions.length) reportHistory(update.state);
        if (update.selectionSet || update.docChanged) {
          const position = update.state.selection.main.head,
            line = update.state.doc.lineAt(position);
          onCursor(
            { line: line.number, column: position - line.from + 1 },
            update.transactions.some(
              (transaction) =>
                transaction.isUserEvent("select") || transaction.docChanged,
            ),
          );
        }
      }}
      aria-label="Component source editor"
    />
  );
}

export default CdslEditor;
