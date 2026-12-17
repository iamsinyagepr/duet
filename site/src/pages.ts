import { GUIDES } from "./docs";

/** Every page of the site, with its head. The prerender writes each one. */
export interface Page {
  path: string;
  title: string;
  description: string;
}

export interface DocPage extends Page {
  nav: string;
  group: string;
}

export const SITE = "https://iamsinyagepr.github.io/duet";
export const GITHUB = "https://github.com/iamsinyagepr/duet";

export const HOME: Page = {
  path: "/",
  title: "Duet: one source, a website and an app",
  description:
    "Duet is a small, readable language for interfaces. Write a page once in .duet and compile it to a React website and a Flutter app, with a checker that says what's wrong and where.",
};

export const TEMPLATE_GALLERY: Page = {
  path: "/templates",
  title: "Starter templates | Duet",
  description: "Explore 25 Duet Studio storefront templates and start a new Duet project from the command line.",
};

export const STUDIO: Page = {
  path: "/studio",
  title: "Duet Studio: build visually, keep your files",
  description:
    "Duet Studio is the open-source visual editor for Duet: a live preview, the widget tree and the code side by side. No account; your project is always a folder you own, committed with your own git.",
};

// The guides are duet/docs/*.md (their front matter says where each goes);
// the widget reference is the one page drawn from the registry instead.
const REFERENCE: DocPage & { order: number } = {
  path: "/docs/reference",
  nav: "Widget reference",
  group: "Language",
  title: "Widget reference | Duet",
  description: "Every widget, action, function and token family Duet knows, with its parameters.",
  order: 9,
};

export const DOCS: DocPage[] = [...GUIDES, REFERENCE]
  .sort((a, b) => a.order - b.order)
  .map(({ path, nav, group, title, description }) => ({ path, nav, group, title, description }));

export const PAGES: Page[] = [HOME, STUDIO, TEMPLATE_GALLERY, ...DOCS];

export function pageFor(path: string): Page | undefined {
  const clean = path.replace(/\/+$/, "") || "/";
  return PAGES.find((p) => p.path === clean);
}
