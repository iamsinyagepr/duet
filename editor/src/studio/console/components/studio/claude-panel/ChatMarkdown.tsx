// Synced from Upskale Studio (upskaleapp/src/console/components/studio/claude-panel/ChatMarkdown.tsx). Edit it there, then npm run sync.
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark, oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import { platform } from "../../../../platform";
import { useStudioTheme } from "../../../functions/studio/studio-hooks/index";

/**
 * Claude's replies as Markdown (GitHub's flavour: tables, task lists,
 * strikethrough), in the panel's own type. Raw HTML in a reply is shown as
 * text, never rendered: what a model writes isn't trusted markup. Links open
 * in the system browser, not inside the app.
 */
function markdownComponents(theme: "light" | "dark"): Components {
  return {
  h1: ({ children }) => <h3 className="mt-4 mb-2 text-base font-semibold first:mt-0">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-2 text-[15px] font-semibold first:mt-0">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1.5 text-sm font-semibold first:mt-0">{children}</h4>,
  h4: ({ children }) => <h4 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h4>,
  p: ({ children }) => <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 marker:text-steel">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 marker:text-steel">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-steel">{children}</del>,
  hr: () => <hr className="my-3 border-hairline" />,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-hairline pl-3 text-steel">{children}</blockquote>,
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        if (href && /^https?:\/\//.test(href)) void platform().openExternal(href);
      }}
      className="font-medium text-accent underline-offset-2 hover:underline"
    >
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded-lg border border-hairline">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-hairline bg-canvas px-2 py-1.5 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b border-hairline px-2 py-1.5 align-top last:border-b-0">{children}</td>,
  input: ({ checked }) => <input type="checkbox" checked={checked} readOnly disabled className="mr-1.5 align-middle" />,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children ?? "").replace(/\n$/, "");
    const language = /language-([\w-]+)/.exec(className ?? "")?.[1];
    // A fenced block (it has a language, or runs over lines); else inline code.
    if (language || text.includes("\n"))
      return (
        <SyntaxHighlighter
          language={language === "cdsl" ? "text" : (language ?? "text")}
          style={theme === "dark" ? oneDark : oneLight}
          className="my-2 overflow-x-auto rounded-lg border border-hairline bg-terminal p-3 text-[11.5px] leading-relaxed"
          customStyle={{ margin: 0 }}
          codeTagProps={{ style: { fontFamily: "inherit" } }}
        >
          {text}
        </SyntaxHighlighter>
      );
    return <code className="rounded bg-canvas px-1 py-0.5 font-mono text-[0.85em]">{text}</code>;
  },
  };
}

export function ChatMarkdown({ children }: { children: string }) {
  const theme = useStudioTheme();
  return (
    <div className="min-w-0 break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents(theme)} skipHtml>
        {children}
      </ReactMarkdown>
    </div>
  );
}
