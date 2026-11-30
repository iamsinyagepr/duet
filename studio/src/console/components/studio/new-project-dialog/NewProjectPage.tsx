import { useState } from "react";
import { CatalogSkeleton } from "../../../../components/studio/StudioSkeletons";
import { useNavigate } from "@tanstack/react-router";
import { MdArrowForward, MdCheck } from "react-icons/md";
import { STUDIO_EXAMPLES } from "../../../../lib/studio/exampleSources";
import { blankWebsite, STORE_TEMPLATES } from "../../../../lib/studio/templates";
import type { StudioExample } from "../../../../lib/studio/types";
import { Button } from "../../../../components/ui";
import { StudioThumbnail } from "../../../../components/studio/PreviewPane";
import { useStudio } from "../../../../functions/studio/studio-context/index";

/**
 * What a new project starts from: templates only, a whole app each. A blank
 * website, Studio's starters, then Upskale's store templates (all of them:
 * "premium" is a storefront's plan, not Studio's).
 */
const STARTING_POINTS: { example: StudioExample; label: string }[] = [
  { example: blankWebsite, label: "Blank" },
  ...STUDIO_EXAMPLES.filter((example) => example.type === "template").map((example) => ({ example, label: "Starter" })),
  ...STORE_TEMPLATES.map((template) => ({
    example: { ...template.example, name: template.title, description: template.description },
    label: "Store template",
  })),
];

export function NewProjectPage({ exampleId }: { exampleId?: string }) {
  const studio = useStudio(),
    navigate = useNavigate();
  const initial = STARTING_POINTS.find((point) => point.example.id === exampleId) ?? STARTING_POINTS[0];
  const [selected, setSelected] = useState(initial.example.id);
  const [name, setName] = useState(initial.example.id === blankWebsite.id ? "Untitled app" : initial.example.name);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (studio.loading) return <CatalogSkeleton label="templates" count={6} />;
  return (
    <div className="studio-page studio-new-page">
      <div className="studio-page-heading">
        <div>
          <h1>Every good idea starts somewhere.</h1>
          <p>Choose a template, then give your project a name.</p>
        </div>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          studio
            .createProject(selected, name)
            .then((project) =>
              navigate({
                to: "/projects/$projectId",
                params: { projectId: project.id },
              }),
            )
            .catch((error) =>
              setError(
                error instanceof Error
                  ? error.message
                  : "Project could not be created.",
              ),
            )
            .finally(() => setBusy(false));
        }}
      >
        <div className="studio-new-footer mb-7">
          <label className="studio-field">
            Project name
            <input
              aria-label="Project name"
              required
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Name your project"
            />
          </label>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? "Creating..." : "Create project"}
            <MdArrowForward />
          </Button>
        </div>
        {error && (
          <p className="studio-error" role="alert">
            {error}
          </p>
        )}
      </form>
      <div
        className="studio-card-grid lg:grid-cols-3!"
        role="radiogroup"
        aria-label="Template"
      >
        {STARTING_POINTS.map(({ example, label }) => (
          <div
            key={example.id}
            role="radio"
            tabIndex={selected === example.id ? 0 : -1}
            aria-checked={selected === example.id}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setSelected(example.id);
                setName(example.name);
                return;
              }
              if (
                ![
                  "ArrowRight",
                  "ArrowDown",
                  "ArrowLeft",
                  "ArrowUp",
                  "Home",
                  "End",
                ].includes(event.key)
              )
                return;
              event.preventDefault();
              const index = STARTING_POINTS.findIndex(
                (item) => item.example.id === selected,
              );
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? STARTING_POINTS.length - 1
                    : (index +
                        (event.key === "ArrowRight" || event.key === "ArrowDown"
                          ? 1
                          : -1) +
                        STARTING_POINTS.length) %
                      STARTING_POINTS.length;
              const item = STARTING_POINTS[next].example;
              setSelected(item.id);
              setName(item.name);
              (
                event.currentTarget.parentElement?.children[next] as HTMLElement
              )?.focus();
            }}
            className={`studio-start-card${selected === example.id ? " is-selected" : ""}`}
            onClick={() => {
              setSelected(example.id);
              setName(example.name);
            }}
          >
            <StudioThumbnail example={example} />
            <div>
              <span className="studio-card-meta">{label}</span>
              <h3>
                {example.name}
                {selected === example.id && <MdCheck />}
              </h3>
              <p>{example.description}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default NewProjectPage;
