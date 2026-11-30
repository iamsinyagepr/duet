import { appFiles, validAppFiles } from "./appFiles";
import { storeTemplateCatalog } from "./catalog";
import { newPageSource } from "./pages";
import type { ProjectType, StudioExample, StudioProject } from "./types";

/**
 * Templates: a whole app to start from. New project offers Upskale's store
 * templates (catalog.ts) beside its blank and starter projects; a business's
 * storefront chooses one of them, or a design of its own made in Studio.
 */
export interface StoreTemplate {
  id: string;
  title: string;
  description: string;
  /** On Enterprise storefronts only (a business's plan). Studio offers every one. */
  premium: boolean;
  tags: string[];
  /** "Upskale" for the catalogue's; "Your design" for a project of the account's own. */
  creator: "Upskale" | "Your design";
  projectId?: string;
  example: StudioExample;
}

export const blankWebsite: StudioExample = {
  id: "blank-website", name: "Blank website", description: "A full website with its own pages, routes and reusable components.", type: "template", kind: "section", tags: ["website", "blank"], variants: ["default"],
  source: newPageSource("home", "Home", false),
  pages: [{ id: "home", name: "Home", path: "/", source: newPageSource("home", "Home", false) }], entryPageId: "home", shellSource: "",
};

/** Upskale's store templates. */
export const STORE_TEMPLATES: StoreTemplate[] = storeTemplateCatalog.map((item) => ({
  id: item.id,
  title: item.title,
  description: item.description,
  premium: Boolean(item.premium),
  tags: item.tags,
  creator: "Upskale",
  // Built the first time it's read (catalog.ts), not every template here:
  // reading item.example builds the template's pages and imports.
  get example() {
    return item.example;
  },
}));

export function storeTemplate(id: string): StoreTemplate | undefined {
  return STORE_TEMPLATES.find((template) => template.id === id);
}

/** An example as a project of the given type: a website gets a page of its own. */
export function websiteFiles(example: StudioExample, type: ProjectType): StudioExample {
  if (type === "component") {
    if (example.pages) throw new Error("Choose a component starting point for an individual component.");
    return { ...example, type };
  }
  if (example.pages) return { ...example, type };
  return { ...example, type, pages: [{ id: "home", name: "Home", path: "/", source: example.source }], entryPageId: "home", shellSource: "" };
}

/**
 * A Studio design (an app the account made in Studio) as a storefront can
 * use it: its own, built like any template. Null for a component, or a
 * project whose files don't hold together.
 */
export function studioDesignTemplate(project: StudioProject): StoreTemplate | null {
  if (project.type !== "template" || !validAppFiles(project)) return null;
  const id = `studio:${project.id}`;
  const description = project.description?.trim() || "Your design, made in Studio.";
  const example = websiteFiles(
    { ...appFiles(project), id, name: project.name, description, source: project.source, type: "template", kind: "section", variants: ["default"], tags: ["studio"] },
    "template",
  );
  return { id, projectId: project.id, title: project.name, description, premium: false, tags: ["studio"], creator: "Your design", example };
}
