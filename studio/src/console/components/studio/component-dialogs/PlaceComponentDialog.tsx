import { useState } from "react";
import type { StudioPage } from "../../../../lib/studio/types";
import { Button } from "../../../../components/ui";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { Select } from '../../../../components/Select';

export function PlaceComponentDialog({
  name,
  pages,
  initialPage,
  onPlace,
  onClose,
}: {
  name: string;
  pages: StudioPage[];
  initialPage?: string;
  onPlace: (pageId: string, position: "top" | "bottom") => void;
  onClose: () => void;
}) {
  const [pageId, setPageId] = useState(initialPage ?? pages[0].id),
    [position, setPosition] = useState<"top" | "bottom">("top"),
    [error, setError] = useState("");
  return (
    <StudioDialog
      title={`Place ${name}`}
      description="Choose a page and position. Existing instances in the page layout move to the selected position."
      onClose={onClose}
    >
      <form
        className="studio-component-form"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            onPlace(pageId, position);
          } catch (error) {
            setError(
              error instanceof Error
                ? error.message
                : "Component could not be placed.",
            );
          }
        }}
      >
        <label className="studio-field">
          Page
          <Select look="studio"
            aria-label="Component page"
            value={pageId}
            onChange={(event) => setPageId(event.target.value)}
          >
            {pages.map((page) => (
              <option key={page.id} value={page.id}>
                {page.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="studio-field">
          Position
          <Select look="studio"
            aria-label="Component position"
            value={position}
            onChange={(event) =>
              setPosition(event.target.value as "top" | "bottom")
            }
          >
            <option value="top">Top of page</option>
            <option value="bottom">Bottom of page</option>
          </Select>
        </label>
        <p>
          You can also place <code>{name}()</code> anywhere in the source, or
          remove it from pages that do not need it.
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
          <Button type="submit">Place component</Button>
        </div>
      </form>
    </StudioDialog>
  );
}
