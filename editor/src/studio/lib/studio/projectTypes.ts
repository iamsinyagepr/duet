// Synced from Duet Studio (studio/src/lib/studio/projectTypes.ts). Edit it there, then npm run sync.
// A project's own types (types.duet), beside the API's (bindings.json): the
// shape of data the project brings itself (a data file, another API's
// answer), so a page that declares dish<Dish> is checked, and completed, as
// it is for the API's. The Go compiler's cdsl/types.go holds the same rules.
//
//   Type(name: "Dish", fields: {
//     id: "string",
//     price_cents: "Cents",
//     sides: "Side[]",
//     note: "string | null",
//   })
import { isApiType, setProjectTypes } from "./dataBindings";
import type { StudioDiagnostic } from "./languageService";
import { parseExpressions, type Expr } from "./parser";

/** The file a project's types are in, beside duet.json. */
export const TYPES_FILE = "types.duet";

export type ProjectTypes = Record<string, { name: string; type: string }[]>;

const TYPE_NAME = /^[A-Z][A-Za-z0-9]{0,63}$/;
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const PRIMITIVES = new Set(["string", "number", "boolean", "Cents", "json"]);

const text = (expr: Expr | undefined) => (expr?.type === "literal" && typeof expr.value === "string" ? expr.value : "");

/** types.duet's declarations, by name, and what's wrong with any. */
export function analyzeTypes(source: string | undefined): { types: ProjectTypes; diagnostics: StudioDiagnostic[] } {
  const types: ProjectTypes = {};
  const diagnostics: StudioDiagnostic[] = [];
  if (!source?.trim()) return { types, diagnostics };
  const parsed = parseExpressions(source);
  if (parsed.diagnostics.length) return { types, diagnostics: parsed.diagnostics };
  const report = (expr: { from: number; to: number }, message: string) =>
    diagnostics.push({ code: "type", severity: "error", message, from: expr.from, to: expr.to });
  const references: { expr: Expr; type: string }[] = [];
  for (const item of parsed.items) {
    if (item.type !== "call" || item.name !== "Type") {
      report(item, 'types.duet holds Type(name: "Dish", fields: { name: "string", … }) declarations, one after another.');
      continue;
    }
    const name = text(item.args.name);
    if (!TYPE_NAME.test(name)) {
      report(item.args.name ?? item, 'A type\'s name starts with a capital letter: Type(name: "Dish", …).');
      continue;
    }
    if (isApiType(name) || PRIMITIVES.has(name)) {
      report(item.args.name, name + " is one of the API's types already: give yours another name.");
      continue;
    }
    if (types[name]) {
      report(item.args.name, "There's another type named " + name + " above.");
      continue;
    }
    const given = item.args.fields;
    if (!given || given.type !== "record" || !Object.keys(given.entries).length) {
      report(given ?? item, 'A type\'s fields are a record of each field\'s type: fields: { name: "string", price_cents: "Cents" }.');
      continue;
    }
    const fields: { name: string; type: string }[] = [];
    for (const [key, value] of Object.entries(given.entries)) {
      if (!FIELD_NAME.test(key)) {
        report(value, key + " isn't a field name: letters, digits and _.");
        continue;
      }
      const type = text(value).trim();
      if (!type) {
        report(value, 'A field\'s type is text: "string", "number", "boolean", "Cents", a type\'s name, with [] for a list.');
        continue;
      }
      fields.push({ name: key, type });
      references.push({ expr: value, type });
    }
    types[name] = fields;
  }
  for (const { expr, type } of references) {
    let base = type.replace(/\s*\|\s*(?:null|undefined)/g, "").trim();
    while (base.endsWith("[]")) base = base.slice(0, -2);
    if (PRIMITIVES.has(base) || isApiType(base) || types[base]) continue;
    report(expr, "There's no type " + base + ": a field is string, number, boolean, Cents, json, one of the API's types or one declared here.");
  }
  return { types, diagnostics };
}

/** Reads types.duet and makes its types the ones the editor checks and completes with. */
export function applyProjectTypes(source: string | undefined): StudioDiagnostic[] {
  const { types, diagnostics } = analyzeTypes(source);
  setProjectTypes(types);
  return diagnostics;
}

