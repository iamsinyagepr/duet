import { analyzeSource, analyzeComponents } from "../../lib/studio/languageService";
import { type StudioExample, type StudioProject } from "../../lib/studio/types";



export type PreviewDocument = StudioExample | StudioProject;

/**
 * What a card's preview costs to build, kept per document: a listing is the
 * same object every time the catalogue opens (an edited project is a new one),
 * so a card scrolled past, or a catalogue opened again, isn't rebuilt.
 */
export type Built = {
  analysis: ReturnType<typeof analyzeSource>;
  components: ReturnType<typeof analyzeComponents>;
  shell?: ReturnType<typeof analyzeSource>;
};

export { default } from "../../console/components/studio/studio-card-preview/StudioCardPreview";

export { built, build } from "../../console/functions/studio/studio-card-preview/index";
