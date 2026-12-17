// The guides (duet/docs/*.md) for Studio's Docs: bundled with Studio, each
// page a file of its own, loaded the first time Docs shows a guide. duet
// code's editor has its own (editor/src/studio/lib/studio/docsGuides.ts),
// which asks duet dev for them instead.
import { parseDocsPage, type DocsPage } from "./docsMarkdown";

const files = import.meta.glob("../../../../docs/*.md", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;

let loading: Promise<DocsPage[]> | undefined;

/** Every guide, in its order. */
export function loadGuides(): Promise<DocsPage[]> {
  loading ??= Promise.all(
    Object.entries(files)
      .filter(([file]) => !file.endsWith("/README.md"))
      .map(async ([file, load]) => parseDocsPage(file.slice(file.lastIndexOf("/") + 1), await load())),
  ).then((pages) => pages.sort((a, b) => a.order - b.order));
  return loading;
}
