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
