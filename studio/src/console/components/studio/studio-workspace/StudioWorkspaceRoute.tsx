import { useParams } from "@tanstack/react-router";
import { WorkspaceSkeleton } from "../../../../components/studio/StudioSkeletons";
import { StudioEmpty, StudioBack } from "../../../../components/studio/StudioChrome";
import { useStudio } from "../../../../functions/studio/studio-context/index";
import { DartWorkspace } from "../dart-workspace/DartWorkspace";
import { Workspace } from "./Workspace";

export function StudioWorkspaceRoute() {
  const { projectId } = useParams({ from: "/_studio/projects/$projectId" });
  const studio = useStudio();
  if (studio.loading) return <WorkspaceSkeleton />;
  const project = studio.projects.find((project) => project.id === projectId);
  if (!project)
    return (
      <StudioEmpty
        title="This project is not on this device."
        action={<StudioBack />}
      >
        Open another local project or create a new one from an example.
      </StudioEmpty>
    );
  // A project converted to Dart has its own workspace: its Flutter files.
  if (project.language === "dart") return <DartWorkspace key={project.id} project={project} />;
  return <Workspace key={project.id} project={project} />;
}

export default StudioWorkspaceRoute;
