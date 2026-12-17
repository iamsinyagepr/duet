import { StudioPanel } from "../StudioChrome";
import { CrossLink } from '../../CrossLink';
import { useEffect } from "react";
import { MdArrowForward } from "react-icons/md";
import { StudioDocs } from "./StudioDocs";

export function StudioDocsPopup({
  onClose,
  initialSearch = "",
  initialGuide = "",
}: {
  onClose: () => void;
  initialSearch?: string;
  /** A guide to open on (a hint's "Why?"): its path, and #heading. */
  initialGuide?: string;
}) {
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      document
        .querySelector<HTMLInputElement>(".studio-docs-popup input")
        ?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <StudioPanel
      title="Docs"
      className="studio-docs-dialog"
      description="Search references, parameters and usage without leaving your page."
      onClose={onClose}
      actions={
        <CrossLink app="console" className="studio-text-button" to="/docs">
          Open full Docs <MdArrowForward />
        </CrossLink>
      }
    >
      <StudioDocs embedded initialSearch={initialSearch} initialGuide={initialGuide} />
    </StudioPanel>
  );
}
