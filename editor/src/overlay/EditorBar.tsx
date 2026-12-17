// The editor's controls in the Devices bar, along the bottom of the window
// (what the launcher's menu held): the page switcher, Inspect, the page's
// tree, the code, Claude, the theme, a data list, and Undo and Redo. The
// editor in the device draws them into the bar's slot, in the window around
// it, so they sit with the device's own controls.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdAccountTree, MdCode, MdOutlineDescription, MdExpandLess, MdPalette, MdRedo, MdSearch, MdTouchApp, MdUndo, MdViewList, MdClose, MdExtension, MdRocketLaunch, MdPermMedia, MdKey } from "react-icons/md";
import { SiClaude } from "react-icons/si";
import { portalRoot } from "../host/portal";
import type { ProjectPage } from "../host/channel";
import { fillRoute, pageAt, pagesSeen, routeParams } from "./pages";

export function EditorBar({
  slot,
  pages,
  here,
  onGo,
  pagesOpen,
  onPagesOpen,
  editing,
  onToggleEditing,
  treeOpen,
  onToggleTree,
  codeOpen,
  onToggleCode,
  claudeOpen,
  onToggleClaude,
  onOpenTheme,
  onOpenEnv,
  canAddData,
  dataOpen,
  onOpenData,
  onOpenPackages,
  onOpenDeploy,
  onOpenAssets,
  deployWaiting,
  history,
  onUndo,
  onRedo,
  status,
}: {
  /** The bar's slot, in the window around the device. */
  slot: HTMLElement;
  pages: readonly ProjectPage[];
  /** The address the page is on: its path. */
  here: string;
  onGo: (address: string) => void;
  pagesOpen: boolean;
  onPagesOpen: (open: boolean) => void;
  editing: boolean;
  onToggleEditing(): void;
  treeOpen: boolean;
  onToggleTree(): void;
  codeOpen: boolean;
  onToggleCode(): void;
  claudeOpen: boolean;
  /** Claude, asked from the bar: where its button is (the box to ask in goes above it). */
  onToggleClaude(anchor?: { x: number; y: number }): void;
  onOpenTheme(): void;
  onOpenEnv(): void;
  /** Why data can't be added now, or undefined when it can. */
  canAddData?: string;
  /** The data modal open, and opening it. */
  dataOpen: boolean;
  onOpenData(): void;
  /** Packages: install, uninstall and update them (PackagesModal). */
  onOpenPackages(): void;
  /** Deploy: the deploy kit (DeployTerminal). */
  onOpenDeploy(): void;
  /** Assets: the website's files and the project's icon (AssetsModal). */
  onOpenAssets(): void;
  /** What's waiting to deploy: Deploy shows while something is (never deployed, or files changed since). */
  deployWaiting?: { deployed: boolean; files: number };
  /** Undefined hides Undo and Redo (not inspecting). */
  history?: { canUndo: boolean; canRedo: boolean };
  onUndo(): void;
  onRedo(): void;
  status?: string;
}) {
  const current = pageAt(pages, here);

  return createPortal(
    <div className="duet-bar-tools" role="toolbar" aria-label="Editor">
      <button
        type="button"
        className="duet-bar-page"
        aria-haspopup="dialog"
        aria-expanded={pagesOpen}
        title="Go to another page (P)"
        onClick={() => onPagesOpen(!pagesOpen)}
      >
        <MdOutlineDescription aria-hidden="true" />
        <span className="duet-bar-page-name">{current?.name ?? "Page"}</span>
        <small>{here}</small>
        <MdExpandLess aria-hidden="true" className="duet-bar-select-chevron" />
      </button>
      <span className="duet-bar-divider" aria-hidden="true" />
      <button
        type="button"
        role="switch"
        aria-checked={editing}
        className="studio-preview-inspect duet-bar-inspect"
        title={editing ? "Inspecting: click a widget to select it, right-click it to change it. Click to use the page instead. (E)" : "Inspect: click a widget on the page to select it and edit it. (E)"}
        onClick={onToggleEditing}
      >
        <MdTouchApp aria-hidden="true" />
        <span>Inspect</span>
      </button>
      <button type="button" className="duet-bar-icon" aria-pressed={treeOpen} aria-label="Page tree" title="Page tree (T)" onClick={onToggleTree}>
        <MdAccountTree aria-hidden="true" />
      </button>
      <button type="button" className="duet-bar-icon" aria-pressed={codeOpen} aria-label="Code" title="Code (C)" onClick={onToggleCode}>
        <MdCode aria-hidden="true" />
      </button>
      <button type="button" className="duet-bar-icon" aria-pressed={claudeOpen} aria-label="Claude" title="Claude (K)" onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onToggleClaude({ x: box.left + box.width / 2, y: box.top });
        }}>
        <SiClaude aria-hidden="true" />
      </button>
      <button type="button" className="duet-bar-icon" aria-label="Theme and settings" title="Theme and settings" onClick={onOpenTheme}>
        <MdPalette aria-hidden="true" />
      </button>
      <button
        type="button"
        className="duet-bar-icon"
        aria-label="Add data"
        aria-haspopup="dialog"
        aria-expanded={dataOpen}
        disabled={!!canAddData}
        title={canAddData ?? "Add data: the business's, another API's or a data file"}
        onClick={onOpenData}
      >
        <MdViewList aria-hidden="true" />
      </button>
      <button type="button" className="duet-bar-icon" aria-label="Assets" aria-haspopup="dialog" title="Assets: the website's files (images, fonts…) and the app icon" onClick={onOpenAssets}>
        <MdPermMedia aria-hidden="true" />
      </button>
      <button type="button" className="duet-bar-icon" aria-label="Secrets" aria-haspopup="dialog" title="Secrets: the project's .env (API keys and other values kept out of git)" onClick={onOpenEnv}>
        <MdKey aria-hidden="true" />
      </button>
      <button type="button" className="duet-bar-icon" aria-label="Packages" aria-haspopup="dialog" title="Packages: install, uninstall and update them" onClick={onOpenPackages}>
        <MdExtension aria-hidden="true" />
      </button>
      {deployWaiting && (!deployWaiting.deployed || deployWaiting.files > 0) && (
        <button
          type="button"
          className="duet-bar-icon duet-bar-deploy"
          aria-label={deployWaiting.deployed ? `Deploy: ${deployWaiting.files} changed since the last deploy` : "Deploy: not deployed yet"}
          title={deployWaiting.deployed ? `${deployWaiting.files} ${deployWaiting.files === 1 ? "file" : "files"} changed since the last deploy: review and deploy` : "Deploy the website: not deployed from this computer yet"}
          onClick={onOpenDeploy}
        >
          <MdRocketLaunch aria-hidden="true" />
          {deployWaiting.deployed && <span className="duet-bar-badge">{deployWaiting.files > 99 ? "99+" : deployWaiting.files}</span>}
        </button>
      )}
      {history && (
        <>
          <span className="duet-bar-divider" aria-hidden="true" />
          <button type="button" className="duet-bar-icon" disabled={!history.canUndo} onClick={onUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
            <MdUndo aria-hidden="true" />
          </button>
          <button type="button" className="duet-bar-icon" disabled={!history.canRedo} onClick={onRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
            <MdRedo aria-hidden="true" />
          </button>
        </>
      )}
      {status && (
        <span className="duet-bar-status" role="status">
          {status}
        </span>
      )}
      {pagesOpen && <PageSwitcher pages={pages} current={current} onGo={onGo} onClose={() => onPagesOpen(false)} />}
    </div>,
    slot,
  );
}

/** The project's pages, to search and go to: a route's $parameters are asked for, unless the page was seen already. */
function PageSwitcher({
  pages,
  current,
  onGo,
  onClose,
}: {
  pages: readonly ProjectPage[];
  current?: ProjectPage;
  onGo: (address: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // The page whose route's parameters are being asked for.
  const [asking, setAsking] = useState<string>();
  const [values, setValues] = useState<Record<string, string>>({});
  const seen = useMemo(pagesSeen, []);
  const needle = query.trim().toLowerCase();
  const shown = pages.filter((page) => page.path && (!needle || (page.name + " " + page.path).toLowerCase().includes(needle)));
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (page: ProjectPage | undefined) => {
    if (!page) return;
    const params = routeParams(page.path);
    if (!params.length) return onGo(page.path);
    if (seen[page.id]) return onGo(seen[page.id]);
    setAsking(page.id);
  };
  const keyDown = (event: KeyboardEvent) => {
    // Keys typed here are the switcher's, not the page's shortcuts.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (asking) setAsking(undefined);
      else onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(1, shown.length));
    } else if (event.key === "Enter" && !asking) {
      event.preventDefault();
      go(shown[active]);
    }
  };

  return createPortal(
    <div
      className="duet-pages-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="duet-pages" role="dialog" aria-modal="true" aria-label="Go to a page" onKeyDown={keyDown}>
        <header className="duet-pages-head">
          <MdSearch aria-hidden="true" />
          <input
            autoFocus
            aria-label="Search pages"
            placeholder="Go to a page…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setAsking(undefined);
            }}
          />
          <button type="button" className="duet-pages-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <MdClose aria-hidden="true" />
          </button>
        </header>
        <ul className="duet-pages-list" ref={list} role="listbox" aria-label="Pages">
          {shown.length === 0 && <li className="duet-pages-empty">No page matches</li>}
          {shown.map((page, index) => {
            const params = routeParams(page.path);
            return (
              <li key={page.id} role="presentation">
                <div
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  className={"duet-pages-item" + (index === active ? " is-active" : "") + (page.id === current?.id ? " is-current" : "")}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => go(page)}
                >
                  <MdOutlineDescription aria-hidden="true" />
                  <span className="duet-pages-name">{page.name}</span>
                  {page.id === current?.id && <span className="duet-pages-badge">Here</span>}
                  <small>{params.length && seen[page.id] ? seen[page.id] : page.path}</small>
                </div>
                {asking === page.id && (
                  <form
                    className="duet-pages-params"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (params.every((name) => values[name]?.trim())) onGo(fillRoute(page.path, values));
                    }}
                  >
                    {params.map((name, at) => (
                      <label key={name}>
                        <span>{name}</span>
                        <input
                          autoFocus={at === 0}
                          value={values[name] ?? ""}
                          onChange={(event) => setValues((all) => ({ ...all, [name]: event.target.value }))}
                        />
                      </label>
                    ))}
                    <button type="submit" disabled={!params.every((name) => values[name]?.trim())}>
                      Open
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        <footer className="duet-pages-foot">↑↓ to choose · Enter to open · Esc to close</footer>
      </div>
    </div>,
    portalRoot(),
  );
}
