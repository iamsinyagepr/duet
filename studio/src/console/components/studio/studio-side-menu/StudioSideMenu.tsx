import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { MdAdd, MdClose, MdMenu, MdOutlineFolder, MdOutlineMenuBook, MdOutlineSettings } from "react-icons/md";
import { ThemeToggle, Wordmark } from "../../../../components/ui";
import { platform } from "../../../../platform";

type Item = { to: "/" | "/new" | "/docs" | "/settings"; label: string; Icon: ComponentType<{ className?: string }> };

const ITEMS: Item[] = [
  { to: "/", label: "Projects", Icon: MdOutlineFolder },
  { to: "/new", label: "New project", Icon: MdAdd },
  { to: "/docs", label: "Docs", Icon: MdOutlineMenuBook },
  { to: "/settings", label: "Settings", Icon: MdOutlineSettings },
];

/**
 * Studio's main menu, on every page but the editor (which has its own, the
 * same shape: RailNavigation): a column down the left naming each place to
 * go. Below md it is a drawer the header's menu button opens.
 *
 * [children] is the page beside it.
 */
export function StudioSideMenu({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [open, setOpen] = useState(false);
  // The title bar carries the app's mark in the desktop app.
  const desktop = Boolean(platform().windowFrame);

  // Arriving somewhere is the end of choosing where to go.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);

  const active = (to: Item["to"]) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(to + "/"));

  return (
    <div className="flex min-h-[var(--app-height,100dvh)]">
      {open && <div className="fixed inset-0 z-30 bg-slate/40 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-hairline bg-band transition-transform md:sticky md:top-0 md:h-[var(--app-height,100dvh)] md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className={`flex items-center gap-2 px-4 ${desktop ? "pt-3" : "pt-5"}`}>
          {!desktop && (
            <Link to="/" title="Duet Studio">
              <Wordmark />
            </Link>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close the menu"
            className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-steel hover:bg-surface hover:text-ink md:hidden"
          >
            <MdClose className="h-4 w-4" />
          </button>
        </div>
        <nav aria-label="Main navigation" className="mt-5 min-h-0 flex-1 overflow-y-auto px-3">
          <ul className="space-y-0.5">
            {ITEMS.map(({ to, label, Icon }) => (
              <li key={to}>
                <Link
                  to={to}
                  aria-current={active(to) ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                    active(to) ? "bg-surface font-semibold text-ink [&>svg]:text-accent" : "text-steel hover:bg-surface hover:text-ink"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="border-t border-hairline p-3">
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-hairline bg-canvas/85 px-4 backdrop-blur md:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open the menu"
            aria-expanded={open}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-steel hover:bg-surface hover:text-ink"
          >
            <MdMenu className="h-5 w-5" />
          </button>
          <Link to="/">
            <Wordmark />
          </Link>
        </header>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
