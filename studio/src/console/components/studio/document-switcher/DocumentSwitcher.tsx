import { useState, useRef, useMemo, useLayoutEffect, useEffect, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStudioCommand } from "../../../functions/studio/studio-commands/index";
import { MdOutlineDescription, MdCode, MdOutlineWidgets, MdOutlineEdit, MdSubdirectoryArrowRight, MdChevronRight, MdExpandMore, MdSearch, MdAdd } from "react-icons/md";
import type { SwitcherDocument, Layer } from "../../../../components/studio/DocumentSwitcher";
import { PAGE_GROUPS } from "../../../constants/studio/document-switcher/index";
import { pageGroup, parentPath } from "../../../functions/studio/document-switcher/index";
import StudioContextMenu, { type MenuItem } from "../../../../components/studio/StudioContextMenu";

/**
 * The editor's file name, as a menu: search the project's pages and
 * components (and the built-ins you can edit), open one, or make a new page
 * or component. Replaces the project explorer's file lists.
 */
export function DocumentSwitcher({
  variant = "label",
  label,
  activeId,
  documents,
  readOnly,
  canAddPage,
  onOpen,
  onEditPage,
  onPlace,
  onAddPage,
  onCreateComponent,
}: {
  /**
   * "label": the file name opens it; "icon": a small dropdown button;
   * "input": the file name in a search field, typing searches.
   */
  variant?: "label" | "icon" | "input";
  label: string;
  activeId: string;
  documents: SwitcherDocument[];
  readOnly: boolean;
  canAddPage: boolean;
  onOpen: (document: SwitcherDocument) => void;
  onEditPage?: (id: string) => void;
  /** Put a component on a page; undefined for a project without pages. */
  onPlace?: (name: string) => void;
  onAddPage?: () => void;
  onCreateComponent: () => void;
}) {
  // Groups the user folded, remembered while the Studio is open.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<{ left: number; top: number; width?: number }>({ left: 0, top: 0 });
  // The + beside the file name: New page, New component.
  const [addMenu, setAddMenu] = useState<{ x: number; y: number }>();
  const addItems: MenuItem[] = [
    ...(onAddPage
      ? [
          {
            label: "New page",
            icon: <MdCode aria-hidden="true" />,
            disabled: !canAddPage,
            title: canAddPage ? undefined : "An app can have up to 20 pages",
            onSelect: onAddPage,
          },
        ]
      : []),
    { label: "New component", icon: <MdOutlineWidgets aria-hidden="true" />, onSelect: onCreateComponent },
  ];
  const button = useRef<HTMLButtonElement>(null);
  // The "input" variant: its field, and what's typed in it.
  const field = useRef<HTMLLabelElement>(null);
  const fieldInput = useRef<HTMLInputElement>(null);
  const anchor = () => button.current ?? field.current;
  const panel = useRef<HTMLDivElement>(null);
  // Ctrl+P opens one switcher: the first one on screen. The Visual editor
  // shows two (the tree header's and the status bar's), and every mounted
  // switcher hears the shortcut.
  useStudioCommand("switcher", () => {
    const first = [...document.querySelectorAll<HTMLElement>("[data-document-switcher]")].find(
      (element) => element.offsetParent !== null,
    );
    if (!open && first && first === anchor()) {
      if (variant === "input") fieldInput.current?.focus();
      setOpen(true);
    }
  });
  const search = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    const words = term.split(/\s+/).filter(Boolean);
    const matches = (document: SwitcherDocument) => {
      if (!term) return true;
      const text = (document.label + " " + document.id + " " + (document.detail ?? "")).toLowerCase();
      return words.every((word) => text.includes(word));
    };
    return documents.filter(matches);
  }, [documents, query]);
  // Layers: a section per kind; pages are grouped by what they're for, a page
  // under its parent route. A search shows every match, unfolded.
  const searching = query.trim() !== "";
  const layers: Layer[] = (
    [
      ["page", "Pages"],
      ["component", "Components"],
      ["builtin", "Built-in components"],
      ["metadata", "Project"],
    ] as const
  )
    .map(([kind, title]): Layer => {
      const items = results.filter((item) => item.kind === kind);
      if (kind !== "page" || documents.filter((item) => item.kind === "page").length < 5)
        return { key: kind, title, level: 1, items: items.map((item) => ({ item, depth: 0 })) };
      const paths = new Set(items.map((item) => item.detail ?? ""));
      const children = [...PAGE_GROUPS.map(([name]) => name), "Other pages"]
        .map((name): Layer => {
          const inGroup = items.filter((item) => pageGroup(item.detail) === name);
          // Each top page, then the pages under it.
          const ordered: { item: SwitcherDocument; depth: number }[] = [];
          for (const item of inGroup.filter((page) => !parentPath(page.detail, paths)))
            ordered.push(
              { item, depth: 0 },
              ...inGroup.filter((page) => parentPath(page.detail, paths) === item.detail).map((child) => ({ item: child, depth: 1 })),
            );
          // A child whose parent didn't match the search still shows.
          for (const item of inGroup) if (!ordered.some((entry) => entry.item === item)) ordered.push({ item, depth: 0 });
          return { key: "page:" + name, title: name, level: 2, items: ordered };
        })
        .filter((layer) => layer.items.length);
      return { key: kind, title, level: 1, items: [], children };
    })
    .filter((layer) => layer.items.length || layer.children?.length);
  const isOpen = (key: string) => searching || !folded.has(key);
  const toggle = (key: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const visible = (layer: Layer): SwitcherDocument[] =>
    isOpen(layer.key) ? [...layer.items.map((entry) => entry.item), ...(layer.children ?? []).flatMap(visible)] : [];
  const ordered = layers.flatMap(visible);
  const close = (refocus = true) => {
    setOpen(false);
    if (variant === "input") {
      setQuery("");
      fieldInput.current?.blur();
    } else if (refocus) button.current?.focus();
  };
  useLayoutEffect(() => {
    const at = anchor();
    if (!open || !at) return;
    const box = at.getBoundingClientRect();
    const width = variant === "input" ? Math.max(340, box.width) : 340;
    const left = variant === "icon" ? box.right - 340 : box.left;
    const top = box.bottom + 488 > window.innerHeight ? Math.max(8, box.top - 488) : box.bottom + 4;
    setPosition({ left: Math.max(8, Math.min(left, window.innerWidth - width - 8)), top, ...(variant === "input" ? { width } : {}) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // The input keeps what's typed in it; the others open on a fresh search.
    if (variant !== "input") {
      setQuery("");
      search.current?.focus();
    }
    setActive(0);
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor()?.contains(target)) close(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => setActive(0), [query]);
  // Keep the highlighted result in view as the arrow keys move it.
  useEffect(() => {
    panel.current?.querySelector(`[data-switcher-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (document: SwitcherDocument) => {
    close(false);
    onOpen(document);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!ordered.length) return;
      setActive((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + ordered.length) % ordered.length);
    } else if (event.key === "Enter" && (event.target === search.current || event.target === fieldInput.current)) {
      event.preventDefault();
      if (ordered[active]) choose(ordered[active]);
    }
  };
  const Icon = (kind: SwitcherDocument["kind"]) =>
    kind === "metadata" ? MdOutlineDescription : kind === "page" ? MdCode : MdOutlineWidgets;
  const renderRow = ({ item, depth }: { item: SwitcherDocument; depth: number }) => {
    const index = ordered.indexOf(item);
    const ItemIcon = Icon(item.kind);
    const current = item.kind !== "builtin" && item.id === activeId;
    return (
      <div
        key={item.kind + ":" + item.id}
        className={"studio-switcher-row" + (index === active ? " is-active" : "") + (depth ? " is-nested" : "")}
        onPointerMove={() => setActive(index)}
      >
        <button
          type="button"
          role="option"
          id={"studio-switcher-" + index}
          data-switcher-index={index}
          data-document-id={item.id}
          data-document-kind={item.kind}
          aria-selected={index === active}
          aria-current={current ? "page" : undefined}
          tabIndex={-1}
          onClick={() => choose(item)}
        >
          <ItemIcon aria-hidden="true" />
          <span>{item.label}</span>
          {item.detail && <small>{item.detail}</small>}
          {current && <i aria-hidden="true" />}
        </button>
        {item.kind === "page" && onEditPage && !readOnly && (
          <button
            type="button"
            className="studio-icon-button"
            aria-label={"Edit " + item.label + " page"}
            title="Edit name and route"
            onClick={() => {
              close(false);
              onEditPage(item.id);
            }}
          >
            <MdOutlineEdit aria-hidden="true" />
          </button>
        )}
        {item.kind === "component" && onPlace && !readOnly && (
          <button
            type="button"
            className="studio-icon-button"
            aria-label={"Place " + item.label}
            title="Place on a page"
            onClick={() => {
              close(false);
              onPlace(item.label);
            }}
          >
            <MdSubdirectoryArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };
  const renderLayer = (layer: Layer): ReactNode => (
    <div key={layer.key} role="group" aria-label={layer.title} className={"studio-switcher-layer is-level-" + layer.level}>
      <button
        type="button"
        className="studio-switcher-section"
        aria-expanded={isOpen(layer.key)}
        tabIndex={-1}
        onClick={() => toggle(layer.key)}
      >
        <MdChevronRight aria-hidden="true" className="studio-switcher-fold" />
        {layer.title}
        <small>{layer.items.length + (layer.children ?? []).reduce((sum, child) => sum + child.items.length, 0)}</small>
      </button>
      {isOpen(layer.key) && (
        <>
          {layer.items.map(renderRow)}
          {layer.children?.map(renderLayer)}
        </>
      )}
    </div>
  );


  return (
    <>
      {variant === "input" ? (
        <label ref={field} data-document-switcher className="studio-app-search studio-switcher-field" title="Switch page or component (Ctrl+P)">
          <MdCode aria-hidden="true" />
          <input
            ref={fieldInput}
            type="search"
            role="combobox"
            value={query}
            placeholder={label}
            aria-label={"Pages and components (" + label + ")"}
            aria-expanded={open}
            aria-controls="studio-switcher-results"
            aria-activedescendant={open && ordered[active] ? "studio-switcher-" + active : undefined}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onKeyDown={onKey}
          />
          <kbd aria-hidden="true">Ctrl P</kbd>
        </label>
      ) : variant === "icon" ? (
        <button
          ref={button}
          type="button"
          data-document-switcher
          className="studio-icon-button studio-switcher-icon"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={"Pages and components (" + label + ")"}
          title="Switch page or component"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <MdExpandMore aria-hidden="true" />
        </button>
      ) : (
        <button
          ref={button}
          type="button"
          data-document-switcher
          className="studio-switcher-button"
          aria-haspopup="dialog"
          aria-expanded={open}
          title="Switch page or component"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <MdCode aria-hidden="true" />
          <span>{label}</span>
          <MdExpandMore aria-hidden="true" className="studio-switcher-chevron" />
        </button>
      )}
      {!readOnly && (
        <button
          type="button"
          className="studio-icon-button studio-switcher-add"
          aria-label="New page or component"
          title="New page or component"
          aria-haspopup="menu"
          aria-expanded={!!addMenu}
          // While it's open, this button closes it (not the menu's own
          // click-outside, which would close it only to reopen it here).
          onPointerDown={(event) => addMenu && event.stopPropagation()}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setAddMenu(addMenu ? undefined : { x: box.left, y: box.bottom + 4 });
          }}
        >
          <MdAdd aria-hidden="true" />
        </button>
      )}
      {addMenu && <StudioContextMenu label="New" x={addMenu.x} y={addMenu.y} items={addItems} onClose={() => setAddMenu(undefined)} />}
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label="Pages and components"
            className="studio-switcher"
            style={position}
            onKeyDown={onKey}
          >

            {variant !== "input" && (
            <label className="studio-switcher-search">
              <MdSearch aria-hidden="true" />
              <input
                ref={search}
                type="search"
                value={query}
                placeholder="Search pages and components"
                aria-label="Search pages and components"
                aria-controls="studio-switcher-results"
                aria-activedescendant={ordered[active] ? "studio-switcher-" + active : undefined}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            )}
            <div className="studio-switcher-results" id="studio-switcher-results" role="listbox" aria-label="Results">
              {layers.map(renderLayer)}
              {!layers.length && <p className="studio-switcher-empty">Nothing matches “{query.trim()}”.</p>}
            </div>
            {!readOnly && (
              <footer className="studio-switcher-actions">
                {onAddPage && (
                  <button
                    type="button"
                    className="studio-visual-add"
                    disabled={!canAddPage}
                    title={canAddPage ? undefined : "An app can have up to 20 pages"}
                    onClick={() => {
                      close(false);
                      onAddPage();
                    }}
                  >
                    <MdAdd aria-hidden="true" /> New page
                  </button>
                )}
                <button
                  type="button"
                  className="studio-visual-add"
                  onClick={() => {
                    close(false);
                    onCreateComponent();
                  }}
                >
                  <MdAdd aria-hidden="true" /> New component
                </button>
              </footer>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

export default DocumentSwitcher;

