import { pageDataProblem } from "./pageData";
import { validAppFiles, SHELL_ID } from "./appFiles";
import type { StudioPage, StudioProject } from "./types";

export function pageIdFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
export function routeShape(path: string): string {
  return path.replace(/\$[A-Za-z][A-Za-z0-9_]*/g, "$param");
}
/** The not-found page's path: it opens for any address no other page has. */
export const NOT_FOUND_PATH = "*";
export function validPagePath(path: string): boolean {
  if (path === "/" || path === NOT_FOUND_PATH) return true;
  if (path.length > 200 || !path.startsWith("/")) return false;
  const segments = path.slice(1).split("/");
  const params = segments.filter((segment) => segment.startsWith("$"));
  return (
    new Set(params).size === params.length &&
    segments.every(
      (segment) =>
        segment !== "." &&
        segment !== ".." &&
        /^(?:[A-Za-z0-9._~-]+|\$[A-Za-z][A-Za-z0-9_]*)$/.test(segment),
    )
  );
}
/** A new page: a Page (pageModel.ts) at its path, with a heading to start from. */
export function newPageSource(
  id: string,
  name: string,
  sharedHeader: boolean,
  path = "/" + id,
): string {
  return `Page(
  name: ${JSON.stringify(name)},
  route: Route(path: ${JSON.stringify(path)}),
  build: Scaffold(body: ScrollView(child: Column(gap: Space.md, padding: Space.md, children: [
    ${sharedHeader ? "SharedHeader()," : ""}
    Text(child: ${JSON.stringify(name)}, role: TextRole.heading, size: FontSize.xl),
  ]))),
)
`;
}
export function upsertProjectPage(
  project: StudioProject,
  page: StudioPage,
  editing: boolean,
  start: boolean,
): StudioProject {
  const pages = project.pages ?? [
    { id: "main", name: project.name, path: "/", source: project.source },
  ];
  if (!/^[a-z][a-z0-9-]{0,59}$/.test(page.id) || page.id === SHELL_ID)
    throw new Error(
      "Use a page ID beginning with a lowercase letter, followed by lowercase letters, numbers or hyphens.",
    );
  if (!page.name.trim() || page.name.length > 60)
    throw new Error("Enter a page name of at most 60 characters.");
  if (!validPagePath(page.path))
    throw new Error(
      "Use a route such as /offers or /offers/$offerId, without spaces, query strings or a trailing slash.",
    );
  const dataProblem = pageDataProblem(page.data, page.seo, page.path);
  if (dataProblem) throw new Error(dataProblem);
  const existing = pages.find((item) => item.id === page.id);
  if (editing && !existing) throw new Error("This page no longer exists.");
  if (!editing && existing)
    throw new Error("A page with this ID already exists.");
  if (
    pages.some(
      (item) =>
        (!editing || item.id !== page.id) &&
        routeShape(item.path) === routeShape(page.path),
    )
  )
    throw new Error(
      "A page already uses this route or an equivalent route pattern.",
    );
  if (!editing && pages.length >= 20)
    throw new Error("A project supports up to 20 pages.");
  const nextPages = editing
    ? pages.map((item) =>
        item.id === page.id
          ? {
              id: item.id,
              name: page.name,
              path: page.path,
              source: item.source,
              ...(page.transition && { transition: page.transition }),
              ...(page.data?.length && { data: page.data }),
              ...(page.seo && { seo: page.seo }),
            }
          : item,
      )
    : [...pages, page];
  const entryPageId = start ? page.id : (project.entryPageId ?? pages[0].id);
  const next = {
    ...project,
    type: "template" as const,
    pages: nextPages,
    entryPageId,
    shellSource: project.shellSource ?? "",
    source: nextPages.find((item) => item.id === entryPageId)!.source,
  };
  if (!validAppFiles(next))
    throw new Error("This change would exceed the project's source limits.");
  return next;
}
