import { useRef, useState, useMemo } from "react";
import { MdSearch, MdAdd } from "react-icons/md";
import { Button } from "../../../../components/ui";
import { api } from "../../../../api/client";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { StudioThumbnail } from "../../../../components/studio/PreviewPane";
import { useStudio } from "../../../../functions/studio/studio-context/index";
import { analyzeComponents, analyzeSource } from "../../../../lib/studio/languageService";
import { validateComponentName } from "../../../../lib/studio/projectComponents";
import { type ComponentTemplate, componentStarters, libraryComponentTemplates, instantiateComponentTemplate, suggestedTemplateName } from "../../../../lib/studio/componentTemplates";
import { type StudioProject, defaultPreview } from "../../../../lib/studio/types";
import SourceRenderer from "../../../../components/studio/SourceRenderer";
import { StorefrontPreviewProvider } from "../../../../components/studio/StorefrontPreview";

export function ComponentTemplateDrawer({
  draft,
  onCreate,
  onClose,
}: {
  draft: StudioProject;
  onCreate(
    name: string,
    description: string,
    template: ComponentTemplate,
  ): void;
  onClose(): void;
}) {
  const studio = useStudio();
  const detail = useRef<HTMLElement>(null);
  const [tab, setTab] = useState("starters"),
    [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ComponentTemplate>(
    componentStarters[0],
  );
  const [name, setName] = useState(""),
    [description, setDescription] = useState(""),
    [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  // Components from the account's other projects, to reuse here.
  const library = useMemo(
    () => libraryComponentTemplates(studio.projects, [], draft),
    [studio.projects, draft],
  );
  const items = tab === "starters" ? componentStarters : library;
  const filtered = items.filter((item) =>
    `${item.title} ${item.description} ${item.author} ${item.tags.join(" ")}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const prepared = useMemo(() => {
    try {
      const sources = instantiateComponentTemplate(
        selected,
        "TemplatePreview",
        selected.description,
      );
      const components = analyzeComponents(sources);
      return { components, analysis: components.TemplatePreview, error: "" };
    } catch (problem) {
      return {
        components: {},
        analysis: analyzeSource(selected.source),
        error:
          problem instanceof Error
            ? problem.message
            : "This template cannot be imported.",
      };
    }
  }, [selected]);
  const { components, analysis } = prepared;
  const sourceProblems = [
    ...analysis.diagnostics,
    ...Object.values(components).flatMap((item) => item.diagnostics),
    ...(prepared.error ? [{ severity: "error", message: prepared.error }] : []),
  ].filter((item) => item.severity === "error");
  function choose(template: ComponentTemplate, scroll = true) {
    setSelected(template);
    setName(
      template.blank
        ? ""
        : suggestedTemplateName(template.title, draft.componentSources),
    );
    setDescription(template.blank ? "" : template.description);
    setError("");
    setPreview(false);
    if (scroll)
      window.requestAnimationFrame(() =>
        detail.current?.scrollIntoView({ block: "start" }),
      );
  }
  return (
    <StudioDialog
      title="Create component"
      description="Start from a template, reuse one from your other projects, or ask Upskale for one in the Library."
      onClose={onClose}
      className="studio-component-drawer"
    >
      <div
        className="studio-template-tabs"
        role="group"
        aria-label="Component template sources"
      >
        {[
          ["starters", "Starter templates"],
          ["library", "From your projects"],
          ["request", "Request a component"],
        ].map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id);
              setQuery("");
              if (id === "request") return;
              const choices = id === "starters" ? componentStarters : library;
              if (choices.length) choose(choices[0], false);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "request" ? (
        <div className="studio-template-scroll">
          <RequestComponentForm onClose={onClose} />
        </div>
      ) : (
      <div className="studio-template-scroll">
        <label className="studio-search">
          <MdSearch />
          <input
            type="search"
            aria-label="Search component templates"
            placeholder="Search templates and tags..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="studio-template-grid">
          {filtered.map((item) => (
            <div
              role="button"
              tabIndex={0}
              key={item.id}
              className="studio-template-card"
              aria-label={`Choose ${item.title}`}
              aria-pressed={selected.id === item.id}
              onClick={() => choose(item)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  choose(item);
                }
              }}
            >
              <StudioThumbnail
                example={{
                  id: item.id,
                  name: item.title,
                  description: item.description,
                  kind: item.kind,
                  type: "component",
                  source: item.source,
                  componentSources: item.components,
                  config: draft.config,
                  variants: [],
                  tags: item.tags,
                }}
              />
              <span className="studio-template-card-body">
                <strong>{item.title}</strong>
                <small>{item.author}</small>
                <span>{item.description}</span>
                <b>{item.origin === "library" ? "From your projects" : "Starter"}</b>
              </span>
            </div>
          ))}
        </div>
        {!filtered.length && (
          <p className="studio-template-empty" role="status">
            {tab === "library" && !query
              ? "Components from your other projects appear here. Create one in a project first."
              : "No templates match your search."}
          </p>
        )}
        <section
          ref={detail}
          className="studio-template-detail"
          aria-label="Selected template"
        >
          <div className="studio-template-detail-heading">
            <div>
              <span className="studio-eyebrow">SELECTED TEMPLATE</span>
              <h3>{selected.title}</h3>
              <p>{selected.description}</p>
              <small>{selected.author}</small>
            </div>
            <button
              type="button"
              className="studio-text-button"
              aria-expanded={preview}
              onClick={() => setPreview((value) => !value)}
            >
              {preview ? "Hide preview" : "Preview template"}
            </button>
          </div>
          {preview && (
            <div className="studio-template-preview">
              {sourceProblems.length ? (
                <p role="status">
                  This template needs source fixes before it can be previewed:{" "}
                  {sourceProblems[0].message}
                </p>
              ) : (
                <StorefrontPreviewProvider navigate={() => {}}>
                  <SourceRenderer
                    analysis={analysis}
                    components={components}
                    settings={defaultPreview(
                      analysis.variants[0]
                        ? String(
                            analysis.variants[0].args.id.type === "literal"
                              ? analysis.variants[0].args.id.value
                              : "default",
                          )
                        : "default",
                    )}
                    width={375}
                    height={600}
                    config={draft.config}
                  />
                </StorefrontPreviewProvider>
              )}
            </div>
          )}
            <form
              className="studio-component-form"
              onSubmit={(event) => {
                event.preventDefault();
                const clean = name.trim(),
                  problem = validateComponentName(
                    clean,
                    draft.componentSources,
                  );
                if (problem) {
                  setError(problem);
                  return;
                }
                try {
                  onCreate(clean, description.trim(), selected);
                } catch (problem) {
                  setError(
                    problem instanceof Error
                      ? problem.message
                      : "Component could not be created.",
                  );
                }
              }}
            >
              <label className="studio-field">
                Component name
                <input
                  aria-label="Component name"
                  value={name}
                  maxLength={60}
                  placeholder="PromoBanner"
                  required
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="studio-field">
                Description
                <textarea
                  aria-label="Component description"
                  value={description}
                  maxLength={200}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </label>
              <p>
                Call <code>{name.trim() || "PromoBanner"}()</code> from your
                page. The template's layout, options and required components are
                copied into this project.
              </p>
              {error && (
                <p role="alert" className="studio-error">
                  {error}
                </p>
              )}
              <div className="studio-dialog-actions">
                <Button type="button" variant="secondary" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={sourceProblems.length > 0}>
                  <MdAdd />
                  Create component
                </Button>
              </div>
            </form>
        </section>
      </div>
      )}
    </StudioDialog>
  );
}



/**
 * Asking Upskale for a component in the Library (upskale-backend 0039): what
 * it is, what it's for, and an example to look at. Upskale builds Library
 * components for the app, the website and the preview alike; a project
 * never writes its own Dart or React.
 */
function RequestComponentForm({ onClose }: { onClose(): void }) {
  const [name, setName] = useState(""),
    [purpose, setPurpose] = useState(""),
    [example, setExample] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  if (state === "sent")
    return (
      <div className="studio-component-form" role="status">
        <h3>Thanks: Upskale has your request.</h3>
        <p>
          When {name.trim() || "it"} is in the Library, it shows in the
          reference's Library group, ready for every page.
        </p>
        <div className="studio-dialog-actions">
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    );
  return (
    <form
      className="studio-component-form"
      onSubmit={(event) => {
        event.preventDefault();
        const link = example.trim();
        if (link && !link.startsWith("https://")) {
          setError("An example is a web address starting https://.");
          return;
        }
        setState("sending");
        setError("");
        api
          .requestComponent({ name: name.trim(), purpose: purpose.trim(), ...(link && { example: link }) })
          .then(
            () => setState("sent"),
            (problem: unknown) => {
              setState("idle");
              setError(problem instanceof Error ? problem.message : "The request couldn't be sent.");
            },
          );
      }}
    >
      <p>
        The Library is components Upskale builds and reviews for the app, the
        website and the preview alike, such as Lottie and GoogleMap. Ask for
        what Duet can't do yet.
      </p>
      <label className="studio-field">
        Component
        <input aria-label="Component" value={name} maxLength={80} placeholder="Charts" required onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="studio-field">
        What it's for
        <textarea
          aria-label="What it's for"
          value={purpose}
          maxLength={2000}
          required
          placeholder="A bar chart of this week's orders on the dashboard page, tapping a bar opens that day."
          onChange={(event) => setPurpose(event.target.value)}
        />
      </label>
      <label className="studio-field">
        An example (optional)
        <input aria-label="An example" type="url" value={example} maxLength={500} placeholder="https://…" onChange={(event) => setExample(event.target.value)} />
      </label>
      {error && (
        <p role="alert" className="studio-error">
          {error}
        </p>
      )}
      <div className="studio-dialog-actions">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={state === "sending" || !name.trim() || !purpose.trim()}>
          {state === "sending" ? "Sending…" : "Send request"}
        </Button>
      </div>
    </form>
  );
}

export default ComponentTemplateDrawer;
