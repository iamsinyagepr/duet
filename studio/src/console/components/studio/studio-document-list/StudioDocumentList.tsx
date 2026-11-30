import { useState, useRef, useMemo, type KeyboardEvent } from "react";
import { MdSearch, MdChevronRight, MdPictureInPictureAlt, MdAdd, MdKeyboardDoubleArrowRight } from "react-icons/md";
import type { SwitcherDocument } from "../../../../components/studio/DocumentSwitcher";
import { GROUPS, ICONS } from "../../../constants/studio/studio-document-list/index";
import { marked } from "../../../functions/studio/studio-document-list/index";

/**
 * The project's files where the preview was, while the preview is in its own
 * window (Code view, or a docked preview): on a card like the code's, with a
 * search, sections that fold, and the file that's open marked. One click (or
 * Enter on the highlighted one) opens a file, as the file switcher does.
 */
export function StudioDocumentList({
  documents,
  activeId,
  onOpen,
  onBringBack,
  canAddPage = true,
  onAddPage,
  onCreateComponent,
  bare = false,
  onCollapse,
}: {
  /** Folds the list away (the Code view's file tree). */
  onCollapse?: () => void;
  documents: SwitcherDocument[];
  activeId: string;
  onOpen(document: SwitcherDocument): void;
  /** While the preview is in its own window: brings it back. */
  onBringBack?: () => void;
  canAddPage?: boolean;
  /** New page, New component; undefined where the project can't be changed. */
  onAddPage?: () => void;
  onCreateComponent?: () => void;
  /** Just the files: no title, search or add buttons (the sidebar's, where the switcher above the preview has those). */
  bare?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<Set<string>>(() => new Set(GROUPS.filter((group) => group.folded).map((group) => group.key)));
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const term = query.trim().toLowerCase();

  const groups = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        items: documents.filter(
          (document) =>
            group.kinds.includes(document.kind) &&
            (!term || [document.label, document.id, document.detail ?? ""].some((text) => text.toLowerCase().includes(term))),
        ),
      })).filter((group) => group.items.length > 0),
    [documents, term],
  );
  // What's showing, in order: a search unfolds everything it found.
  const shown = groups.flatMap((group) => (term || !folded.has(group.key) ? group.items : []));
  const total = documents.length;

  function keys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(0, Math.min(shown.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      list.current?.querySelector(`[data-file-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault();
      onOpen(shown[active]);
    } else if (event.key === "Escape" && query) {
      event.preventDefault();
      setQuery("");
    }
  }

  let index = -1;
  return (
    <nav className="studio-document-list" aria-label="Project files">
      <div className="studio-document-card">
        {!bare && (
        <header className="studio-document-head">
          <span className="studio-document-title">
            <span className="studio-eyebrow">
              Project files · {term ? `${shown.length} of ${total}` : total}
            </span>
            {onCollapse && (
              <button type="button" className="studio-icon-button" aria-label="Hide the file tree" title="Hide the file tree" onClick={onCollapse}>
                <MdKeyboardDoubleArrowRight aria-hidden="true" />
              </button>
            )}
          </span>
          <label className="studio-document-search">
            <MdSearch aria-hidden="true" />
            <input
              type="search"
              aria-label="Search files"
              placeholder="Search pages and components"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={keys}
            />
            <kbd aria-hidden="true">↵</kbd>
          </label>
          {(onAddPage || onCreateComponent) && (
            <div className="studio-document-actions">
              {onAddPage && (
                <button
                  type="button"
                  className="studio-visual-add"
                  disabled={!canAddPage}
                  title={canAddPage ? "Add a page" : "An app can have up to 20 pages"}
                  onClick={onAddPage}
                >
                  <MdAdd aria-hidden="true" /> Page
                </button>
              )}
              {onCreateComponent && (
                <button type="button" className="studio-visual-add" title="Add a component" onClick={onCreateComponent}>
                  <MdAdd aria-hidden="true" /> Component
                </button>
              )}
            </div>
          )}
        </header>
        )}

        <div ref={list} className="studio-document-groups">
          {groups.map((group) => {
            const open = Boolean(term) || !folded.has(group.key);
            return (
              <section key={group.key} aria-label={group.title}>
                <button
                  type="button"
                  className="studio-document-group"
                  aria-expanded={open}
                  disabled={Boolean(term)}
                  onClick={() =>
                    setFolded((current) => {
                      const next = new Set(current);
                      if (next.has(group.key)) next.delete(group.key);
                      else next.add(group.key);
                      return next;
                    })
                  }
                >
                  <MdChevronRight aria-hidden="true" className="studio-document-fold" />
                  {group.title}
                  <small>{group.items.length}</small>
                </button>
                {open && (
                  <ul>
                    {group.items.map((document) => {
                      index++;
                      const Icon = ICONS[document.kind];
                      const current = document.kind !== "builtin" && document.id === activeId;
                      return (
                        <li key={document.kind + ":" + document.id + ":" + document.label}>
                          <button
                            type="button"
                            data-file-id={document.id}
                            data-file-index={index}
                            className={index === active && term ? "is-highlighted" : undefined}
                            aria-current={current ? "true" : undefined}
                            onClick={() => onOpen(document)}
                          >
                            <Icon aria-hidden="true" />
                            <span>{marked(document.label, term)}</span>
                            {document.detail && <small>{marked(document.detail, term)}</small>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
          {!groups.length && <p className="studio-document-empty">Nothing matches “{query.trim()}”.</p>}
        </div>

        {onBringBack && (
          <footer className="studio-document-foot">
            <MdPictureInPictureAlt aria-hidden="true" />
            <span>The preview is in its own window.</span>
            <button type="button" className="studio-text-button" onClick={onBringBack}>
              Bring the preview back
            </button>
          </footer>
        )}
      </div>
    </nav>
  );
}

export default StudioDocumentList;
