// The editor's one control on the page: a round button with Upskale's mark,
// glowing in the brand's teal and its yellow, and a menu that floats above
// it: editing on or off, the page's tree, the theme, and data lists to add.
// While editing, Undo and Redo sit beside it.
import { bothWindows } from "../host/portal";
import { useEffect, useRef, useState } from "react";
import { MdAccountTree, MdChevronRight, MdCode, MdDevices, MdExpandMore, MdMenuBook, MdPalette, MdRedo, MdUndo, MdViewList, MdExtension, MdRocketLaunch, MdKey, MdPermMedia } from "react-icons/md";
import { SiClaude } from "react-icons/si";
import { LOGO_BACK, LOGO_BODY, LOGO_FOLD, LOGO_HEAD, LOGO_VIEWBOX } from "../studio/constants/ui/index";
import { DATA_LISTS, type DataList } from "./dataLists";

export function UpskaleMark() {
  return (
    <svg viewBox={LOGO_VIEWBOX} aria-hidden="true" className="duet-mark">
      <path d={LOGO_BODY} fill="var(--color-accent)" />
      <path d={LOGO_FOLD} fill="black" opacity="0.22" />
      <path d={LOGO_BACK} fill="black" opacity="0.12" />
      <path d={LOGO_HEAD} fill="var(--color-accent)" />
    </svg>
  );
}

export function Launcher({
  codeOpen,
  claudeOpen,
  onToggleCode,
  onToggleClaude,
  devicesOpen,
  onToggleDevices,
  editing,
  status,
  treeOpen,
  canAddData,
  onToggleEditing,
  onToggleTree,
  onOpenTheme,
  onOpenPackages,
  onOpenDeploy,
  onOpenAssets,
  onOpenEnv,
  onOpenDocs,
  onAddData,
  history,
  onUndo,
  onRedo,
}: {
  codeOpen: boolean;
  claudeOpen: boolean;
  onToggleCode(): void;
  onToggleClaude(anchor?: { x: number; y: number }): void;
  devicesOpen: boolean;
  /** Absent in a device of the Devices view: no devices inside a device. */
  onToggleDevices?(): void;
  editing: boolean;
  /** A word beside the button when there's something to say (saving, paused). */
  status?: string;
  treeOpen: boolean;
  /** Why data can't be added now, or undefined when it can. */
  canAddData?: string;
  onToggleEditing(): void;
  onToggleTree(): void;
  onOpenTheme(): void;
  /** Packages: install, uninstall and update them (PackagesModal). */
  onOpenPackages(): void;
  /** Deploy: the deploy kit (DeployTerminal). */
  onOpenDeploy(): void;
  /** Assets: the website's files and the project's icon (AssetsModal). */
  onOpenAssets(): void;
  /** Environment: the project's .env (EnvModal). */
  onOpenEnv(): void;
  onOpenDocs(): void;
  onAddData(list: DataList): void;
  /** Whether there's an edit to undo or redo; undefined hides the buttons (not editing). */
  history?: { canUndo: boolean; canRedo: boolean };
  onUndo(): void;
  onRedo(): void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Closes on a click elsewhere, or Esc.
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(root.current as EventTarget)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    bothWindows.addEventListener("pointerdown", outside, true);
    bothWindows.addEventListener("keydown", escape, true);
    return () => {
      bothWindows.removeEventListener("pointerdown", outside, true);
      bothWindows.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) setData(false);
  }, [open]);

  const run = (action: () => void) => () => {
    action();
    setOpen(false);
  };

  return (
    <div className="duet-launcher" ref={root}>
      {open && (
        <div className="duet-launcher-menu" role="menu" aria-label="Duet editor">
          <button type="button" role="menuitemcheckbox" aria-checked={editing} className="duet-launcher-item" onClick={run(onToggleEditing)}>
            <span className={"duet-launcher-switch" + (editing ? " is-on" : "")} aria-hidden="true" />
            <span>Inspect</span>
            <kbd>E</kbd>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={treeOpen} className="duet-launcher-item" onClick={run(onToggleTree)}>
            <MdAccountTree className="duet-launcher-icon" aria-hidden="true" />
            <span>Page tree</span>
            <kbd>T</kbd>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={codeOpen} className="duet-launcher-item" onClick={run(onToggleCode)}>
            <MdCode className="duet-launcher-icon" aria-hidden="true" />
            <span>Code</span>
            <kbd>C</kbd>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={claudeOpen} className="duet-launcher-item" onClick={run(() => onToggleClaude())}>
            <SiClaude className="duet-launcher-icon" aria-hidden="true" />
            <span>Claude</span>
            <kbd>K</kbd>
          </button>
          {onToggleDevices && (
            <button type="button" role="menuitemcheckbox" aria-checked={devicesOpen} className="duet-launcher-item" onClick={run(onToggleDevices)}>
              <MdDevices className="duet-launcher-icon" aria-hidden="true" />
              <span>Devices</span>
              <kbd>D</kbd>
            </button>
          )}
          <button type="button" role="menuitem" className="duet-launcher-item" onClick={run(onOpenDocs)}>
            <MdMenuBook className="duet-launcher-icon" aria-hidden="true" />
            <span>Docs</span>
            <kbd>?</kbd>
          </button>
          <button type="button" role="menuitem" className="duet-launcher-item" onClick={run(onOpenPackages)}>
            <MdExtension className="duet-launcher-icon" aria-hidden="true" />
            <span>Packages…</span>
          </button>
          <button type="button" role="menuitem" className="duet-launcher-item" onClick={run(onOpenAssets)}>
            <MdPermMedia className="duet-launcher-icon" aria-hidden="true" />
            <span>Assets…</span>
          </button>
          <button type="button" role="menuitem" className="duet-launcher-item" onClick={run(onOpenDeploy)}>
            <MdRocketLaunch className="duet-launcher-icon" aria-hidden="true" />
            <span>Deploy…</span>
          </button>
          <button type="button" role="menuitem" className="duet-launcher-item" onClick={run(onOpenEnv)}>
            <MdKey className="duet-launcher-icon" aria-hidden="true" />
            <span>Secrets (.env)…</span>
          </button>
          <button type="button" role="menuitem" className="duet-launcher-item" onClick={run(onOpenTheme)}>
            <MdPalette className="duet-launcher-icon" aria-hidden="true" />
            <span>Theme and settings…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={data}
            className="duet-launcher-item"
            disabled={!!canAddData}
            title={canAddData}
            onClick={() => setData((on) => !on)}
          >
            <MdViewList className="duet-launcher-icon" aria-hidden="true" />
            <span>Add a data list</span>
            {data ? <MdExpandMore className="duet-launcher-more" aria-hidden="true" /> : <MdChevronRight className="duet-launcher-more" aria-hidden="true" />}
          </button>
          {data && (
            <div className="duet-launcher-sub" role="menu" aria-label="Data lists">
              {DATA_LISTS.map((list) => (
                <button key={list.id} type="button" role="menuitem" className="duet-launcher-item" onClick={run(() => onAddData(list))}>
                  <span>{list.label}</span>
                  <small>{list.hint}</small>
                </button>
              ))}
            </div>
          )}
          <p className="duet-launcher-hint">
            Shift+click selects several · Ctrl+drag moves the selected widget · drag a handle to resize, double-click it to type the size · double-click a text or label to edit it · Ctrl+Z / Ctrl+Shift+Z: undo / redo · Alt+click: its parent · right-click: its menu (Ctrl: its properties)
          </p>
        </div>
      )}
      <button
        type="button"
        className={"duet-launcher-button" + (editing ? " is-editing" : "")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={editing ? "Duet editor: editing. Open its menu" : "Duet editor: open its menu"}
        title="Duet editor"
        onClick={() => setOpen((on) => !on)}
      >
        <UpskaleMark />
      </button>
      {history && (
        <div className="duet-history" role="group" aria-label="Undo and redo">
          <button type="button" className="duet-history-button" disabled={!history.canUndo} onClick={onUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
            <MdUndo aria-hidden="true" />
          </button>
          <button type="button" className="duet-history-button" disabled={!history.canRedo} onClick={onRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
            <MdRedo aria-hidden="true" />
          </button>
        </div>
      )}
      {status && (
        <span className="duet-launcher-status" role="status">
          {status}
        </span>
      )}
    </div>
  );
}
