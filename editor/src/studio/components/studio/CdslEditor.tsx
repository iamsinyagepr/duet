// Synced from Upskale Studio (upskaleapp/src/components/studio/CdslEditor.tsx). Edit it there, then npm run sync.
/** From the code navigator: back to the cursor, fold or unfold everything. */
export interface CodeCommand {
  kind: "cursor" | "foldAll" | "unfoldAll";
  nonce: number;
}
export interface SourceRange {
  from: number;
  to: number;
  nonce: number;
  focus?: boolean;
}

export { default } from "../../console/components/studio/cdsl-editor/CdslEditor";

export { minimalChange } from "../../console/functions/studio/cdsl-editor/index";
export { highlightSource, sourceHighlight } from "../../console/constants/studio/cdsl-editor/index";
