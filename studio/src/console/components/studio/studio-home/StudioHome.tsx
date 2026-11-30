import { storageLabel } from "../../../../lib/studio/types";
import { usePageMenu } from "../../../functions/page-menu/index";
import { useNavigate, Link } from "@tanstack/react-router";
import { HubSkeleton } from "../../../../components/studio/StudioSkeletons";
import { useState, useMemo } from "react";
import { MdOutlineFileUpload, MdAdd, MdArrowForward, MdSearch, MdOutlineEdit, MdOutlineContentCopy, MdOutlineFileDownload, MdDeleteOutline, MdOutlineFolderOpen, MdOutlineDriveFolderUpload, MdOutlineFolder, MdOutlineSettings, MdOutlineCommit } from "react-icons/md";
import { SourceControlDialog } from "../source-control/SourceControlDialog";
import { getExample } from "../../../../lib/studio/exampleSources";
import { PROJECT_FILE_EXTENSION, projectFileName, projectFileOf } from "../../../../lib/studio/projectFile";
import type { StudioProject } from "../../../../lib/studio/types";
import { platform } from "../../../../platform";
import { Button } from "../../../../components/ui";
import { StudioThumbnail } from "../../../../components/studio/PreviewPane";
import { StudioEmpty, StudioDialog } from "../../../../components/studio/StudioChrome";
import { useStudio } from "../../../../functions/studio/studio-context/index";
import { Select } from '../../../../components/Select';

export function StudioHome() {
  const studio = useStudio();
  const navigate = useNavigate();
  // The desktop title bar's File menu: a new project, or any project by name.
  usePageMenu({
    File: [
      { label: "New project", onSelect: () => void navigate({ to: "/new" }) },
      {
        label: "Open project",
        items: studio.projects.map((project) => ({
          label: project.name,
          onSelect: () => void navigate({ to: "/projects/$projectId", params: { projectId: project.id } }),
        })),
      },
    ],
  });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("recent");
  const [action, setAction] = useState<{
    type: "rename" | "delete";
    project: StudioProject;
  } | null>(null);
  /** The project whose source control is open. */
  const [source, setSource] = useState<StudioProject | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const projects = useMemo(
    () =>
      studio.projects
        .filter(
          (project) =>
            (filter === "all" || project.type === filter) &&
            project.name.toLowerCase().includes(search.toLowerCase()),
        )
        .sort((a, b) =>
          sort === "name"
            ? a.name.localeCompare(b.name)
            : b.updatedAt.localeCompare(a.updatedAt),
        ),
    [studio.projects, search, filter, sort],
  );
  async function perform(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setAction(null);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "That change could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (studio.loading) return <HubSkeleton />;
  return (
    <div className="studio-page">
      <div className="studio-page-heading">
        <div>
          <h1>Build something worth sharing.</h1>
          <p>Your Duet projects, in folders you own. Commit them, share them, take them anywhere.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {platform().folders.available && (
            <button
              type="button"
              className="studio-secondary"
              disabled={busy}
              title="Open a Duet project's folder (its duet.json and sources)"
              onClick={() =>
                void perform(async () => {
                  const project = await studio.openFolder();
                  if (project) await navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
                })
              }
            >
              <MdOutlineFolderOpen />
              Open folder
            </button>
          )}
          <button
            type="button"
            className="studio-secondary"
            disabled={busy}
            title={"Open a project saved as a " + PROJECT_FILE_EXTENSION + " file"}
            onClick={() =>
              void perform(async () => {
                const file = await platform().pickFile([PROJECT_FILE_EXTENSION, "application/json"]);
                if (!file) return;
                const project = await studio.importProject(await file.text());
                await navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
              })
            }
          >
            <MdOutlineFileUpload />
            Import
          </button>
          <Link to="/new" className="studio-primary">
            <MdAdd />
            New project
          </Link>
          <Link to="/settings" className="studio-icon-button" aria-label="Settings" title="Settings">
            <MdOutlineSettings />
          </Link>
        </div>
      </div>
      {studio.projects.length === 0 && (
        <section
          className="studio-getting-started"
          aria-label="Start a project"
        >
          <div className="studio-app-starter">
            <div>
              <span className="studio-pill">FULL APP TEMPLATE</span>
              <h2>Start with your storefront.</h2>
              <p>
                Eleven editable pages, a shared header and the location, store
                selection, menu, cart checkout and tracking flow.
              </p>
            </div>
            <Link
              className="studio-primary"
              to="/new"
              search={{ exampleId: "storefront-app" }}
            >
              Use Storefront app <MdArrowForward />
            </Link>
          </div>
          <div className="studio-welcome">
            <div>
              <span className="studio-pill">START WITH AN IDEA</span>
              <h2>
                From a blank page
                <br />
                to a whole new app.
              </h2>
              <p>Pick a template. Make it yours in Studio.</p>
              <Link to="/new">
                See the templates <MdArrowForward />
              </Link>
            </div>
            <div className="studio-welcome-art" aria-hidden="true">
              <span className="studio-art-orbit" />
              <div className="studio-art-code">
                <span>Component(name: "Your next idea")</span>
                <span>&nbsp;</span>
                <span>Build(</span>
                <span>&nbsp;&nbsp;Column(children: [ ... ])</span>
                <span>)</span>
              </div>
              <div className="studio-art-card">
                <span className="studio-art-food">
                  <MdAdd />
                </span>
                <i />
                <i />
                <b />
              </div>
            </div>
          </div>
        </section>
      )}
      <div className="studio-section-heading">
        <h2>
          Your projects{" "}
          <span>{studio.projects.length}</span>
        </h2>
        <span className="studio-muted">
          {storageLabel(studio.mode)}
        </span>
      </div>
      <div className="studio-list-toolbar">
        <label className="studio-search">
          <MdSearch />
          <input
            aria-label="Search projects"
            placeholder="Search your projects..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="studio-filter" role="group" aria-label="Project type">
          {[
            ["all", "All projects"],
            ["component", "Components"],
            ["template", "Templates"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <Select look="studio"
          aria-label="Sort projects"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="recent">Recently updated</option>
          <option value="name">Name A-Z</option>
        </Select>
      </div>
      {error && !action && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}
      {projects.length ? (
        <div className="studio-card-grid md:grid-cols-3! lg:grid-cols-4!">
          {projects.map((project) => (
            <article className="studio-project-card" key={project.id}>
              <Link
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                aria-label={`Open ${project.name}`}
              >
                <StudioThumbnail example={project} />
              </Link>
              {/* Below the thumbnail, not over it — the same card anatomy as
                  the starting points on the New project page. */}
              <div className="studio-card-body">
                <div className="studio-card-meta">
                  {project.folder ? (
                    <span className="inline-flex items-center gap-1" title={"Saved in the folder " + project.folder.name}>
                      <MdOutlineFolder aria-hidden="true" /> {project.folder.name}
                    </span>
                  ) : (
                    <span>{project.exampleId ? getExample(project.exampleId).name : "Duet project"}</span>
                  )}
                  <span className="studio-draft-dot">{project.folder ? "Folder" : "This device"}</span>
                </div>
                {studio.folderTrouble[project.id] && (
                  <p className="studio-error" role="alert">
                    {studio.folderTrouble[project.id].message}{" "}
                    {studio.folderTrouble[project.id].locked && (
                      <button type="button" className="underline" disabled={busy} onClick={() => void perform(() => studio.reconnectFolder(project.id))}>
                        Allow
                      </button>
                    )}
                  </p>
                )}
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.id }}
                >
                  <h3 className="truncate">{project.name}</h3>
                </Link>
                <div className="studio-card-footer">
                  <time dateTime={project.updatedAt}>
                    Updated{" "}
                    {new Date(project.updatedAt).toLocaleDateString("en-ZA", {
                      day: "numeric",
                      month: "short",
                    })}
                  </time>
                  <div>
                    <button
                      type="button"
                      className="studio-icon-button"
                      aria-label={`Rename ${project.name}`}
                      onClick={() => {
                        setAction({ type: "rename", project });
                        setName(project.name);
                        setError("");
                      }}
                    >
                      <MdOutlineEdit />
                    </button>
                    <button
                      type="button"
                      className="studio-icon-button"
                      aria-label={`Duplicate ${project.name}`}
                      disabled={busy}
                      onClick={() =>
                        void perform(async () => {
                          const copy = await studio.duplicateProject(
                            project.id,
                          );
                          await navigate({
                            to: "/projects/$projectId",
                            params: { projectId: copy.id },
                          });
                        })
                      }
                    >
                      <MdOutlineContentCopy />
                    </button>
                    {!project.folder && platform().folders.available && project.language !== "dart" && (
                      <button
                        type="button"
                        className="studio-icon-button"
                        aria-label={`Save ${project.name} to a folder`}
                        title="Save to a folder (then commit it with git, share it, build it with the duet CLI)"
                        disabled={busy}
                        onClick={() => void perform(() => studio.saveToFolder(project.id))}
                      >
                        <MdOutlineDriveFolderUpload />
                      </button>
                    )}
                    {project.language !== "dart" && (
                      <button
                        type="button"
                        className="studio-icon-button"
                        aria-label={`Source control for ${project.name}`}
                        title={platform().git && project.folder ? "Commit, push and pull with your git" : "Commit and push to your GitHub"}
                        onClick={() => setSource(project)}
                      >
                        <MdOutlineCommit />
                      </button>
                    )}
                    <button
                      type="button"
                      className="studio-icon-button"
                      aria-label={`Export ${project.name}`}
                      title="Save as a file"
                      disabled={busy}
                      onClick={() =>
                        void perform(() =>
                          platform().saveFile(
                            projectFileName(project),
                            new Blob([projectFileOf(project)], { type: "application/json" }),
                          ),
                        )
                      }
                    >
                      <MdOutlineFileDownload />
                    </button>
                    <button
                      type="button"
                      className="studio-icon-button"
                      aria-label={`Delete ${project.name}`}
                      onClick={() => {
                        setAction({ type: "delete", project });
                        setError("");
                      }}
                    >
                      <MdDeleteOutline />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <StudioEmpty
          title={
            search || filter !== "all"
              ? "No matching projects"
              : "Your first idea starts here."
          }
          action={
            <Link to="/new" className="studio-primary">
              <MdAdd />
              Create a project
            </Link>
          }
        >
          {search || filter !== "all"
            ? "Try another search or project type."
            : "Start from a template, or open a Duet project's folder. Everything stays on your computer."}
        </StudioEmpty>
      )}
      {source && (
        <SourceControlDialog
          project={studio.projects.find((p) => p.id === source.id) ?? source}
          onClose={() => setSource(null)}
        />
      )}
      {action && (
        <StudioDialog
          title={
            action.type === "rename"
              ? "Rename project"
              : "Delete local project?"
          }
          description={
            action.type === "delete"
              ? action.project.folder
                ? `This removes ${action.project.name} from Duet Studio. Its folder, ${action.project.folder.name}, and every file in it stay as they are.`
                : `This removes ${action.project.name} and its revisions from this device.`
              : undefined
          }
          onClose={() => {
            if (!busy) setAction(null);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void perform(() =>
                action.type === "rename"
                  ? studio.renameProject(action.project.id, name)
                  : studio.deleteProject(action.project.id),
              );
            }}
          >
            {action.type === "rename" && (
              <label className="studio-field">
                Project name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  required
                  autoFocus
                />
              </label>
            )}
            {error && (
              <p className="studio-error" role="alert">
                {error}
              </p>
            )}
            <div className="studio-dialog-actions">
              <Button
                variant="secondary"
                onClick={() => setAction(null)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={action.type === "delete" ? "danger" : "primary"}
                disabled={busy}
              >
                {busy
                  ? "Saving..."
                  : action.type === "rename"
                    ? "Save name"
                    : "Delete project"}
              </Button>
            </div>
          </form>
        </StudioDialog>
      )}
    </div>
  );
}

export default StudioHome;
