import NewProjectPage from "../../../../components/studio/NewProjectDialog";
import { Route } from "../../../../routes/_studio.new";

export function NewProjectRoute() {
  const { exampleId } = Route.useSearch();
  return <NewProjectPage exampleId={exampleId} />;
}
