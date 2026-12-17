// Docs: Duet's guides (duet/docs, from duet dev) and the widget reference,
// Studio's own Docs (StudioDocs) in the editor's dialog.
import type { KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdClose, MdOpenInNew } from "react-icons/md";
import { portalRoot } from "../host/portal";
import { StudioDocs } from "../studio/components/studio/studio-docs/StudioDocs";
import { DOCS_SITE } from "../studio/lib/studio/docsMarkdown";

/** Opens at a guide (its path, and #heading), or at a search of the reference (a widget's name). */
export function DocsModal({ onClose, initialGuide = "/docs", initialSearch = "" }: { onClose(): void; initialGuide?: string; initialSearch?: string }) {
  const keyDown = (event: KeyboardEvent) => {
    // Keys typed here are the dialog's, not the page's shortcuts.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };
  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages duet-docs" role="dialog" aria-modal="true" aria-label="Docs" onKeyDown={keyDown}>
        <header className="duet-pages-head">
          <strong className="duet-data-title">Docs</strong>
          <span className="duet-code-spacer" />
          <a className="duet-docs-web" href={DOCS_SITE + "/docs"} target="_blank" rel="noreferrer">
            On the website <MdOpenInNew aria-hidden="true" />
          </a>
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        <div className="duet-docs-body">
          <StudioDocs embedded studioIntro={false} initialGuide={initialSearch ? "" : initialGuide} initialSearch={initialSearch} />
        </div>
      </div>
    </div>,
    portalRoot(),
  );
}
