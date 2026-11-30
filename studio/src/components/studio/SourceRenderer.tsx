import type { PageDataImport } from "../../lib/studio/pageData";
import type { SourceSelection } from "../../lib/studio/sourceTree";
import { type StudioConfig } from "../../lib/studio/projectConfig";
import { type FormApi } from "./SourceInputs";
import { stateStoreKey, formControllerKey } from "../../console/constants/studio/source-state/index";
import { type StateStore } from "./sourceState";
import { Component, type ReactNode } from "react";
import { type Scope } from "../../lib/studio/evaluator";
import type { SourceAnalysis } from "../../lib/studio/languageService";
import type { PreviewSettings } from "../../lib/studio/types";

export class RenderBoundary extends Component<
  { children: ReactNode },
  { error: string }
> {
  state = { error: "" };
  static getDerivedStateFromError(error: unknown) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "Preview could not be rendered.",
    };
  }
  render() {
    return this.state.error ? (
      <div className="studio-preview-error" role="alert">
        {this.state.error}
      </div>
    ) : (
      this.props.children
    );
  }
}
export interface Props {
  documentId?: string;
  selectedSource?: SourceSelection;
  config?: StudioConfig;
  height?: number;
  components?: Record<string, SourceAnalysis>;
  componentVariants?: Record<string, string>;
  analysis: SourceAnalysis;
  settings: PreviewSettings;
  width: number;
  /** The page's Data settings: run, and read by name over the built-ins. */
  pageData?: PageDataImport[];
}
export type RuntimeScope = Scope & {
  [stateStoreKey]?: StateStore;
  [formControllerKey]?: FormApi;
};

export { default } from "../../console/components/studio/source-renderer/SourceRenderer";

export { key, bounded, boxShadow, textShadow, anchorSide, tokenColor, stateDefaults } from "../../console/functions/studio/source-renderer/index";
export { weights, anchors, productDefinition } from "../../console/constants/studio/source-renderer/index";
