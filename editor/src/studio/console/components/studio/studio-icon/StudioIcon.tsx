// Synced from Upskale Studio (upskaleapp/src/console/components/studio/studio-icon/StudioIcon.tsx). Edit it there, then npm run sync.
import { useEffect, useState } from "react";
import type { IconBaseProps, IconType } from "react-icons";
import { type IconFamily, isIconName, webGlyph } from "../../../../lib/studio/iconNames";
import { type IconLibrary, iconLibraries, iconReference } from "../../../../lib/studio/projectConfig";
import { sets } from "../../../constants/studio/studio-icon/index";

type IconSet = Record<string, IconType>;
const loadedSets: Partial<Record<IconLibrary, IconSet>> = {};
const loadingSets: Partial<Record<IconLibrary, Promise<IconSet>>> = {};
/**
 * A library's whole react-icons set (Material, Lucide for Feather,
 * Bootstrap), fetched the first time it's needed: every icon it has.
 */
export function loadIconSet(library: IconLibrary): Promise<IconSet> {
  return (loadingSets[library] ??= (
    library === "material" ? import("react-icons/md") : library === "feather" ? import("react-icons/lu") : import("react-icons/bs")
  ).then((set) => (loadedSets[library] = set as unknown as IconSet)));
}
/** A library's set, if it's been fetched. */
export const loadedIconSet = (library: IconLibrary): IconSet | undefined => loadedSets[library];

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
  // Any of the library's own (MaterialIcons.local_pizza, FeatherIcons.shoppingBag): its set, loaded once.
  const family = iconLibraries[reference.library].namespace as IconFamily;
  const wanted = !curated && isIconName(family, reference.name) ? webGlyph(family, reference.name) : "";
  const [loaded, setLoaded] = useState<IconType | undefined>(() => (wanted ? loadedIconSet(reference.library)?.[wanted] : undefined));
  useEffect(() => {
    if (!wanted || loadedIconSet(reference.library)?.[wanted] === loaded) return;
    let live = true;
    void loadIconSet(reference.library).then((set) => {
      if (live) setLoaded(() => set[wanted]);
    });
    return () => {
      live = false;
    };
  }, [wanted, loaded, reference.library]);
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
