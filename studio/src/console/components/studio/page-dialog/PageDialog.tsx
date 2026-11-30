import { useState } from "react";
import { pageIdFromName } from "../../../../lib/studio/pages";
import type { StudioPage } from "../../../../lib/studio/types";
import { pageTransitions, pageTransitionLabels, type PageTransition } from "../../../../lib/studio/pageTransitions";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { Button } from "../../../../components/ui";
import { Select } from "../../../../components/Select";

/**
 * Adding a page, or a page's name, transition and whether it's the start.
 * Its route, data and SEO are in its source (pageSource.ts): a new page's
 * path is asked for here and written there as its route; after that, the
 * source is where it changes.
 */
export function PageDialog({
  page,
  entryPageId,
  defaultTransition,
  onSave,
  onClose,
}: {
  page?: StudioPage;
  entryPageId?: string;
  /** Config's page transition, which "Project default" follows. */
  defaultTransition?: PageTransition;
  onSave: (
    fields: Pick<StudioPage, "id" | "name" | "path" | "transition" | "data" | "seo">,
    start: boolean,
  ) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(page?.name ?? ""),
    [id, setId] = useState(page?.id ?? ""),
    [path, setPath] = useState(page?.path ?? ""),
    [customId, setCustomId] = useState(false),
    [customPath, setCustomPath] = useState(false),
    [transition, setTransition] = useState<PageTransition | "">(page?.transition ?? ""),
    [start, setStart] = useState(page?.id === entryPageId && !!page),
    [error, setError] = useState("");
  return (
    <StudioDialog
      drawer
      className="studio-page-drawer"
      title={page ? "Edit page" : "Add page"}
      description={
        page
          ? "The page's name, its transition and whether the app starts on it. Its route, data and SEO are in its source."
          : "A new page: its name and the path it lives at. Its data and SEO go in its source once it's added."
      }
      onClose={onClose}
    >
      <form
        className="studio-component-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || !id.trim() || !path.trim()) {
            setError("A page needs a name, an ID and a route path.");
            return;
          }
          try {
            onSave(
              {
                id: id.trim(),
                name: name.trim(),
                // An existing page's route, data and SEO are its source's:
                // passed through as they are.
                path: page ? page.path : path.trim(),
                ...(transition && { transition }),
                ...(page?.data && { data: page.data }),
                ...(page?.seo && { seo: page.seo }),
              },
              start,
            );
          } catch (problem) {
            setError(problem instanceof Error ? problem.message : "Page could not be saved.");
          }
        }}
      >
        <label className="studio-field">
          Page name
          <input
            autoFocus
            aria-label="Page name"
            value={name}
            maxLength={60}
            required
            onChange={(event) => {
              setName(event.target.value);
              const slug = pageIdFromName(event.target.value);
              if (!page && !customId) setId(slug);
              if (!page && !customPath) setPath(slug ? "/" + slug : "");
            }}
          />
        </label>
        <label className="studio-field">
          Page ID
          <input
            aria-label="Page ID"
            value={id}
            maxLength={60}
            required
            readOnly={!!page}
            onChange={(event) => {
              setCustomId(true);
              setId(event.target.value);
            }}
          />
        </label>
        {page ? (
          <p>
            Its route is <code>route: Route(path: {JSON.stringify(page.path)})</code> in its source, with its{" "}
            <code>data: [...]</code> and <code>seo: Seo(...)</code>: the Route, Data and SEO buttons above the code go to them.
          </p>
        ) : (
          <>
            <label className="studio-field">
              Route path
              <input
                aria-label="Route path"
                value={path}
                maxLength={200}
                placeholder="/offers"
                required
                onChange={(event) => {
                  setCustomPath(true);
                  setPath(event.target.value);
                }}
              />
            </label>
            <p>
              Navigate here with <code>Navigate(to: {JSON.stringify(path || "/offers")})</code>. Dynamic routes use a whole
              segment such as <code>/offers/$offerId</code>, read in the page's data as <code>route.offerId</code>.
            </p>
          </>
        )}
        <label className="studio-field">
          Page transition
          <Select
            look="studio"
            aria-label="Page transition"
            value={transition}
            onChange={(event) => setTransition(event.target.value as PageTransition | "")}
          >
            <option value="">Project default ({pageTransitionLabels[defaultTransition ?? "platform"]})</option>
            {pageTransitions.map((item) => (
              <option key={item} value={item}>
                {pageTransitionLabels[item]}
              </option>
            ))}
          </Select>
        </label>
        <label className="studio-page-start">
          <input
            type="checkbox"
            aria-label="Use as start page"
            checked={start}
            disabled={!!page && page.id === entryPageId}
            onChange={(event) => setStart(event.target.checked)}
          />{" "}
          Use as start page
        </label>
        {error && (
          <p role="alert" className="studio-error">
            {error}
          </p>
        )}
        <div className="studio-dialog-actions studio-page-drawer-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{page ? "Save page" : "Add page"}</Button>
        </div>
      </form>
    </StudioDialog>
  );
}

export default PageDialog;
