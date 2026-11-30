/**
 * Which app this is: Duet Studio, on the web and on the desktop (the desktop
 * shell carries the same name: src-tauri/src/edition.rs). Kept as an edition
 * so code shared with the Duet tools can tell where it runs.
 */
export type Edition = "studio";

export const EDITION: Edition = "studio";

export const APP_NAME = "Duet Studio";

/** Studio is this app: never somewhere else. */
export const STUDIO_ELSEWHERE = false;

/** Where the app opens. */
export const HOME = "/" as const;
