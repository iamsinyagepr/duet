// Synced from Duet Studio (studio/src/lib/studio/docsMarkdown.ts). Edit it there, then npm run sync.
// Duet's guides (duet/docs/*.md) read into blocks, for the three places that
// show them: the website (site/), Studio's Docs and duet code's Docs panel.
// Each draws the blocks its own way. The Markdown is a small part of it:
//
//   front matter   between --- lines: path, nav, group, title, description, order
//   blocks         # to #### headings, paragraphs, - lists, 1. lists, | tables |,
//                  ```lang title="file" code blocks, and > notes (blocks themselves)
//   inline         **bold**, *italic*, `code` (``a `b` c``), [words](address),
//                  <kbd>Key</kbd>, and \ before a character to write it as it is
//
// docs/docs.go reads the front matter the same way (Go: duet dev serves the
// pages, and the test that checks each guide's Duet).

/**
 * Opens Docs where something is explained: a widget's reference (search: its
 * name) or a guide (guide: "/docs/best-practices#use-the-theme-s-tokens").
 * Asked of whatever shows Docs here (Studio's workspace, duet code's editor),
 * which listens for OPEN_DOCS on this window: a hover card or a hint can ask
 * without knowing which.
 */
export const OPEN_DOCS = "duet-open-docs";
export interface DocsPlace {
  search?: string;
  guide?: string;
}
export function openDocs(place: DocsPlace) {
  window.dispatchEvent(new CustomEvent<DocsPlace>(OPEN_DOCS, { detail: place }));
}

/** The website, where the guides are published: a page's path goes after it. */
export const DOCS_SITE = "https://iamsinyagepr.github.io/duet";

export interface DocsPage {
  path: string;
  nav: string;
  group: string;
  title: string;
  description: string;
  order: number;
  /** Its file in docs/: index.md. */
  file: string;
  body: string;
}

export type DocsInline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "kbd"; text: string }
  | { kind: "bold" | "italic"; children: DocsInline[] }
  | { kind: "link"; href: string; children: DocsInline[] };

export type DocsBlock =
  | { kind: "heading"; level: 1 | 2 | 3 | 4; id: string; children: DocsInline[] }
  | { kind: "paragraph"; children: DocsInline[] }
  | { kind: "list"; ordered: boolean; items: DocsInline[][] }
  | { kind: "table"; head: DocsInline[][]; rows: DocsInline[][][] }
  | { kind: "code"; lang: string; title?: string; code: string }
  | { kind: "note"; children: DocsBlock[] };

/** A page's file read: its front matter and its body. */
export function parseDocsPage(file: string, text: string): DocsPage {
  text = text.replace(/\r\n/g, "\n");
  const page: DocsPage = { path: "", nav: "", group: "", title: "", description: "", order: 0, file, body: text };
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return page;
  for (const line of match[1].split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    let value = line.slice(colon + 1).trim();
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        /* as written */
      }
    }
    if (key === "order") page.order = Number(value) || 0;
    else if (key === "path" || key === "nav" || key === "group" || key === "title" || key === "description") page[key] = value;
  }
  page.body = text.slice(match[0].length).replace(/^\n+/, "");
  return page;
}

/** A heading's id, for a link to it: "Say how it lays out" → "say-how-it-lays-out". */
export function docsSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The words of some inline Markdown, without its marks: for headings' ids and search. */
export function docsText(children: DocsInline[]): string {
  return children.map((child) => ("text" in child ? child.text : docsText(child.children))).join("");
}

/** A line's inline Markdown. */
export function docsInline(source: string): DocsInline[] {
  const out: DocsInline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ kind: "text", text });
    text = "";
  };
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === "\\" && i + 1 < source.length) {
      text += source[i + 1];
      i += 2;
      continue;
    }
    if (c === "`") {
      let ticks = 0;
      while (source[i + ticks] === "`") ticks++;
      const fence = "`".repeat(ticks);
      const end = source.indexOf(fence, i + ticks);
      if (end > 0) {
        flush();
        let code = source.slice(i + ticks, end);
        if (ticks > 1 && code.startsWith(" ") && code.endsWith(" ")) code = code.slice(1, -1);
        out.push({ kind: "code", text: code });
        i = end + ticks;
        continue;
      }
    }
    if (source.startsWith("<kbd>", i)) {
      const end = source.indexOf("</kbd>", i);
      if (end > 0) {
        flush();
        out.push({ kind: "kbd", text: source.slice(i + 5, end) });
        i = end + 6;
        continue;
      }
    }
    if (source.startsWith("**", i)) {
      const end = closing(source, "**", i + 2);
      if (end > 0) {
        flush();
        out.push({ kind: "bold", children: docsInline(source.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (c === "*" && source[i + 1] !== " ") {
      const end = closing(source, "*", i + 1);
      if (end > 0) {
        flush();
        out.push({ kind: "italic", children: docsInline(source.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (c === "[") {
      const end = closing(source, "]", i + 1);
      if (end > 0 && source[end + 1] === "(") {
        const close = source.indexOf(")", end + 2);
        if (close > 0) {
          flush();
          out.push({ kind: "link", href: source.slice(end + 2, close), children: docsInline(source.slice(i + 1, end)) });
          i = close + 1;
          continue;
        }
      }
    }
    text += c;
    i++;
  }
  flush();
  return out;
}

/** Where `mark` closes after `from`, skipping \-escapes and `code`: -1 if it doesn't. */
function closing(source: string, mark: string, from: number): number {
  for (let i = from; i < source.length; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === "`") {
      const end = source.indexOf("`", i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (source.startsWith(mark, i) && (mark !== "*" || source[i + 1] !== "*")) return i;
  }
  return -1;
}

/** A table row's cells: | a | b \| c | → ["a", "b | c"] (as GitHub's: \| is a | even in `code`). */
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const out: string[] = [];
  let cell = "";
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === "\\" && inner[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (inner[i] === "|") {
      out.push(cell.trim());
      cell = "";
    } else cell += inner[i];
  }
  out.push(cell.trim());
  return out;
}

/** A page's body as blocks. */
export function docsBlocks(body: string): DocsBlock[] {
  const blocks: DocsBlock[] = [];
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", children: docsInline(paragraph.join(" ")) });
    paragraph = [];
  };
  const ids = new Map<string, number>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^```([a-z]*)(?:\s+title="([^"]*)")?\s*$/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && lines[i] !== "```"; i++) code.push(lines[i]);
      blocks.push({ kind: "code", lang: fence[1] || "text", ...(fence[2] ? { title: fence[2] } : {}), code: code.join("\n") });
      continue;
    }
    if (/^>( |$)/.test(line)) {
      flush();
      const quoted: string[] = [];
      for (; i < lines.length && /^>( |$)/.test(lines[i]); i++) quoted.push(lines[i].replace(/^> ?/, ""));
      i--;
      blocks.push({ kind: "note", children: docsBlocks(quoted.join("\n")) });
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const children = docsInline(heading[2]);
      let id = docsSlug(docsText(children));
      const seen = ids.get(id) ?? 0;
      ids.set(id, seen + 1);
      if (seen) id += "-" + seen;
      blocks.push({ kind: "heading", level: heading[1].length as 1 | 2 | 3 | 4, id, children });
      continue;
    }
    if (/^\s*\|/.test(line)) {
      flush();
      const rows: string[] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(lines[i]);
      i--;
      const [head, , ...rest] = rows;
      blocks.push({
        kind: "table",
        head: cells(head).map(docsInline),
        rows: rest.map((row) => cells(row).map(docsInline)),
      });
      continue;
    }
    const item = /^([-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const ordered = !/^[-*]$/.test(item[1]);
      const items: DocsInline[][] = [];
      for (; i < lines.length; i++) {
        const next = /^([-*]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (next) items.push(docsInline(next[2]));
        else if (/^\s+\S/.test(lines[i]) && items.length) items[items.length - 1].push({ kind: "text", text: " " }, ...docsInline(lines[i].trim()));
        else break;
      }
      i--;
      blocks.push({ kind: "list", ordered, items });
      continue;
    }
    if (!line.trim()) flush();
    else paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

/** The pages in their order, with the words each one says, for search. */
export function docsSearchText(page: DocsPage): string {
  return `${page.nav} ${page.title} ${page.description} ${page.body}`.toLowerCase();
}
