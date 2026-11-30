import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MdMenuBook, MdPlayCircleOutline, MdSearch } from "react-icons/md";
import { constructors, functions, type ReferenceEntry } from "../../../../lib/studio/registry";
import { useStudioCommand } from "../../../functions/studio/studio-commands/index";
import { STUDIO_TOURS, type StudioTour } from "../../how-to/studioTours";
import { ReferenceDetail } from "../reference-detail/ReferenceDetail";

type Result = { kind: "guide"; tour: StudioTour } | { kind: "reference"; entry: ReferenceEntry };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const ENTRIES = [...constructors, ...functions];

/**
 * Studio's search, in the app bar (the desktop title bar, or beside Claude
 * and Run on the web): the Duet reference and Studio's guides, kept apart
 * from the project's pages and components (the file tree and its switcher,
 * Ctrl+P). Ctrl+K puts the cursor in it. A highlighted reference shows its
 * info card; choosing it opens its docs. A guide plays over the editor.
 */
export function StudioSearch({
  onOpenReference,
  onPlayGuide,
}: {
  onOpenReference(name: string): void;
  onPlayGuide(tour: StudioTour): void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 420 });
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLLabelElement>(null);
  const side = useRef<HTMLDivElement>(null);

  useStudioCommand("search", () => {
    input.current?.focus();
    input.current?.select();
    setOpen(true);
  });

  const results = useMemo((): Result[] => {
    const q = norm(query);
    const words = q.split(" ").filter(Boolean);
    const hits = (text: string) => words.every((word) => text.includes(word));
    const guides = STUDIO_TOURS.filter((tour) => !q || hits(norm(tour.title + " " + tour.summary))).map(
      (tour): Result => ({ kind: "guide", tour }),
    );
    if (!q) return guides;
    // The reference: a name match first, then one by what it does or takes.
    const references = ENTRIES.filter((entry) =>
      hits(norm(entry.name + " " + entry.group + " " + entry.description + " " + Object.keys(entry.parameters).join(" "))),
    )
      .sort((a, b) => Number(!norm(a.name).includes(q)) - Number(!norm(b.name).includes(q)))
      .slice(0, 12)
      .map((entry): Result => ({ kind: "reference", entry }));
    return [...references, ...guides];
  }, [query]);
  useEffect(() => setActive(0), [query]);

  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    const width = Math.min(560, Math.max(rect.width, 420), window.innerWidth - 16);
    setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: rect.bottom + 6, width });
  }, [open, query]);
  // The highlighted reference's card sits beside the list, on whichever side
  // has room; on a screen too narrow for either, below the list inside it.
  const sideWidth = 340;
  const sideLeft =
    position.left + position.width + 8 + sideWidth <= window.innerWidth - 8
      ? position.left + position.width + 8
      : position.left - 8 - sideWidth >= 8
        ? position.left - 8 - sideWidth
        : undefined;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !box.current?.contains(target) && !side.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const choose = (result: Result) => {
    setOpen(false);
    setQuery("");
    input.current?.blur();
    if (result.kind === "guide") onPlayGuide(result.tour);
    else onOpenReference(result.entry.name);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      input.current?.blur();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!results.length) return;
      setActive((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      choose(results[active]);
    }
  };
  useEffect(() => {
    panel.current?.querySelector(`[data-search-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const highlighted = results[active];
  const section = (kind: Result["kind"], title: string) => {
    const items = results.map((result, index) => ({ result, index })).filter(({ result }) => result.kind === kind);
    if (!items.length) return null;
    return (
      <div role="group" aria-label={title} className="studio-app-search-group">
        <p className="studio-app-search-group-title">{title}</p>
        {items.map(({ result, index }) => {
          const Icon = result.kind === "guide" ? MdPlayCircleOutline : MdMenuBook;
          const label = result.kind === "guide" ? result.tour.title : result.entry.name;
          const detail = result.kind === "guide" ? result.tour.summary : result.entry.group;
          return (
            <button
              key={result.kind + ":" + label}
              type="button"
              role="option"
              data-search-index={index}
              aria-selected={index === active}
              className={"studio-app-search-result" + (index === active ? " is-active" : "")}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(result)}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
              <small>{detail}</small>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <label ref={box} className="studio-app-search">
        <MdSearch aria-hidden="true" />
        <input
          ref={input}
          type="search"
          value={query}
          placeholder="Search Duet and the guides"
          aria-label="Search Duet and the guides"
          aria-expanded={open}
          aria-controls="studio-app-search-results"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={onKey}
        />
        <kbd aria-hidden="true">Ctrl K</kbd>
      </label>
      {open &&
        createPortal(
          <div
            ref={panel}
            id="studio-app-search-results"
            role="listbox"
            aria-label="Duet reference and guides"
            className="studio-app-search-panel"
            style={position}
          >
            <div className="studio-app-search-results">
              {section("reference", "Duet reference")}
              {section("guide", "Guides")}
              {!results.length && <p className="studio-app-search-empty">Nothing matches “{query.trim()}”.</p>}
              {!query.trim() && <p className="studio-app-search-empty">Type a widget, action or function to see its parameters and an example.</p>}
            </div>
            {highlighted?.kind === "reference" && sideLeft === undefined && (
              <ReferenceDetail entry={highlighted.entry} hint="Enter opens it in the docs." />
            )}
          </div>,
          document.body,
        )}
      {open &&
        highlighted?.kind === "reference" &&
        sideLeft !== undefined &&
        createPortal(
          <div ref={side} className="studio-app-search-side" style={{ left: sideLeft, top: position.top, width: sideWidth }}>
            <ReferenceDetail entry={highlighted.entry} hint="Enter opens it in the docs." />
          </div>,
          document.body,
        )}
    </>
  );
}

export default StudioSearch;
