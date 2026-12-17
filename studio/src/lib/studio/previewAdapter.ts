import type { ReferenceEntry } from "./registry";
import { analyzeSource, type SharedLib, type SourceAnalysis } from "./languageService";
import { literalValue } from "./parser";
import { evaluate } from "./evaluator";
import { resolveVariant } from "./variants";
import type { PreviewSettings, StudioExample } from "./types";
export interface StudioPreviewAdapter {
  mode: "local-source";
  analyze(
    source: string,
    components?: ReadonlyMap<string, ReferenceEntry>,
    currentComponent?: string,
    /** A page's imports, as names it may read (pageData's importScope). */
    data?: Record<string, string>,
    /** The project's lib.duet (with its packages' lets): in scope, and in the preview. */
    lib?: SharedLib,
  ): SourceAnalysis;
  variant(analysis: SourceAnalysis, settings: PreviewSettings): string;
}
export const sourcePreviewAdapter: StudioPreviewAdapter = {
  mode: "local-source",
  analyze: analyzeSource,
  variant: (analysis, settings) => {
    if (
      analysis.variants.some(
        (variant) => literalValue(variant.args.id) === settings.variant,
      )
    )
      return settings.variant;
    const context = {
      width:
        settings.device === "mobile"
          ? 375
          : settings.device === "tablet"
            ? 768
            : 1200,
      steps: 0,
    };
    const scope = {
      options: {
        ...Object.fromEntries(
          analysis.options.map((option) => [
            String(literalValue(option.args.name)),
            evaluate(option.args.default, {}, context),
          ]),
        ),
        ...settings.values,
      },
      state: Object.fromEntries(
        [...analysis.states].map(([name, expr]) => [
          name,
          evaluate(expr, {}, context),
        ]),
      ),
    };
    try {
      const variant = resolveVariant(
        analysis.variants,
        evaluate(analysis.root?.args.defaultVariant, scope, context),
      );
      return String(literalValue(variant?.args.id) ?? "");
    } catch {
      return String(literalValue(analysis.variants[0]?.args.id) ?? "");
    }
  },
};
export function fixtureVariants(
  example: StudioExample,
): { id: string; label: string }[] {
  return example.variants.map((id) => ({ id, label: id }));
}
