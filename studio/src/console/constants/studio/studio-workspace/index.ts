export const CODE_ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];
export const CODE_ZOOM_KEY = "upskale.studio.code-zoom";
/** The Visual editor's canvas: a widget's cards ("properties") or the widget tree. */
export const CANVAS_MODE_KEY = "upskale.studio.canvas-mode";

export const METADATA_ID = "__metadata";
export const PREVIEW_DOCKED_KEY = "upskale.studio.preview-docked";
export const PREVIEW_FLOAT_KEY = "upskale.studio.preview-float";
export const PREVIEW_FOLDED_KEY = "upskale.studio.preview-folded";

/** Which workspace body each navigation item shows. */
export const WORKSPACE_VIEWS: Record<string, string | undefined> = {
  Editor: "editor",
  Config: "config",
  Docs: "docs",
  Dart: "dart",
  "Review release": "release",
};
