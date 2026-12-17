// Synced from Duet Studio (studio/src/components/studio/studio-docs/DocsGuide.tsx). Edit it there, then npm run sync.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { MdContentCopy, MdOpenInNew } from "react-icons/md";
import { DOCS_SITE, docsBlocks, type DocsBlock, type DocsInline, type DocsPage } from "../../../lib/studio/docsMarkdown";
import { highlightedRuns } from "../../../lib/studio/editorLanguage";
import { loadGuides } from "../../../lib/studio/docsGuides";

/** The guides, once they've loaded: empty until then, and an error's words if they can't be. */
export function useGuides(): { guides: DocsPage[]; failed: string } {
  const [guides, setGuides] = useState<DocsPage[]>([]);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let live = true;
    loadGuides().then(
      (pages) => live && setGuides(pages),
      (error: unknown) => live && setFailed(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      live = false;
    };
  }, []);
  return { guides, failed };
}

/**
 * Where a guide's link goes: another guide ("/docs/cli"), the widget
 * reference ("/docs/reference"), or anywhere else, opened in a new tab.
 */
export type GuideLink = { guide: string; hash: string } | { reference: true } | { web: string };

export function guideLink(href: string): GuideLink {
  if (/^https?:/.test(href)) return { web: href };
  const [path, hash = ""] = href.split("#");
  if (path === "/docs/reference") return { reference: true };
  if (path === "/docs" || path.startsWith("/docs/")) return { guide: path, hash };
  return { web: DOCS_SITE + href };
}

function Code({ block }: { block: Extract<DocsBlock, { kind: "code" }> }) {
  const [copied, setCopied] = useState(false);
  const body = useMemo(
    () =>
      block.lang === "duet"
        ? highlightedRuns(block.code).map((run, i) => (run.className ? <span key={i} className={run.className}>{run.text}</span> : <Fragment key={i}>{run.text}</Fragment>))
        : block.code,
    [block],
  );
  const copy = async () => {
    // A command copies without its prompt.
    const text = block.lang === "sh" ? block.code.split("\n").filter((line) => !line.trimStart().startsWith("#")).map((line) => line.replace(/^\$ /, "")).join("\n") : block.code;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* no clipboard: the text can be selected */
    }
  };
  return (
    <div className="studio-docs-example studio-guide-code">
      <div>
        <span>{block.title ?? (block.lang === "sh" ? "Terminal" : block.lang === "duet" ? "Duet" : block.lang)}</span>
        <button type="button" aria-label="Copy code" onClick={copy}>
          <MdContentCopy aria-hidden="true" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{body}</code>
      </pre>
    </div>
  );
}

/** A guide, drawn: its headings, text, tables and code; its links go through onLink. */
export function DocsGuide({ page, onLink }: { page: DocsPage; onLink: (link: GuideLink) => void }) {
  const blocks = useMemo(() => docsBlocks(page.body), [page]);
  const inline = (children: DocsInline[]): ReactNode =>
    children.map((child, i) => {
      switch (child.kind) {
        case "text":
          return <Fragment key={i}>{child.text}</Fragment>;
        case "code":
          return <code key={i}>{child.text}</code>;
        case "kbd":
          return <kbd key={i}>{child.text}</kbd>;
        case "bold":
          return <strong key={i}>{inline(child.children)}</strong>;
        case "italic":
          return <em key={i}>{inline(child.children)}</em>;
        case "link": {
          const link = guideLink(child.href);
          const web = "web" in link;
          return (
            <a
              key={i}
              href={web ? link.web : DOCS_SITE + child.href}
              target={web ? "_blank" : undefined}
              rel={web ? "noreferrer" : undefined}
              onClick={(event) => {
                if (web) return;
                event.preventDefault();
                onLink(link);
              }}
            >
              {inline(child.children)}
            </a>
          );
        }
      }
    });
  const block = (item: DocsBlock, i: number): ReactNode => {
    switch (item.kind) {
      case "heading": {
        const Tag = `h${item.level}` as "h1";
        return (
          <Tag key={i} id={"guide-" + item.id}>
            {inline(item.children)}
          </Tag>
        );
      }
      case "paragraph":
        return <p key={i}>{inline(item.children)}</p>;
      case "list": {
        const Tag = item.ordered ? "ol" : "ul";
        return (
          <Tag key={i}>
            {item.items.map((entry, j) => (
              <li key={j}>{inline(entry)}</li>
            ))}
          </Tag>
        );
      }
      case "table":
        return (
          <div key={i} className="studio-docs-table-wrap">
            <table>
              <thead>
                <tr>
                  {item.head.map((cell, j) => (
                    <th key={j}>{inline(cell)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {item.rows.map((row, j) => (
                  <tr key={j}>
                    {row.map((cell, k) => (
                      <td key={k}>{inline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "code":
        return <Code key={i} block={item} />;
      case "note":
        return (
          <aside key={i} className="studio-guide-note">
            {item.children.map(block)}
          </aside>
        );
    }
  };
  return (
    <article className="studio-reference-article studio-guide">
      {blocks.map(block)}
      <a className="studio-guide-web" href={DOCS_SITE + page.path} target="_blank" rel="noreferrer">
        This page on the website <MdOpenInNew aria-hidden="true" />
      </a>
    </article>
  );
}
