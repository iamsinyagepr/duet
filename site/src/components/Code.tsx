import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/**
 * Duet highlighted as the VS Code grammar does it (editors/vscode/syntaxes):
 * blocks, widgets, parameters, typed data, tokens, strings with ${…}.
 */
const BLOCKS = new Set(["Page", "Component", "usingServer", "usingClient", "Options", "State", "Parts", "Build", "Variants"]);

const LEXER =
  /(\/\/[^\n]*)|("(?:[^"\\]|\\.)*")|(\b[a-z][A-Za-z0-9_]*)(<)([A-Z][A-Za-z0-9_<>]*(?:\[\])?)(>)|(\b[A-Za-z_][A-Za-z0-9_]*)(\s*:)(?!\/)|(\b[A-Z][A-Za-z0-9_]*\.[a-z][A-Za-z0-9_]*)(?=\s*\()|(\b[A-Za-z_][A-Za-z0-9_]*)(?=\s*\()|(\b[A-Z][A-Za-z0-9_]*\.[a-z][A-Za-z0-9_]*\b)|(\b\d+(?:\.\d+)?\b)|(\btrue\b|\bfalse\b)/g;
const JSON_LEXER =
  /("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
const LUA_LEXER =
  /(--[^\n]*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b(?:and|break|do|else|elseif|end|false|for|function|if|in|local|nil|not|or|repeat|return|then|true|until|while)\b)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_.]*)(?=\s*\()|([A-Za-z_][A-Za-z0-9_]*)(?=\s*=)/g;
const SHELL_LEXER =
  /(#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(?<![\w@/.-])(--?[A-Za-z][A-Za-z0-9-]*)|(?<![\w@/.-])(npm|npx|duet|go|cd|node|pnpm|yarn)\b|\b(\d+(?:\.\d+)?)\b/g;

function string(text: string, key: number): ReactNode {
  // ${…} inside a string: the expression highlighted, the rest a string.
  const parts: ReactNode[] = [];
  let at = 0;
  let i = 0;
  for (const match of text.matchAll(/\$\{([^}]*)\}/g)) {
    if (match.index! > at) parts.push(<span key={i++} className="t-string">{text.slice(at, match.index)}</span>);
    parts.push(<span key={i++} className="t-token">{"${"}</span>, ...duet(match[1], i++), <span key={i++} className="t-token">{"}"}</span>);
    at = match.index! + match[0].length;
  }
  if (at < text.length) parts.push(<span key={i++} className="t-string">{text.slice(at)}</span>);
  return <span key={key}>{parts}</span>;
}

function duet(source: string, base = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let k = base * 1000;
  for (const m of source.matchAll(LEXER)) {
    if (m.index! > at) out.push(source.slice(at, m.index));
    if (m[1]) out.push(<span key={k++} className="t-comment">{m[1]}</span>);
    else if (m[2]) out.push(string(m[2], k++));
    else if (m[3])
      out.push(
        <span key={k++} className="t-param">{m[3]}</span>,
        m[4],
        <span key={k++} className="t-type">{m[5]}</span>,
        m[6],
      );
    else if (m[7]) out.push(<span key={k++} className="t-param">{m[7]}</span>, m[8]);
    else if (m[9]) out.push(<span key={k++} className="t-widget">{m[9]}</span>);
    else if (m[10]) out.push(<span key={k++} className={BLOCKS.has(m[10]) ? "t-block" : "t-widget"}>{m[10]}</span>);
    else if (m[11]) out.push(<span key={k++} className="t-token">{m[11]}</span>);
    else if (m[12] || m[13]) out.push(<span key={k++} className="t-number">{m[0]}</span>);
    at = m.index! + m[0].length;
  }
  if (at < source.length) out.push(source.slice(at));
  return out;
}

export function highlightDuet(source: string): ReactNode[] {
  return duet(source);
}

function json(source: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let key = 0;
  for (const match of source.matchAll(JSON_LEXER)) {
    if (match.index! > at) out.push(source.slice(at, match.index));
    const className = match[1] ? "t-json-key" : match[2] ? "t-json-string" : match[3] ? "t-json-number" : "t-json-literal";
    out.push(<span key={key++} className={className}>{match[0]}</span>);
    at = match.index! + match[0].length;
  }
  if (at < source.length) out.push(source.slice(at));
  return out;
}

function lua(source: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let key = 0;
  for (const match of source.matchAll(LUA_LEXER)) {
    if (match.index! > at) out.push(source.slice(at, match.index));
    const className = match[1]
      ? "t-comment"
      : match[2]
        ? "t-string"
        : match[3]
          ? "t-block"
          : match[4]
            ? "t-number"
            : match[5]
              ? "t-widget"
              : "t-param";
    out.push(<span key={key++} className={className}>{match[0]}</span>);
    at = match.index! + match[0].length;
  }
  if (at < source.length) out.push(source.slice(at));
  return out;
}

function tree(source: string): ReactNode[] {
  return source.split("\n").flatMap((line, index, lines) => {
    const newline = index < lines.length - 1 ? "\n" : "";
    if (!line.trim()) return [line + newline];
    const entry = /^(\s*)(\S+)(\s{2,})(.*)$/.exec(line);
    if (entry)
      return [
        entry[1],
        <span key={`${index}-path`} className="t-type">{entry[2]}</span>,
        entry[3],
        <span key={`${index}-description`} className="t-comment">{entry[4]}</span>,
        newline,
      ];
    const path = /^(\s*)(\S.*)$/.exec(line)!;
    return [path[1], <span key={`${index}-path`} className="t-type">{path[2]}</span>, newline];
  });
}

function shell(source: string): ReactNode[] {
  return source.split("\n").flatMap((line, i, all) => {
    const nl = i < all.length - 1 ? "\n" : "";
    const content = line.startsWith("$ ") ? line.slice(2) : line;
    const parts: ReactNode[] = [];
    if (line.startsWith("$ ")) parts.push(<span key={`${i}-prompt`} className="t-prompt">$ </span>);
    let at = 0;
    let token = 0;
    for (const match of content.matchAll(SHELL_LEXER)) {
      if (match.index! > at) parts.push(content.slice(at, match.index));
      const className = match[1] ? "t-comment" : match[2] ? "t-string" : match[3] ? "t-param" : match[4] ? "t-block" : "t-number";
      parts.push(<span key={`${i}-${token++}`} className={className}>{match[0]}</span>);
      at = match.index! + match[0].length;
    }
    if (at < content.length) parts.push(content.slice(at));
    parts.push(nl);
    return parts;
  });
}

export function Code({
  children,
  lang = "duet",
  title,
}: {
  children: string;
  lang?: "duet" | "sh" | "json" | "lua" | "tree" | "text";
  title?: string;
}) {
  const source = children.replace(/^\n/, "").replace(/\n\s*$/, "");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // Commands copy without their prompts.
    const text = lang === "sh" ? source.split("\n").filter((l) => !l.trimStart().startsWith("#")).map((l) => l.replace(/^\$ /, "")).join("\n") : source;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* no clipboard: nothing to say */
    }
  };
  const body =
    lang === "duet"
      ? duet(source)
      : lang === "sh"
        ? shell(source)
        : lang === "json"
          ? json(source)
          : lang === "lua"
            ? lua(source)
            : lang === "tree"
              ? tree(source)
              : source;
  const button = (
    <button type="button" className="copy" onClick={copy} aria-label="Copy code">
      <Icon name={copied ? "check" : "copy"} />
      {copied ? "Copied" : "Copy"}
    </button>
  );
  return (
    <div className="code">
      <div className={`code-title${title ? "" : " code-title-actions"}`}>
        {title && <span>{title}</span>}
        {button}
      </div>
      <pre>
        <code>{body}</code>
      </pre>
    </div>
  );
}
