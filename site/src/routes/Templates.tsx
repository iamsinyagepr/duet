import { useEffect, useRef, useState } from "react";
import catalog from "../../../cmd/duet/templates/catalog.json";
import { Icon } from "../components/Icon";
import { url } from "../base";

type Template = {
  id: string;
  title: string;
  description: string;
  premium: boolean;
  tags: string[];
  colors: Partial<Record<string, string>>;
  pageCount: number;
  componentCount: number;
};

const templates: Template[] = catalog;

/** Shows a template in the preview frame that's already open (main.tsx). */
function showInFrame(frame: HTMLIFrameElement | null, id: string) {
  frame?.contentWindow?.postMessage({ type: "duet:show-template", template: id }, window.location.origin);
}

function commandFor(template: Template) {
  return `duet new my-${template.id} --template ${template.id}`;
}

export function Templates() {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? "");
  const [copied, setCopied] = useState(false);
  const [clipboardError, setClipboardError] = useState(false);
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = templates.filter((template) =>
    [template.title, template.description, ...template.tags].join(" ").toLowerCase().includes(normalizedQuery),
  );
  const selected = filtered.find((template) => template.id === selectedId) ?? filtered[0] ?? null;
  // The frame loads once, with the first template it shows; after that the
  // selection is sent to it, so switching never shows a blank page.
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameTemplate] = useState(() => selected?.id ?? "");
  const selectedTemplate = selected?.id;
  useEffect(() => {
    if (selectedTemplate) showInFrame(frame.current, selectedTemplate);
  }, [selectedTemplate]);

  async function copyCommand(template: Template) {
    setCopied(false);
    setClipboardError(false);
    try {
      await navigator.clipboard.writeText(commandFor(template));
      setCopied(true);
    } catch {
      setClipboardError(true);
    }
  }

  return (
    <div className="template-page">
      <div className="wrap template-browser">
        <aside className="template-sidebar" aria-label="Storefront templates">
          <div className="template-sidebar-heading">
            <span className="eyebrow">Duet starters</span>
            <h1>Templates</h1>
            <p>{filtered.length} of {templates.length} designs</p>
          </div>
          <label className="template-search">
            <span className="visually-hidden">Search templates</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name or type"
            />
          </label>
          <nav className="template-list" aria-label="Choose a template">
            {filtered.map((template) => (
              <button
                type="button"
                key={template.id}
                className="template-list-item"
                aria-pressed={selected?.id === template.id}
                onClick={() => {
                  setSelectedId(template.id);
                  setCopied(false);
                  setClipboardError(false);
                }}
              >
                <span>{template.title}</span>
                {template.premium && <small>Premium</small>}
              </button>
            ))}
            {!filtered.length && <p className="template-empty">No matches. Try another search.</p>}
          </nav>
          <p className="template-sidebar-note">
            All 25 templates can be pulled with the Duet CLI. Premium labels refer to the storefront plan, not project
            access.
          </p>
        </aside>

        {selected ? (
          <section className="template-detail" aria-label={`${selected.title} preview`}>
            <iframe
              ref={frame}
              className="template-preview-frame"
              src={url(`/studio-preview/index.html?template=${encodeURIComponent(frameTemplate || selected.id)}`)}
              onLoad={() => showInFrame(frame.current, selected.id)}
              title={`Interactive live preview: ${selected.title}`}
              loading="eager"
            />
            <aside className="template-info" aria-label={`About ${selected.title}`}>
              <span className="template-category">{selected.tags[0]}</span>
              <h2>{selected.title}</h2>
              <p className="template-description">{selected.description}</p>
              <dl className="template-facts">
                <div>
                  <dt>Pages</dt>
                  <dd>{selected.pageCount}</dd>
                </div>
                <div>
                  <dt>Components</dt>
                  <dd>{selected.componentCount}</dd>
                </div>
                <div>
                  <dt>Plan</dt>
                  <dd>{selected.premium ? "Premium" : "Every plan"}</dd>
                </div>
              </dl>
              {selected.tags.length > 1 && (
                <ul className="template-tags" aria-label="Tags">
                  {selected.tags.map((tag) => (
                    <li key={tag}>{tag}</li>
                  ))}
                </ul>
              )}
              <div className="template-command">
                <span className="template-command-label">Start from it</span>
                <div className="template-command-row">
                  <code>{commandFor(selected)}</code>
                  <button
                    type="button"
                    className="copy"
                    onClick={() => void copyCommand(selected)}
                    aria-label="Copy Duet command"
                  >
                    <Icon name={copied ? "check" : "copy"} />
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              {clipboardError && (
                <p className="template-copy-error" role="alert">
                  Clipboard access failed. Select and copy the command above.
                </p>
              )}
            </aside>
          </section>
        ) : (
          <section className="template-detail template-empty-detail" aria-live="polite">
            <h2>No templates found</h2>
            <p>Try a different search to see the live preview.</p>
          </section>
        )}
      </div>
    </div>
  );
}
