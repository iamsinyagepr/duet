import { platform } from "../platform";



export type Frame = NonNullable<ReturnType<typeof platform>["windowFrame"]>;

export type Os = "windows" | "mac" | "linux";

export { DesktopFrame } from "../console/components/desktop-title-bar/DesktopFrame";
export { WindowControls } from "../console/components/desktop-title-bar/WindowControls";

export { moveWindowFrom, useMaximized, titleBarOs } from "../console/functions/desktop-title-bar/index";
