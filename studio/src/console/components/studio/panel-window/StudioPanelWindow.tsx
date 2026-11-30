import { DetachedPanel } from '../../../../components/studio/DetachedPanel';
import { Route } from "../../../../routes/studio-panel.$projectId";

export function StudioPanelWindow() {
  const { projectId } = Route.useParams();
  return <DetachedPanel projectId={projectId} />;
}
