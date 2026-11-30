/**
 * The rail's icons.
 *
 * **One flat set, drawn on the same 24px grid at the same 1.8 stroke**, so a
 * collapsed rail reads as a column of siblings rather than a ransom note. They
 * are outlines rather than glyphs for the same reason the rest of the app uses
 * hairlines: weight comes from the edge, not from a fill.
 *
 * Every one is `aria-hidden` — the label beside it is the accessible name, and
 * when the rail is collapsed that label moves to the link's `title` and
 * `aria-label` rather than into the drawing.
 */

export type IconProps = { className?: string };

export { GaugeIcon } from "../console/components/icons/GaugeIcon";
export { MenuIcon } from "../console/components/icons/MenuIcon";
export { StoreIcon } from "../console/components/icons/StoreIcon";
export { BrandIcon } from "../console/components/icons/BrandIcon";
export { StaffIcon } from "../console/components/icons/StaffIcon";
export { DriverIcon } from "../console/components/icons/DriverIcon";
export { OrdersIcon } from "../console/components/icons/OrdersIcon";
export { OrderingIcon } from "../console/components/icons/OrderingIcon";
export { ServerIcon } from "../console/components/icons/ServerIcon";
export { DeviceIcon } from "../console/components/icons/DeviceIcon";
export { MediaIcon } from "../console/components/icons/MediaIcon";
export { ModuleIcon } from "../console/components/icons/ModuleIcon";
export { SparkIcon } from "../console/components/icons/SparkIcon";
export { ThemeIcon } from "../console/components/icons/ThemeIcon";
export { AccountIcon } from "../console/components/icons/AccountIcon";
export { ProjectIcon } from "../console/components/icons/ProjectIcon";
export { LibraryIcon } from "../console/components/icons/LibraryIcon";
export { DocsIcon } from "../console/components/icons/DocsIcon";
export { UsageIcon } from "../console/components/icons/UsageIcon";
export { BillingIcon } from "../console/components/icons/BillingIcon";
export { StorefrontIcon } from "../console/components/icons/StorefrontIcon";

export { base } from "../console/constants/icons/index";
