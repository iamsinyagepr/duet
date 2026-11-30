import DetachedPreview from '../../../../components/studio/DetachedPreview';
import { Route } from "../../../../routes/studio-preview.$projectId";

export function StudioPreviewWindow() {
  const { projectId } = Route.useParams();
  return <DetachedPreview projectId={projectId} />;
}
