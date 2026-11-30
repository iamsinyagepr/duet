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

export const DOCS: DocPage[] = [
  { path: "/docs", nav: "Introduction", group: "Start", title: "Introduction | Duet", description: "What Duet is, what it compiles to, and how a project is laid out." },
  { path: "/docs/getting-started", nav: "Getting started", group: "Start", title: "Getting started | Duet", description: "Install Duet, run a site with duet dev, and use its visual editor for live page editing." },
  { path: "/docs/language", nav: "Files and blocks", group: "Language", title: "Files and blocks | Duet", description: "A .duet file: its header, then usingServer, usingClient, State, Let, Parts and Build." },
  { path: "/docs/data", nav: "Data", group: "Language", title: "Data | Duet", description: "Typed data from any API: usingServer, usingClient, Http(...) and providers." },
  { path: "/docs/routes", nav: "Routes and SEO", group: "Language", title: "Routes and SEO | Duet", description: "A page's route, its search params, and the head the website renders." },
  { path: "/docs/components", nav: "Components", group: "Language", title: "Components | Duet", description: "A project's own components: options, state, parts and variants." },
  { path: "/docs/expressions", nav: "Expressions", group: "Language", title: "Expressions | Duet", description: "Values, interpolation, conditions, lists and actions." },
  { path: "/docs/reference", nav: "Widget reference", group: "Language", title: "Widget reference | Duet", description: "Every widget, action, function and token family Duet knows, with its parameters." },
  { path: "/docs/cli", nav: "The CLI", group: "Tools", title: "The CLI | Duet", description: "duet new, check, fmt, test, build, dev, migrate and lsp." },
  { path: "/docs/targets", nav: "Targets", group: "Tools", title: "Targets | Duet", description: "What duet build makes: a React website, or a Flutter app." },
  { path: "/docs/providers", nav: "Providers", group: "Tools", title: "Providers | Duet", description: "Data sources beyond Http(...), and the Upskale provider." },
  { path: "/docs/editors", nav: "Editor support", group: "Tools", title: "Editor support | Duet", description: "The VS Code extension, and any editor that speaks LSP." },
  { path: "/docs/migrating", nav: "From CDSL", group: "More", title: "Migrating from CDSL | Duet", description: "Duet was CDSL: .cdsl files and Duet Studio projects, moved over." },
  { path: "/docs/contributing", nav: "Contributing", group: "More", title: "Contributing | Duet", description: "How Duet is built and tested, and how to send a change." },
];

export const PAGES: Page[] = [HOME, STUDIO, TEMPLATE_GALLERY, ...DOCS];

export function pageFor(path: string): Page | undefined {
  const clean = path.replace(/\/+$/, "") || "/";
  return PAGES.find((p) => p.path === clean);
}
