import { importScope } from "../../../../lib/studio/pageData";
import { componentReferences } from "../../../../lib/studio/projectComponents";
import { MdCheckCircleOutline, MdErrorOutline, MdRadioButtonUnchecked } from "react-icons/md";
import { type StudioProject, sourceBytes, MAX_SOURCE_BYTES } from "../../../../lib/studio/types";
import { analyzeSource, analyzeComponents } from "../../../../lib/studio/languageService";
import { literalValue } from "../../../../lib/studio/parser";
import { Button } from "../../../../components/ui";
import { StudioPanel } from "../../../../components/studio/StudioChrome";
import type { Check } from "../../../../components/studio/ReleaseReviewDialog";

export function ReleaseReviewDialog({
  project,
  onClose,
}: {
  project: StudioProject;
  onClose: () => void;
}) {
  const analysis = analyzeSource(
    project.source,
    componentReferences(project.componentSources),
  );
  const sources = project.pages
    ? [...project.pages.map((page) => page.source), project.shellSource ?? ""]
    : [project.source];
  // Each page checked with its imports as names it may read.
  const checked: { source: string; data?: Record<string, string> }[] = project.pages
    ? [...project.pages.map((page) => ({ source: page.source, data: importScope(page.data) })), { source: project.shellSource ?? "" }]
    : [{ source: project.source }];
  const allSources = [
    ...sources,
    ...Object.values(project.componentSources ?? {}),
  ];
  const componentAnalyses = analyzeComponents(project.componentSources);
  const diagnostics = [
    ...Object.values(componentAnalyses).flatMap(
      (component) => component.diagnostics,
    ),
    ...checked.flatMap(
      ({ source, data }) =>
        analyzeSource(source, componentReferences(project.componentSources), undefined, data)
          .diagnostics,
    ),
  ];
  const withinLimit = allSources.every(
    (source) => sourceBytes(source) <= MAX_SOURCE_BYTES,
  );
  const pending = (label: string, detail: string): Check => ({
    label,
    detail,
    state: "pending",
    status: "Not connected",
  });
  const checks: Check[] = [
    {
      label: project.pages
        ? "All page files within the 64 KB limit"
        : "Source within the 64 KB limit",
      detail: "Every source file stays under Studio's size limit.",
      state: withinLimit ? "ready" : "blocked",
      status: withinLimit ? "Ready" : "Too large",
    },
    {
      label: "Local source checks",
      detail: diagnostics.length
        ? "Open the editor's Problems panel to fix them."
        : "No problems found in your Duet sources.",
      state: diagnostics.length ? "blocked" : "ready",
      status: diagnostics.length ? `${diagnostics.length} issues` : "Passed",
    },
    pending(
      "Authoritative compiler",
      "Compiles every page on the server before release.",
    ),
    pending(
      "Manifest validation",
      "Checks the name, routes and variants a release publishes.",
    ),
    pending(
      "Variant and accessibility checks",
      "Renders each variant and checks everyone can use it.",
    ),
    pending("Publisher review", "A person reviews the release before it goes live."),
  ];
  const ready = checks.filter((check) => check.state === "ready").length;
  const facts = [
    ...(project.pages
      ? [
          { label: "Pages", value: String(project.pages.length) },
          {
            label: "Entry route",
            value:
              project.pages.find((page) => page.id === project.entryPageId)
                ?.path ?? "—",
          },
        ]
      : []),
    { label: "Kind", value: analysis.kind || "Resolve source diagnostics" },
    {
      label: "Variants",
      value: analysis.variants
        .map((item) => String(literalValue(item.args.id)))
        .join(", "),
    },
    {
      label: "Preview",
      value: `${project.preview.device} / ${project.preview.fixture}`,
    },
    { label: "Version", value: "Not published" },
  ];
  return (
    <StudioPanel
      title="Review a release"
      description="Check your draft before it's published. Submission opens when server checks and review are connected."
      onClose={onClose}
      actions={<Button disabled>Submit for review</Button>}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <section className="studio-release-card" aria-labelledby="release-checks">
          <header className="studio-release-head">
            <div>
              <h2 id="release-checks">Release checks</h2>
              <p>
                {ready} of {checks.length} ready
              </p>
            </div>
            <div
              className="studio-release-progress"
              role="progressbar"
              aria-label="Checks ready"
              aria-valuemin={0}
              aria-valuemax={checks.length}
              aria-valuenow={ready}
            >
              <span style={{ width: `${(ready / checks.length) * 100}%` }} />
            </div>
          </header>
          <ul className="studio-release-checks">
            {checks.map((check) => (
              <li key={check.label} data-state={check.state}>
                {check.state === "ready" ? (
                  <MdCheckCircleOutline aria-hidden="true" />
                ) : check.state === "blocked" ? (
                  <MdErrorOutline aria-hidden="true" />
                ) : (
                  <MdRadioButtonUnchecked aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <strong>{check.label}</strong>
                  <p>{check.detail}</p>
                </div>
                <span>{check.status}</span>
              </li>
            ))}
          </ul>
        </section>
        <aside className="studio-release-card studio-release-manifest">
          <span className="studio-pill">LOCAL DRAFT</span>
          <h2>{project.name}</h2>
          {project.description && <p>{project.description}</p>}
          <dl className="studio-config-facts">
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value || "—"}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </StudioPanel>
  );
}

export default ReleaseReviewDialog;
