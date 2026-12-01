import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { MdClose, MdFolderOpen, MdInsertDriveFile } from "react-icons/md";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import css from "react-syntax-highlighter/dist/esm/languages/prism/css";
import json from "react-syntax-highlighter/dist/esm/languages/prism/json";
import markup from "react-syntax-highlighter/dist/esm/languages/prism/markup";
import tsx from "react-syntax-highlighter/dist/esm/languages/prism/tsx";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";
import { oneDark, oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import { api } from "../../../../api/client";
import type { CreateStorefrontBuildRequest } from "../../../../api/types";
import { Problem } from "../../../../components/dashboard";
import { useStudioTheme } from "../../../functions/studio/studio-hooks/index";
import { ModalDrawer } from "../../drawer/ModalDrawer";

type Request = Pick<CreateStorefrontBuildRequest, "app_name" | "store_id" | "project">;

// The grammars the website's files need (tsx extends typescript, so it comes after).
for (const [name, grammar] of Object.entries({ css, json, markup, typescript, tsx })) {
  SyntaxHighlighter.registerLanguage(name, grammar);
}

/** Prism's language for a file; anything else is plain text. */
function language(name: string) {
  const extension = name.slice(name.lastIndexOf(".") + 1);
  return ({ tsx: "tsx", ts: "typescript", js: "typescript", json: "json", css: "css", html: "markup" } as Record<string, string>)[extension] ?? "text";
}

/** Pages first (what the business designed), then its components, then the rest. */
function rank(name: string) {
  if (name.startsWith("src/pages/")) return 0;
  if (name.startsWith("src/components/")) return 1;
  if (name === "src/main.tsx" || name === "src/theme.css") return 2;
  if (name.startsWith("src/studio/")) return 3;
  return 4;
}

/**
 * The storefront website's source, read only: the React project (Vite,
 * TanStack Router and Query) the Studio project compiles to, as Deploy would
 * build it now. Compiled when it opens, from the project as it stands, and
 * kept nowhere. Always React: what the web doesn't draw yet is listed as a
 * placeholder, and pages it can't build show their errors. Only a Dart
 * project's website is Flutter's.
 */
export function WebSource({ businessId, request, onClose }: { businessId: string; request: Request; onClose: () => void }) {
  const source = useQuery({
    queryKey: ["storefront-web-source", businessId, JSON.stringify(request)],
    queryFn: () => api.storefrontWebSource(businessId, request),
    retry: false,
    staleTime: Infinity,
  });
  const files = useMemo(
    () => [...(source.data?.files ?? [])].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)),
    [source.data],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const file = files.find((f) => f.name === picked) ?? files[0];
  const folders = useMemo(() => {
    const out: { folder: string; files: string[] }[] = [];
    for (const f of files) {
      const slash = f.name.lastIndexOf("/");
      const folder = slash < 0 ? "" : f.name.slice(0, slash);
      const group = out.find((g) => g.folder === folder) ?? out[out.push({ folder, files: [] }) - 1];
      group.files.push(f.name);
    }
    return out;
  }, [files]);
  // What can't be built, and what the web draws as a placeholder ("X isn't
  // drawn on the web yet."), each named once.
  const problems = useMemo(() => {
    const diagnostics = source.data?.diagnostics ?? [];
    const errors = [...new Set(diagnostics.filter((d) => d.severity === "error").map((d) => d.message))];
    const placeholders = [
      ...new Set(
        diagnostics
          .filter((d) => d.code === "WEB_INTEGRATION")
          .map((d) => d.message.replace(/ isn't (drawn|available) on the web yet\.$/, "")),
      ),
    ];
    return { errors, placeholders };
  }, [source.data]);
  const theme = useStudioTheme();
  return (
    <ModalDrawer label="Website source" onClose={onClose} wide>
      <header className="flex items-center gap-3 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Website source</h2>
          <p className="truncate text-xs text-steel">
            {source.data?.engine === "react"
              ? `React · Vite · TanStack Router and Query · ${files.length} files`
              : "As Deploy would build it now"}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto rounded-lg p-2 text-steel hover:bg-canvas hover:text-ink">
          <MdClose aria-hidden="true" />
        </button>
      </header>
      {source.isPending && <p className="p-4 text-xs text-steel">Compiling the website…</p>}
      {source.isError && (
        <div className="p-4">
          <Problem>{source.error.message}</Problem>
        </div>
      )}
      {source.data?.engine === "flutter" && (
        <div className="space-y-2 p-4 text-sm">
          <p>This website is built with Flutter web, so it has no React source.</p>
          {source.data.reason && <p className="text-xs text-steel">{source.data.reason}</p>}
        </div>
      )}
      {source.data?.engine === "react" && (problems.errors.length > 0 || problems.placeholders.length > 0) && (
        <div className="space-y-2 border-b border-hairline p-4 text-xs">
          {problems.errors.length > 0 && (
            <Problem>
              {files.length === 0 ? "The website can't be built yet: " : ""}
              {problems.errors.join(" ")}
            </Problem>
          )}
          {problems.placeholders.length > 0 && (
            <p className="text-steel">
              Shown as a placeholder on the website until the web draws it: {problems.placeholders.join(", ")}.
            </p>
          )}
        </div>
      )}
      {source.data?.engine === "react" && file && (
        <div className="grid min-h-0 flex-1 md:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="max-h-48 overflow-y-auto border-b border-hairline p-3 md:max-h-none md:border-b-0 md:border-r" aria-label="Files">
            {folders.map((group) => (
              <div key={group.folder} className="mb-3">
                {group.folder && (
                  <p className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-medium uppercase tracking-wide text-steel">
                    <MdFolderOpen aria-hidden="true" /> {group.folder}
                  </p>
                )}
                {group.files.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={name === file.name}
                    onClick={() => setPicked(name)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${name === file.name ? "bg-canvas text-ink" : "text-steel hover:bg-canvas hover:text-ink"}`}
                  >
                    <MdInsertDriveFile aria-hidden="true" className="shrink-0" />
                    <span className="truncate">{name.slice(name.lastIndexOf("/") + 1)}</span>
                  </button>
                ))}
              </div>
            ))}
          </aside>
          <div className="flex min-h-0 min-w-0 flex-col">
            <p className="border-b border-hairline px-4 py-2 font-mono text-xs text-steel">{file.name}</p>
            <div className="min-h-0 flex-1 overflow-auto bg-terminal">
              <SyntaxHighlighter
                language={language(file.name)}
                style={theme === "dark" ? oneDark : oneLight}
                showLineNumbers
                lineNumberStyle={{ minWidth: "3em", paddingRight: "1em", opacity: 0.45, userSelect: "none" }}
                customStyle={{ margin: 0, padding: "12px 0", background: "transparent", fontSize: 12.5, lineHeight: 1.6, minHeight: "100%" }}
                codeTagProps={{ style: { fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)" } }}
              >
                {file.content}
              </SyntaxHighlighter>
            </div>
          </div>
        </div>
      )}
    </ModalDrawer>
  );
}
