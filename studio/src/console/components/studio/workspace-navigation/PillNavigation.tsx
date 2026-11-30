import { Link } from "@tanstack/react-router";
import { useEditorBack } from "../../../functions/shell/index";
import { ThemeToggle } from "../../../../components/ui";
import WorkspaceNavigationIcon from "../../../../components/studio/WorkspaceNavigationIcon";
import type { NavigationProps } from "../../../../components/studio/WorkspaceNavigation";

/**
 * The desktop app's editor navigation: a vertical pill of icons, centred
 * against the left edge, that widens over the canvas to show its labels while
 * the pointer is on it (or focus is in it). It takes one fixed column, so
 * opening it moves nothing. No logo, theme or collapse button: the title bar
 * carries the app's mark and the theme, and there's nothing to collapse.
 */
export function PillNavigation({ actions, status, pending = false }: NavigationProps) {
  const back = useEditorBack();
  return (
    <div className="studio-nav-pill-slot">
      <aside id="studio-workspace-navigation" aria-label="Editor navigation" className="studio-nav-pill">
        <nav aria-label="Workspace actions">
          <Link to="/" aria-label={back.label} title={back.label}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M20 12H4m0 0 7-7M4 12l7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="studio-nav-pill-label">{back.label}</span>
          </Link>
          <hr />
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              aria-label={action.label}
              aria-pressed={action.checked}
              disabled={action.disabled}
              onClick={action.onSelect}
            >
              <WorkspaceNavigationIcon label={action.label} />
              <span className="studio-nav-pill-label">{action.label}</span>
            </button>
          ))}
        </nav>
        <hr />
        {/* The whole app's light/dark, as in the dashboard's pill. */}
        <ThemeToggle labelClassName="studio-nav-pill-label" />
        <p role="status" aria-live="polite" aria-label={status} title={status} className="studio-nav-pill-status">
          <i className={pending ? "is-pending" : undefined} />
          <span className="studio-nav-pill-label">{status}</span>
        </p>
      </aside>
    </div>
  );
}
