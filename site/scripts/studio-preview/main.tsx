import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { PreviewPane } from "../../../../upskaleapp/src/components/studio/PreviewPane";
import { LivePreviewDataProvider } from "../../../../upskaleapp/src/components/studio/LivePreviewData";
import { StorefrontPreviewProvider } from "../../../../upskaleapp/src/components/studio/StorefrontPreview";
import { analyzeComponents, analyzeSource } from "../../../../upskaleapp/src/lib/studio/languageService";
import { componentReferences } from "../../../../upskaleapp/src/lib/studio/projectComponents";
import { STORE_TEMPLATES, type StoreTemplate } from "../../../../upskaleapp/src/lib/studio/templates";
import { defaultPreview, type PreviewSettings } from "../../../../upskaleapp/src/lib/studio/types";
import "../../../../upskaleapp/src/styles/tokens.css";
import "../../../../upskaleapp/src/styles/studio.css";
import "./preview.css";

const initialSlug = new URLSearchParams(window.location.search).get("template") ?? "";

function templateFor(slug: string) {
  return STORE_TEMPLATES.find((item) => item.id.slice(item.id.lastIndexOf(":") + 1) === slug);
}

function firstPage(template: StoreTemplate | undefined) {
  const pages = template?.example.pages ?? [];
  return pages.some((page) => page.id === "stores") ? "stores" : (template?.example.entryPageId ?? pages[0]?.id ?? "");
}

/** What the Templates page sends: the template to show, in the same frame. */
type ShowTemplate = { type: "flux:show-template"; template: string };

function StudioTemplatePreview({
  item,
  pageId,
  settings,
  onPage,
  onSettingsChange,
}: {
  item: StoreTemplate;
  pageId: string;
  settings: PreviewSettings;
  onPage: (id: string) => void;
  onSettingsChange: (patch: Partial<PreviewSettings>) => void;
}) {
  const page = item.example.pages?.find((page) => page.id === pageId);
  const components = useMemo(
    () => analyzeComponents(item.example.componentSources),
    [item],
  );
  const analysis = useMemo(
    () => analyzeSource(page?.source ?? item.example.source, componentReferences(item.example.componentSources)),
    [item, page],
  );

  return (
    <div className="studio-listing-device" aria-label={"Preview of " + item.title}>
      <StorefrontPreviewProvider
        currentPage={page}
        pages={item.example.pages}
        navigate={(id) => {
          if (item.example.pages?.some((page) => page.id === id)) onPage(id);
        }}
      >
        <PreviewPane
          documentId={page?.id ?? ""}
          pageData={page?.data}
          analysis={analysis}
          components={components}
          config={item.example.config}
          settings={settings}
          onSettingsChange={onSettingsChange}
          pageKey={page?.id}
        />
      </StorefrontPreviewProvider>
    </div>
  );
}

function App() {
  const [slug, setSlug] = useState(initialSlug);
  const template = templateFor(slug);
  const [pageId, setPageId] = useState(() => firstPage(template));
  const [settings, setSettings] = useState(defaultPreview);
  const shown = useRef(slug);
  // The page switches templates in this frame rather than loading a new one:
  // no blank document between them, and the live data stays loaded.
  useEffect(() => {
    function show(event: MessageEvent<ShowTemplate>) {
      if (event.origin !== window.location.origin || event.data?.type !== "flux:show-template") return;
      const next = event.data.template;
      if (next === shown.current) return;
      shown.current = next;
      setSlug(next);
      setPageId(firstPage(templateFor(next)));
    }
    window.addEventListener("message", show);
    return () => window.removeEventListener("message", show);
  }, []);
  if (!template) return <p className="template-preview-error" role="alert">Template preview not found: {slug || "missing template slug"}</p>;

  // As Studio's own template preview: the sandbox's stores and menu, or the
  // samples if it can't be reached.
  return (
    <LivePreviewDataProvider>
      <StudioTemplatePreview
        key={template.id}
        item={template}
        pageId={pageId}
        settings={settings}
        onPage={setPageId}
        onSettingsChange={(patch) => setSettings((current) => ({ ...current, ...patch }))}
      />
    </LivePreviewDataProvider>
  );
}

/**
 * The frame is transparent, so its color-scheme must be the site's: a frame
 * whose scheme differs from its page's gets an opaque backdrop. The site sets
 * data-theme="light" | "dark" on its root, or follows the system's.
 */
function followSiteTheme() {
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  let site: HTMLElement | null = null;
  try {
    site = window.parent !== window ? window.parent.document.documentElement : null;
  } catch {
    // Another origin: the system's preference stands in.
  }
  const apply = () => {
    const chosen = site?.getAttribute("data-theme");
    const dark = chosen === "dark" || (chosen !== "light" && system.matches);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  };
  apply();
  system.addEventListener("change", apply);
  if (site) new MutationObserver(apply).observe(site, { attributes: true, attributeFilter: ["data-theme"] });
}
followSiteTheme();

createRoot(document.getElementById("preview-root")!).render(<App />);
