/**
 * A template's words, editable without touching its design: the plain texts a
 * customer reads (headings, paragraphs, button and field labels, placeholders,
 * badges, choices), found in its pages and components, and replaced exactly
 * where they stand in the source. Nothing else in the source changes.
 *
 * A text is keyed by what it says: changing "Add to basket" changes it
 * wherever the template says it. Texts that carry live data ("Ready in
 * ${store.prep_time_minutes} minutes") aren't offered; their words are part of
 * the design.
 */
import { parseSource, type Expr } from "./parser";
import type { StudioExample } from "./types";

/** The arguments a customer reads, by constructor. */
const READABLE: Record<string, string[]> = {
  Text: ["child"],
  Button: ["label"],
  SubmitButton: ["label"],
  TextField: ["label", "placeholder", "helperText"],
  SearchField: ["label", "placeholder"],
  SelectField: ["label"],
  SelectOption: ["label"],
  Badge: ["label"],
  Checkbox: ["label"],
};

/** Longest text a business may write in place of one. */
export const MAX_TEXT_LENGTH = 300;

interface Slot {
  value: string;
  from: number;
  to: number;
}

const letters = /\p{L}/u;

/** The readable plain strings in one source, in order. */
function slots(source: string): Slot[] {
  const { root } = parseSource(source);
  if (!root) return [];
  const found: Slot[] = [];
  const readable = (expr: Expr | undefined) => {
    if (!expr) return;
    if (expr.type === "literal" && typeof expr.value === "string" && !expr.segments && letters.test(expr.value))
      found.push({ value: expr.value, from: expr.from, to: expr.to });
    // Words set inside a text with live data ("${"Add to order"} · ${total}"):
    // the words are the business's, the data stays.
    if (expr.type === "literal" && expr.segments)
      for (const segment of expr.segments) if (typeof segment !== "string") readable(segment);
    // Either branch of a choice of words ("me.is_anonymous ? … : …").
    if (expr.type === "conditional") {
      readable(expr.yes);
      readable(expr.no);
    }
  };
  const walk = (expr: Expr | undefined) => {
    if (!expr) return;
    switch (expr.type) {
      case "call":
        for (const [name, value] of Object.entries(expr.args)) {
          if (READABLE[expr.name]?.includes(name)) readable(value);
          walk(value);
        }
        expr.positional.forEach(walk);
        return;
      case "list":
        expr.items.forEach(walk);
        return;
      case "conditional":
        walk(expr.condition);
        walk(expr.yes);
        walk(expr.no);
        return;
      case "binary":
        walk(expr.left);
        walk(expr.right);
        return;
      case "unary":
        walk(expr.child);
        return;
      case "index":
        walk(expr.target);
        walk(expr.index);
        return;
    }
  };
  walk(root);
  return found.sort((a, b) => a.from - b.from);
}

/** One text a template says, and the pages (or parts) it's on. */
export interface TemplateText {
  text: string;
  where: string[];
}

/** Every text a customer reads in a template, once each, in page order. */
export function templateTexts(example: StudioExample): TemplateText[] {
  const byText = new Map<string, TemplateText>();
  const add = (source: string, where: string) => {
    for (const { value } of slots(source)) {
      const entry = byText.get(value) ?? { text: value, where: [] };
      if (!entry.where.includes(where)) entry.where.push(where);
      byText.set(value, entry);
    }
  };
  for (const [name, source] of Object.entries(example.componentSources ?? {})) add(source, partName(name));
  for (const page of example.pages ?? []) add(page.source, page.name);
  if (!example.pages?.length) add(example.source, example.name);
  return [...byText.values()];
}

/** A component's name in words: "CafeTabs" → "Navigation", "CafeHeader" → "Header". */
function partName(name: string): string {
  if (/Tabs$/.test(name)) return "Navigation";
  if (/Header$/.test(name)) return "Header";
  return name;
}

/** A Duet string literal saying exactly [text]: escaped, never interpolated. */
export function cdslString(text: string): string {
  return (
    '"' +
    text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$").replace(/\n/g, "\\n").replace(/\t/g, "\\t") +
    '"'
  );
}

/** [source] with each readable text that [overrides] names replaced. */
function rewrite(source: string, overrides: Record<string, string>): string {
  let out = source;
  for (const slot of slots(source).reverse()) {
    const next = overrides[slot.value];
    if (next === undefined || next === slot.value || !next.trim()) continue;
    out = out.slice(0, slot.from) + cdslString(next.slice(0, MAX_TEXT_LENGTH)) + out.slice(slot.to);
  }
  return out;
}

/** [example] with the business's words: its design untouched. */
export function applyTextOverrides(example: StudioExample, overrides: Record<string, string>): StudioExample {
  if (!Object.keys(overrides).length) return example;
  return {
    ...example,
    source: rewrite(example.source, overrides),
    pages: example.pages?.map((page) => ({ ...page, source: rewrite(page.source, overrides) })),
    componentSources: example.componentSources
      ? Object.fromEntries(Object.entries(example.componentSources).map(([name, source]) => [name, rewrite(source, overrides)]))
      : example.componentSources,
  };
}
