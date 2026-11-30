import { type PreviewMessage } from "../../lib/studio/previewChannel";


/** What the preview sends: a PreviewMessage without its `from`. */
export type Outgoing = PreviewMessage extends infer M ? (M extends { from: "preview" } ? Omit<M, "from"> : never) : never;

export { default } from "../../console/components/studio/detached-preview/DetachedPreview";
