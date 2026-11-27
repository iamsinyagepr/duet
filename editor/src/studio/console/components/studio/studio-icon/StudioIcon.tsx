// Synced from Upskale Studio (upskaleapp/src/console/components/studio/studio-icon/StudioIcon.tsx). Edit it there, then npm run sync.
import { useEffect, useState } from "react";
import type { IconBaseProps, IconType } from "react-icons";
import { isMaterialIcon, materialGlyph } from "../../../../lib/studio/materialIcons";
import { type IconLibrary, iconReference } from "../../../../lib/studio/projectConfig";
import { sets } from "../../../constants/studio/studio-icon/index";

let materialSet: Record<string, IconType> | undefined;
/** react-icons' whole Material set, fetched the first time it's needed. */
function loadMaterial(): Promise<Record<string, IconType>> {
  return import("react-icons/md").then((set) => (materialSet = set as unknown as Record<string, IconType>));
}

export function StudioIcon({
  token,
  sourceAttributes,
  library = "material",
  ...props
}: IconBaseProps & {
  token: string;
  library?: IconLibrary;
  sourceAttributes?: Record<string, string | undefined>;
}) {
  const reference = iconReference(token, library),
    curated = sets[reference.library][reference.name];
  // Any of Material's own (MaterialIcons.local_pizza): its set, loaded once.
  const wanted = !curated && reference.library === "material" && isMaterialIcon(reference.name) ? materialGlyph(reference.name) : "";
  const [loaded, setLoaded] = useState<IconType | undefined>(() => (wanted ? materialSet?.[wanted] : undefined));
  useEffect(() => {
    if (!wanted || materialSet?.[wanted] === loaded) return;
    let live = true;
    void loadMaterial().then((set) => {
      if (live) setLoaded(() => set[wanted]);
    });
    return () => {
      live = false;
    };
  }, [wanted, loaded]);
  const Icon = curated ?? (wanted ? loaded : undefined);
  return Icon ? (
    <Icon
      {...props}
      {...sourceAttributes}
      data-icon-library={reference.library}
      data-icon-name={reference.name}
    />
  ) : null;
}
