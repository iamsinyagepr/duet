import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { DOCS } from "../pages";
import registry from "../../../registry/registry.json";
import { url } from "../base";

type SearchKind = "docs" | "reference" | "token";
type SearchResult = {
  kind: SearchKind;
  label: string;
  detail: string;
  href: string;
};
type RegistryEntry = {
  name: string;
  group?: string;
  parameters: [string, string][];
};

const entries: RegistryEntry[] = [...registry.constructors, ...registry.functions].map((entry) => ({
  name: entry.name,
  group: entry.group,
  parameters: entry.parameters.map(([name, type]): [string, string] => [name, type]),
}));
const tokenFamilies = (registry.tokenFamilies as [string, string[]][]).filter(([name]) => !/Icons$/.test(name));
const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const sections: { kind: SearchKind; title: string }[] = [
  { kind: "docs", title: "Documentation" },
  { kind: "reference", title: "Duet reference" },
  { kind: "token", title: "Tokens" },
];

export function QuickSearch() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const results = useMemo((): SearchResult[] => {
    const q = normalize(query);
    const words = q.split(" ").filter(Boolean);
    const matches = (text: string) => words.every((word) => normalize(text).includes(word));
    const docs = DOCS.filter((page) => matches(`${page.nav} ${page.title} ${page.description} ${page.group}`))
      .slice(0, q ? 7 : 5)
      .map(
        (page): SearchResult => ({
          kind: "docs",
          label: page.nav,
          detail: page.description,
          href: url(page.path),
        }),
      );
    if (!q) return docs;

    const reference = entries
      .filter((entry) => matches(`${entry.name} ${entry.group ?? "Functions"} ${entry.parameters.map(([name, type]) => `${name} ${type}`).join(" ")}`))
      .sort((a, b) => Number(!normalize(a.name).includes(q)) - Number(!normalize(b.name).includes(q)))
      .slice(0, 10)
      .map(
        (entry): SearchResult => ({
          kind: "reference",
          label: entry.name,
          detail: entry.parameters.length
            ? entry.parameters.map(([name, type]) => `${name}: ${type}`).join(" · ")
            : entry.group ?? "No parameters",
          href: url(`/docs/reference#${slug(entry.name)}`),
        }),
      );
    const tokens = tokenFamilies
      .flatMap(([family, values]) =>
        values.map((value) => ({
          family,
          value,
          terms: `${family}.${value}`,
        })),
      )
      .filter((token) => matches(token.terms))
      .slice(0, 8)
      .map(
        (token): SearchResult => ({
          kind: "token",
          label: token.terms,
          detail: "Token family",
          href: url("/docs/reference#tokens"),
        }),
      );
    return [...docs, ...reference, ...tokens];
  }, [query]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
        setOpen(true);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  useEffect(() => {
    panel.current?.querySelector(`[data-search-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      input.current?.blur();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!results.length) return;
      setActive((current) => (current + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else if (event.key === "Enter" && results[active]) {
      event.preventDefault();
      window.location.assign(results[active].href);
    }
  };

  let index = 0;
  return (
    <div className="quick-search" ref={root}>
      <label className="quick-search-field">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.8" cy="10.8" r="6.3" />
          <path d="m15.5 15.5 4.2 4.2" />
        </svg>
        <input
          ref={input}
          type="search"
          role="combobox"
          value={query}
          placeholder="Search docs & widgets"
          aria-label="Search Duet and CDSL documentation"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? "quick-search-results" : undefined}
          aria-activedescendant={open && results.length ? `quick-search-option-${active}` : undefined}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        <kbd aria-hidden="true">Ctrl K</kbd>
      </label>
      {open &&
        createPortal(
          <div
            ref={panel}
            id="quick-search-results"
            className="quick-search-panel"
            role="listbox"
            aria-label="Documentation and Duet reference"
          >
            {sections.map((section) => {
              const items = results.filter((result) => result.kind === section.kind);
              if (!items.length) return null;
              return (
                <div key={section.kind} role="group" aria-label={section.title} className="quick-search-section">
                  <p>{section.title}</p>
                  {items.map((result) => {
                    const itemIndex = index++;
                    return (
                      <a
                        key={`${result.kind}:${result.label}`}
                        id={`quick-search-option-${itemIndex}`}
                        href={result.href}
                        role="option"
                        aria-selected={itemIndex === active}
                        data-search-index={itemIndex}
                        className={"quick-search-result" + (itemIndex === active ? " is-active" : "")}
                        onPointerMove={() => setActive(itemIndex)}
                        onClick={() => setOpen(false)}
                      >
                        <span>
                          <strong>{result.label}</strong>
                          <small>{result.detail}</small>
                        </span>
                        <small className="quick-search-kind">{section.title}</small>
                      </a>
                    );
                  })}
                </div>
              );
            })}
            {!results.length && <p className="quick-search-empty">No docs or reference entries match “{query.trim()}”.</p>}
            <p className="quick-search-hint">↑ ↓ to navigate · Enter to open · Esc to close</p>
          </div>,
          document.body,
        )}
    </div>
  );
}
