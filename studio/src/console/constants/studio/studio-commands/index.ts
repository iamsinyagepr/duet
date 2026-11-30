/**
 * Shortcuts are read once (StudioWorkspace) and handed to whichever part of
 * the Studio does the work (the canvas zooms, the tree deletes…) as a window
 * event, so no part needs a reference to another.
 */
export const EVENT = "studio-command";
