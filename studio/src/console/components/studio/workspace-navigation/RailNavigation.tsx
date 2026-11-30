import { Link } from "@tanstack/react-router";
import { useEditorBack } from "../../../functions/shell/index";
import { useState, useRef, useEffect } from "react";
import { Wordmark, Arrow, ThemeToggle } from "../../../../components/ui";
import WorkspaceNavigationIcon from "../../../../components/studio/WorkspaceNavigationIcon";
import { storage } from "../../../../platform";
import type { NavigationProps } from "../../../../components/studio/WorkspaceNavigation";

export function RailNavigation({
  actions,
  status,
  pending = false,
  triggerRef,
}: NavigationProps) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return storage.get("upskale.studio.navigation") === "collapsed";
    } catch {
      return false;
    }
  });
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const back = useEditorBack();
  const leave = () => setOpen(false);
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }
  useEffect(() => {
    try {
      storage.set(
        "upskale.studio.navigation",
        collapsed ? "collapsed" : "open",
      );
    } catch {}
  }, [collapsed]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current
      ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
      ?.focus();
    const screen = window.matchMedia("(min-width: 640px)");
    const resize = () => {
      if (screen.matches) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if (event.key === "Tab") {
        const items = [
          ...(panel.current?.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled)",
          ) ?? []),
        ].filter((item) => item.getClientRects().length);
        const first = items[0],
          last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    screen.addEventListener("change", resize);
    document.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = previous;
      screen.removeEventListener("change", resize);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Open editor navigation"
        aria-expanded={open}
        aria-controls="studio-workspace-navigation"
        onClick={() => setOpen(true)}
        className="absolute top-2.5 left-3 z-20 flex size-9 items-center justify-center rounded-lg text-steel transition-colors hover:bg-surface hover:text-ink sm:hidden"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="h-5 w-5"
        >
          <path
            d="M4 7h16M4 12h16M4 17h16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>
      {open && (
        <button
          type="button"
          aria-label="Dismiss editor navigation"
          onClick={close}
          className="fixed inset-0 z-40 bg-slate/40 sm:hidden"
        />
      )}
      <aside
        ref={panel}
        id="studio-workspace-navigation"
        aria-label="Editor navigation"
        data-collapsed={collapsed}
        className={`${open ? "fixed inset-y-0 left-0 z-50 flex" : "hidden"} w-64 shrink-0 flex-col border-r border-hairline bg-canvas sm:relative sm:z-auto sm:flex ${collapsed ? "sm:w-[4.5rem]" : "sm:w-64"}`}
      >
        <div
          className={`flex shrink-0 items-center gap-2 px-4 pt-5 ${collapsed ? "sm:justify-center sm:px-2" : ""}`}
        >
          <Link
            to="/"
            aria-label={back.label === "Back" ? "Back" : "Back to Studio projects"}
            onClick={leave}
          >
            {collapsed ? (
              <>
                <span className="sm:hidden">
                  <Wordmark />
                </span>
                <span className="wordmark hidden text-[1.05rem] sm:inline">
                  u
                  <Arrow className="ml-0.5 h-[0.9em] w-[0.9em] -translate-y-px text-accent" />
                </span>
              </>
            ) : (
              <Wordmark />
            )}
          </Link>
          <button
            type="button"
            aria-label="Close editor navigation"
            onClick={close}
            className="ml-auto flex size-8 items-center justify-center rounded-lg text-steel transition-colors hover:bg-surface hover:text-ink sm:hidden"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="h-4 w-4"
            >
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
        <nav
          aria-label="Workspace actions"
          className={`mt-6 min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-4 ${collapsed ? "px-2" : "px-3"}`}
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              aria-label={action.label}
              aria-pressed={action.checked}
              disabled={action.disabled}
              title={collapsed ? action.label : undefined}
              onClick={() => {
                if (open) close();
                action.onSelect();
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${action.checked ? "bg-surface font-semibold text-ink" : "text-steel hover:bg-surface hover:text-ink"} ${collapsed ? "sm:justify-center sm:px-0" : ""}`}
            >
              <WorkspaceNavigationIcon label={action.label} />
              <span className={collapsed ? "sm:hidden" : ""}>
                {action.label}
              </span>
            </button>
          ))}
        </nav>
        <div
          className={`flex shrink-0 items-center gap-2 border-t border-hairline ${collapsed ? "p-2 sm:flex-col sm:gap-1" : "p-3"}`}
        >
          <p
            role="status"
            aria-live="polite"
            aria-label={status}
            title={status}
            className={`flex min-w-0 flex-1 items-center gap-2 px-1 text-xs text-steel ${collapsed ? "sm:justify-center" : ""}`}
          >
            <span
              className={`size-1.5 shrink-0 rounded-full ${pending ? "bg-chart-amber" : "bg-accent"}`}
            />
            <span className={collapsed ? "sm:hidden" : ""}>{status}</span>
          </p>
          {/* The whole app's light/dark, as on the dashboard. */}
          <ThemeToggle className="text-steel" />
          <button
            type="button"
            aria-label={
              collapsed
                ? "Expand editor navigation"
                : "Collapse editor navigation"
            }
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
            title={
              collapsed
                ? "Expand editor navigation"
                : "Collapse editor navigation"
            }
            className="hidden size-9 shrink-0 items-center justify-center rounded-lg text-steel transition-colors hover:bg-surface hover:text-ink sm:inline-flex"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="h-4 w-4"
            >
              <path
                d="M4 5v14"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d={
                  collapsed
                    ? "M10 12h10m0 0-3.5-3.5M20 12l-3.5 3.5"
                    : "M20 12H10m0 0 3.5-3.5M10 12l3.5 3.5"
                }
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </aside>
    </>
  );
}
