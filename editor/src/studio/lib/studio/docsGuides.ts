// The guides for duet code's Docs panel: not bundled into the editor (it's
// loaded with every page), but asked of duet dev when Docs first shows one;
// duet dev has them built in (duet/docs, /__duet/docs). Studio's own
// (studio/src/lib/studio/docsGuides.ts) bundles them instead. Ours, not synced.
import { getDocs } from "../../../host/channel";
import { parseDocsPage, type DocsPage } from "./docsMarkdown";

let loading: Promise<DocsPage[]> | undefined;

/** Every guide, in its order. */
export function loadGuides(): Promise<DocsPage[]> {
  loading ??= getDocs().then(
    (pages) => pages.map((page) => ({ ...parseDocsPage(page.file, ""), ...page })).sort((a, b) => a.order - b.order),
    (error) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}
