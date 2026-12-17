import { MdArrowForward } from "react-icons/md";
import { CrossLink } from "../../../../components/CrossLink";
import StudioDocs from "../../../../components/studio/StudioDocs";
import { Route } from "../../../../routes/_studio.docs";

export function DocsRoute() {
  const { q } = Route.useSearch();
  return (
    <StudioDocs
      initialSearch={q}
      // The guides first, unless the docs were opened to look something up.
      initialGuide={q ? "" : "/docs"}
      action={
        <CrossLink app="console" to="/new" className="studio-primary">
          Try in a project
          <MdArrowForward />
        </CrossLink>
      }
    />
  );
}
