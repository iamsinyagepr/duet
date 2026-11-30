// Synced from Duet Studio (studio/src/components/studio/studio-chrome/StudioBack.tsx). Edit it there, then npm run sync.
import { useEditorBack } from "../../../console/functions/shell/index";
import { BackLink } from "../../ui";

export function StudioBack() {
  const back = useEditorBack();
  return (
    <BackLink to="/" className="studio-back">
      {back.label}
    </BackLink>
  );
}
