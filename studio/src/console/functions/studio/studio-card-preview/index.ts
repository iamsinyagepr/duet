import { analyzeSource, analyzeComponents } from "../../../../lib/studio/languageService";
import { componentReferences } from "../../../../lib/studio/projectComponents";
import type { Built, PreviewDocument } from "../../../../components/studio/StudioCardPreview";

export const built = new WeakMap<object, Built>();

export function build(example: PreviewDocument, source: string): Built {
  const cached = built.get(example);
  if (cached) return cached;
  const references = componentReferences(example.componentSources);
  const result: Built = {
    analysis: analyzeSource(source, references),
    components: analyzeComponents(example.componentSources),
    shell:
      example.shellSource && !example.componentSources?.SharedHeader
        ? analyzeSource(example.shellSource, references)
        : undefined,
  };
  built.set(example, result);
  return result;
}
