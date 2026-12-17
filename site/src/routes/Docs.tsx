import { Fragment, type ReactNode } from "react";
import { Code } from "../components/Code";
import { url } from "../base";
import { docsBlocks, type DocsBlock, type DocsInline, type DocsPage } from "../../../studio/src/lib/studio/docsMarkdown";

// A guide (duet/docs/*.md) as the site draws it: its code blocks highlighted
// by Code, its links to the site's own pages under the site's folder.

const LANGS = new Set(["duet", "sh", "json", "lua", "tree", "text"]);

function inline(children: DocsInline[]): ReactNode {
  return children.map((child, i) => {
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
      case "link":
        return (
          <a key={i} href={child.href.startsWith("/") ? url(child.href) : child.href}>
            {inline(child.children)}
          </a>
        );
    }
  });
}

function block(item: DocsBlock, i: number, intro: boolean): ReactNode {
  switch (item.kind) {
    case "heading": {
      const Tag = `h${item.level}` as "h1";
      return (
        <Tag key={i} id={item.level > 1 ? item.id : undefined}>
          {inline(item.children)}
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p key={i} className={intro ? "intro" : undefined}>
          {inline(item.children)}
        </p>
      );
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
        <table key={i}>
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
      );
    case "code":
      return (
        <Code key={i} lang={(LANGS.has(item.lang) ? item.lang : "text") as "text"} title={item.title}>
          {item.code}
        </Code>
      );
    case "note":
      return (
        <div key={i} className="note">
          {item.children.map((child, j) => block(child, j, false))}
        </div>
      );
  }
}

/** A guide's body, drawn: the paragraph after its title is its intro. */
export function DocsArticle({ page }: { page: DocsPage }) {
  const blocks = docsBlocks(page.body);
  const afterTitle = (i: number) => {
    const before = blocks[i - 1];
    return before?.kind === "heading" && before.level === 1;
  };
  return <>{blocks.map((item, i) => block(item, i, item.kind === "paragraph" && afterTitle(i)))}</>;
}
