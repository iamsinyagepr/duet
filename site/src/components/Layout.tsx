import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { url } from "../base";
import { DOCS, GITHUB, type Page } from "../pages";
import { Icon } from "./Icon";
import { QuickSearch } from "./QuickSearch";

function Mark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="var(--ink)" />
      <path d="M10.5 9v14h4.5a7 7 0 0 0 0-14z" fill="none" stroke="var(--page)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24" cy="24" r="3" fill="var(--accent-warm)" />
    </svg>
  );
}

function DocsIllustration() {
  return (
    <svg className="docs-illustration" viewBox="0 0 108 46" aria-hidden="true">
      <path className="art-line" d="m19 9-12 14 12 14M31 34l9-24" />
      <path className="art-line art-draw" d="M47 23h41m-9-9 9 9-9 9" />
      <circle className="art-node" cx="48" cy="23" r="3" />
      <circle className="art-node" cx="89" cy="23" r="3" />
      <circle className="art-runner" cx="70" cy="23" r="2.5" />
    </svg>
  );
}

const FOOTER: [string, [string, string][]][] = [
  [
    "Product",
    [
      ["Duet Studio", url("/studio")],
      ["Templates", url("/templates")],
      ["Foreman", "https://github.com/iamsinyagepr/foreman"],
    ],
  ],
  [
    "Docs",
    [
      ["Getting started", url("/docs/getting-started")],
      ["The CLI", url("/docs/cli")],
      ["Widget reference", url("/docs/reference")],
      ["VS Code", url("/docs/editors")],
    ],
  ],
  [
    "Project",
    [
      ["GitHub", GITHUB],
      ["Contributing", url("/docs/contributing")],
      ["MIT license", `${GITHUB}/blob/main/LICENSE`],
    ],
  ],
];

type Theme = "light" | "dark" | "system";

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("duet-theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* storage off: the system's theme */
    }
  }, []);
  const next: Record<Theme, Theme> = { system: "dark", dark: "light", light: "system" };
  const choose = () => {
    const value = next[theme];
    setTheme(value);
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
    try {
      if (value === "system") localStorage.removeItem("duet-theme");
      else localStorage.setItem("duet-theme", value);
    } catch {
      /* not remembered */
    }
  };
  return (
    <button
      type="button"
      className="nav-icon"
      onClick={choose}
      aria-label={`Theme: ${theme}. Switch to ${next[theme]}`}
      title={`Theme: ${theme === "system" ? "auto" : theme}`}
    >
      <Icon name={theme === "dark" ? "moon" : theme === "light" ? "sun" : "monitor"} />
    </button>
  );
}

export function Layout({ page, children }: { page: Page; children: ReactNode }) {
  const inDocs = page.path.startsWith("/docs");
  const isHome = page.path === "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!menuOpen) {
      drawer?.setAttribute("inert", "");
      return;
    }

    drawer?.removeAttribute("inert");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = requestAnimationFrame(() => {
      drawerRef.current?.querySelector<HTMLButtonElement>(".drawer-close")?.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;

      const focusable = [...drawerRef.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled)")];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      drawer?.setAttribute("inert", "");
      menuButtonRef.current?.focus();
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);
  const menuLinks = [
    ["Studio", url("/studio"), "The visual editor"],
    ["Templates", url("/templates"), "25 storefronts to start from"],
    ["Docs", url("/docs"), "The language, the CLI, the targets"],
    ["Reference", url("/docs/reference"), "Every widget and action"],
  ];
  const current = (href: string) =>
    page.path === href || (href === url("/docs") && inDocs && page.path !== "/docs/reference") ? "page" : undefined;

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className={`site-shell${menuOpen ? " is-menu-open" : ""}`}>
        <header className="top">
          <div className="wrap">
            <a className="brand" href={url("/")} aria-label="Duet home">
              <Mark />
              Duet
            </a>
            <button
              ref={menuButtonRef}
              className="menu-toggle"
              type="button"
              aria-expanded={menuOpen}
              aria-controls="site-drawer"
              aria-label={menuOpen ? "Close site menu" : "Open site menu"}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span className={`menu-glyph${menuOpen ? " is-active" : ""}`} aria-hidden="true"><i /><i /></span>
            </button>
          </div>
        </header>
        <main id="main" className={isHome ? "home-main" : page.path === "/studio" ? "main-studio" : undefined}>{children}</main>
        <footer className="foot">
          <div className="wrap">
            <div className="foot-brand">
              <a className="foot-wordmark" href={url("/")} aria-label="Duet home">
                Duet<span aria-hidden="true">.</span>
              </a>
              <p>One source, a website and an app. Open source under the MIT license. Made by Upskale Labs.</p>
            </div>
            <nav className="foot-cols" aria-label="Footer">
              {FOOTER.map(([heading, links]) => (
                <div key={heading}>
                  <h2>{heading}</h2>
                  <ul>
                    {links.map(([label, href]) => (
                      <li key={label}>
                        <a href={href}>{label}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </footer>
      </div>
      <div
        id="site-drawer"
        className={`site-drawer${menuOpen ? " is-open" : ""}`}
        aria-hidden={!menuOpen}
      >
        <button className="drawer-scrim" type="button" aria-label="Close site menu" tabIndex={-1} onClick={closeMenu} />
        <div className="drawer-panel" ref={drawerRef} role="dialog" aria-modal={menuOpen} aria-label="Site menu">
          <div className="drawer-inner">
            <div className="drawer-header">
              <a className="brand" href={url("/")} onClick={closeMenu} aria-label="Duet home">
                <Mark />
                Duet
              </a>
              <button className="drawer-close" type="button" aria-label="Close site menu" onClick={closeMenu}>
                <span className="menu-glyph is-close" aria-hidden="true"><i /><i /></span>
              </button>
            </div>
            <div className="drawer-body">
              <nav className="drawer-nav" aria-label="Site">
                {menuLinks.map(([label, href, note], index) => (
                  <a
                    className="drawer-item"
                    href={href}
                    key={href}
                    aria-current={current(href)}
                    style={{ "--drawer-open-delay": `${140 + index * 70}ms`, "--drawer-close-delay": `${90 + (3 - index) * 45}ms` } as CSSProperties}
                    onClick={closeMenu}
                  >
                    <small>0{index + 1}</small>
                    <span>{label}</span>
                    <em>{note}</em>
                  </a>
                ))}
              </nav>
              <aside className="drawer-aside drawer-item" style={{ "--drawer-open-delay": "420ms", "--drawer-close-delay": "45ms" } as CSSProperties}>
                <p className="drawer-label">Search</p>
                <QuickSearch />
                <p className="drawer-label">Start a project</p>
                <code className="drawer-command">npm create @upskale/duet@latest my-app</code>
                <a className="button primary" href={url("/docs/getting-started")} onClick={closeMenu}>
                  Get started <Icon name="arrow-right" />
                </a>
              </aside>
            </div>
            <div className="drawer-bottom drawer-item" style={{ "--drawer-open-delay": "490ms", "--drawer-close-delay": "0ms" } as CSSProperties}>
              <span>Open source · MIT</span>
              <span className="drawer-bottom-actions">
                <a href={GITHUB} onClick={closeMenu}><Icon name="github" /> GitHub</a>
                <ThemeToggle />
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** The docs' sidebar and the previous and next pages. */
export function DocsShell({ page, children }: { page: Page; children: ReactNode }) {
  const groups = [...new Set(DOCS.map((d) => d.group))];
  const at = DOCS.findIndex((d) => d.path === page.path);
  const prev = DOCS[at - 1];
  const next = DOCS[at + 1];
  return (
    <div className="wrap docs">
      <nav className="side" aria-label="Docs">
        {groups.map((group) => (
          <div key={group}>
            <h2>{group}</h2>
            <ul>
              {DOCS.filter((d) => d.group === group).map((d) => (
                <li key={d.path}>
                  <a href={url(d.path)} aria-current={d.path === page.path ? "page" : undefined}>
                    {d.nav}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <article className="prose">
        <DocsIllustration />
        {children}
        <nav className="pager" aria-label="Previous and next">
          {prev && (
            <a href={url(prev.path)}>
              <small>Previous</small>
              {prev.nav}
            </a>
          )}
          {next && (
            <a className="next" href={url(next.path)}>
              <small>Next</small>
              {next.nav}
            </a>
          )}
        </nav>
      </article>
    </div>
  );
}
