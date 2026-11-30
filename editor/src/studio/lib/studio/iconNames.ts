// Synced from Upskale Studio (upskaleapp/src/lib/studio/iconNames.ts). Edit it there, then npm run sync.
/**
 * Any icon of a library, by its name, with no list of them: each library's
 * names are its packages' own, so a name is turned into the glyph each
 * package has for it, and the packages (react-icons on the website and in
 * the preview, Flutter's Icons, lucide_icons_flutter and bootstrap_icons in
 * the app) say which exist.
 *
 *   MaterialIcons.local_pizza   Flutter's name     MdLocalPizza, Icons.local_pizza
 *   MaterialIcons.home_outlined (its outline)      MdOutlineHome, Icons.home_outlined
 *   FeatherIcons.shoppingBag    Lucide's (Feather's fork, as the app draws it)
 *                                                  LuShoppingBag, LucideIcons.shoppingBag
 *   BootstrapIcons.bag_fill     Bootstrap's        BsBagFill, BootstrapIcons.bag_fill
 *
 * The curated names (Icons.cart, BootstrapIcons.cart…, in iconCatalog.ts)
 * come first: they mean the same thing in every library.
 */
export type IconFamily = "MaterialIcons" | "FeatherIcons" | "BootstrapIcons";

/** What a family's names look like: an identifier, as Dart has it. */
const SHAPES: Record<IconFamily, RegExp> = {
  MaterialIcons: /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/,
  FeatherIcons: /^[a-z][a-zA-Z0-9]*$/,
  BootstrapIcons: /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/,
};

export const isIconFamily = (family: string): family is IconFamily => Object.hasOwn(SHAPES, family);

/** Whether <family>.<name> is an icon's name (its package decides whether it draws one). */
export const isIconName = (family: string, name: string | undefined): boolean =>
  isIconFamily(family) && typeof name === "string" && SHAPES[family].test(name);

const pascal = (snake: string) =>
  snake
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

/** Its react-icons component: MdLocalPizza, LuShoppingBag, BsBagFill. */
export function webGlyph(family: IconFamily, name: string): string {
  if (family === "FeatherIcons") return "Lu" + name.charAt(0).toUpperCase() + name.slice(1);
  if (family === "BootstrapIcons") return "Bs" + pascal(name);
  const outlined = /^(.+)_outlined$/.exec(name);
  return outlined ? "MdOutline" + pascal(outlined[1]) : "Md" + pascal(name);
}

/** Where react-icons keeps a family's glyphs. */
export const webPackage = (family: IconFamily): string =>
  ({ MaterialIcons: "react-icons/md", FeatherIcons: "react-icons/lu", BootstrapIcons: "react-icons/bs" })[family];

/** Its glyph in the Flutter app: Icons.local_pizza, LucideIcons.shoppingBag, BootstrapIcons.bag_fill. */
export const dartGlyph = (family: IconFamily, name: string): string =>
  ({ MaterialIcons: "Icons.", FeatherIcons: "LucideIcons.", BootstrapIcons: "BootstrapIcons." })[family] + name;

/** A react-icons component's name as Duet names it, or undefined when Duet can't (it starts with a digit). */
export function iconNameOf(family: IconFamily, glyph: string): string | undefined {
  const bare = glyph.replace(/^(Md|Lu|Bs)/, "");
  if (!/^[A-Z]/.test(bare)) return undefined;
  if (family === "FeatherIcons") return bare.charAt(0).toLowerCase() + bare.slice(1);
  const snake = (text: string) =>
    text
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/([a-zA-Z])([0-9])/g, "$1_$2")
      .toLowerCase();
  if (family === "MaterialIcons") {
    const outline = /^Outline([A-Z].*)$/.exec(bare);
    return outline ? snake(outline[1]) + "_outlined" : snake(bare);
  }
  return snake(bare);
}
