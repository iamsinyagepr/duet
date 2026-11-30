// Duet's Markdown(text:): the small part of Markdown it reads, as Studio's
// preview and the website read it. The website has this same file (duet:
// web/runtime/src/studio/markdown.ts) and the Flutter runtime the same rules
// in Dart (dartRuntime.ts, studioMarkdownBlocks): change all three.
//
// Blocks: # to ### headings, - or * lists, 1. lists, and paragraphs (lines
// run together, a blank line between). Inside them: **bold**, *italic* or
// _italic_, `code` and [words](address).

/** A run of text and how it's drawn. */
export interface MarkdownSpan {
  text: string;
  bold?: true;
  italic?: true;
  code?: true;
  href?: string;
}

export type MarkdownBlock =
  | { kind: "h1" | "h2" | "h3" | "p"; spans: MarkdownSpan[] }
  | { kind: "ul" | "ol"; items: MarkdownSpan[][] };

const INLINE = /\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** A line's spans. */
export function markdownSpans(line: string): MarkdownSpan[] {
  const spans: MarkdownSpan[] = [];
  let at = 0;
  for (const match of line.matchAll(INLINE)) {
    if (match.index > at) spans.push({ text: line.slice(at, match.index) });
    if (match[1] != null) spans.push({ text: match[1], bold: true });
    else if (match[2] != null) spans.push({ text: match[2], italic: true });
    else if (match[3] != null) spans.push({ text: match[3], italic: true });
    else if (match[4] != null) spans.push({ text: match[4], code: true });
    else spans.push({ text: match[5], href: match[6] });
    at = match.index + match[0].length;
  }
  if (at < line.length) spans.push({ text: line.slice(at) });
  return spans;
}

/** Markdown's blocks, in order. */
export function markdownBlocks(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "p", spans: markdownSpans(paragraph.join(" ")) });
    paragraph = [];
  };
  for (const raw of source.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading) {
      flush();
      blocks.push({ kind: ("h" + heading[1].length) as "h1" | "h2" | "h3", spans: markdownSpans(heading[2]) });
    } else if (bullet || numbered) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const item = markdownSpans((bullet ?? numbered)![1]);
      const last = blocks[blocks.length - 1];
      if (last && last.kind === kind) last.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}
