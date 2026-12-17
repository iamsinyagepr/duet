// The guides: duet/docs/*.md, the one source the website, Duet Studio and
// duet code's Docs panel all read (studio/src/lib/studio/docsMarkdown.ts).
import { parseDocsPage, type DocsPage } from "../../studio/src/lib/studio/docsMarkdown";

const files = import.meta.glob("../../docs/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Every guide, in its order. */
export const GUIDES: DocsPage[] = Object.entries(files)
  .filter(([file]) => !file.endsWith("/README.md"))
  .map(([file, text]) => parseDocsPage(file.slice(file.lastIndexOf("/") + 1), text))
  .sort((a, b) => a.order - b.order);

export const guideFor = (path: string) => GUIDES.find((page) => page.path === path);
