import StudioDocs from "../../../../components/studio/StudioDocs";
import { Route } from "../../../../routes/_studio.docs";

export function DocsRoute() {
  const { q } = Route.useSearch();
  return <StudioDocs initialSearch={q} />;
}
