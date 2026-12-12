// Synced from Duet Studio (studio/src/lib/studio/studioLookup.ts). Edit it there, then npm run sync.
/**
 * Duet's reference, a part at a time: what Studio's `lookup`, `search` and
 * `example` tools (src/cli/studioMcp.ts) answer, so a session reads only the
 * widgets, tokens and types a change needs instead of a reference up front.
 *
 * Everything here is generated from Studio's own registry, rules and
 * bindings, the same sources the editor checks against, so it can't drift
 * from what the editor accepts.
 */
import { bindingFields, rootBindingTypes } from "./dataBindings";
import { CLIENT_RESOURCES } from "./pageData";
import { STUDIO_EXAMPLES } from "./exampleSources";
import { toBlockSource } from "./blockSource";
import { constructors, functions, tokenFamilies, type ReferenceEntry } from "./registry";
import { sdkSchemas } from "./sdkBindingSchema";
import { WIDGET_RULES } from "./widgetRules";

/** The most one answer carries: a group or an example is a few thousand characters. */
const MAX_ANSWER_CHARS = 12_000;
/** The most names a search lists. */
const MAX_SEARCH_RESULTS = 25;

export const REFERENCE_KEY = "`!` marks a required parameter. Each entry: **Name**(parameters): what it is, then a usage line.";

/**
 * Every data type expressions reach (the tenant API's, which pages import,
 * and the root bindings', two levels in), each with its fields: `Store`: id,
 * name, logo_url…
 */
export function dataTypes(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const visit = (type: unknown, depth: number) => {
    if (typeof type !== "string" || depth > 2) return;
    const base = type.replace(/\s*\|\s*(null|undefined)/g, "").replace(/\[\]$/, "").trim();
    if (seen.has(base)) return;
    const fields = bindingFields(base);
    if (!Object.keys(fields).length) return;
    seen.set(base, Object.keys(fields));
    for (const field of Object.values(fields)) visit(field.type, depth + 1);
  };
  for (const type of Object.keys(sdkSchemas)) visit(type, 0);
  for (const type of Object.values(rootBindingTypes)) visit(type, 0);
  // The app's own (Client.cart(), Client.checkout()…): what the store's actions change.
  for (const { type } of Object.values(CLIENT_RESOURCES)) visit(type, 0);
  return seen;
}

export function groupsOf(entries: ReferenceEntry[]): Map<string, ReferenceEntry[]> {
  const groups = new Map<string, ReferenceEntry[]>();
  for (const entry of entries) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  return groups;
}

/** One widget's or function's full entry: its parameters, what it is, a usage line, and its rules. */
export function entryText(item: ReferenceEntry): string {
  const params = Object.entries(item.parameters)
    .map(([name, type]) => `${name}${item.required.includes(name) ? "!" : ""}: ${type}`)
    .join(", ");
  const out = [`- **${item.name}**(${params}): ${item.description}`, `  \`${item.usage}\``];
  // Where it can go and what it needs together, as the checker holds it.
  for (const rule of WIDGET_RULES[item.name] ?? []) out.push(`  Rule: ${rule.rule} Right: \`${rule.right}\``);
  return out.join("\n");
}

/** A name with its required parameters: `Image(src)`. */
function signature(item: ReferenceEntry): string {
  return item.required.length ? `${item.name}(${item.required.join(", ")})` : item.name;
}

/** The examples a session can ask for: the shortest few, in the form Studio writes. */
export function lookupExamples(): { name: string; source: string }[] {
  return [...STUDIO_EXAMPLES]
    .filter((example) => example.source.length < 6000)
    .sort((a, b) => a.source.length - b.source.length)
    .slice(0, 4)
    .map((example) => ({ name: example.name, source: toBlockSource(example.source) }));
}

/**
 * The guides too long for every message: a page's file and data, routes and
 * search params, and how a component gets its data. `lookup` answers each by
 * its name.
 */
export const TOPICS: Record<string, string> = {
  page: `A page file is a \`Page(name:, route:, seo:)\` header and then its blocks; it has no options, variants, kind,
description or dsl:

\`\`\`
Page(name: "Dish", route: Route(path: "/dishes/$dish"), seo: Seo(title: "\${dish.name}", schema: Schema.product(of: dish)))

usingServer(
  dish<Product>(src: Tenant.product(id: route.dish)),
  store<Store>(src: Tenant.store(store: dish.store_id)),
)

usingClient(
  stores<Store[]>(src: Tenant.stores()),
)

State(
  quantity: Number(default: 1),
)

Build(
  Column(gap: Space.md, children: [Text(child: dish.name), DishCard(product: dish)])
)
\`\`\`

\`usingServer\` is data the website fetches on its server and renders into the page (the SEO can read it);
\`usingClient\`, data the browser fetches once the page shows (it can read server data, not the other way). A website
sends each import with only the fields its page (and the components it places) reads; a record handed whole to an
action (AddToCart, ChooseStore) or read whole is sent whole. Each entry is \`name<Type>(src: …)\`, read by its name
(\`dish.name\`). For \`Tenant.…\` (the business's API; \`lookup(["Page"])\` lists them) the type is the source's:
\`Tenant.stores()\` is \`<Store[]>\` (its list), \`Tenant.product()\` \`<Product>\`; the checker says when it isn't.
\`Http(url: ..., params: [Param(...)])\` reads another API, typed as one of the API's types or \`<Json>\`, with \`select:\`
for a part of the answer. \`Client.…\` is what the app itself holds, read live as it changes, in \`usingClient\` only and
without parameters: \`cart<Cart>(src: Client.cart())\` (lines, count, total_cents), \`Client.store()\` (the chosen store),
\`Client.stores()\` (StoreSearch: results, loading), \`Client.location()\` (label, latitude, longitude, set, locating, error,
places, cities), \`Client.checkout()\` (the choices and their quote), \`Client.session()\` (signed_in, signing_in, error),
\`Client.choices()\` (the open product's option groups) and \`Client.review()\`. Nothing is assumed: a name that isn't
imported is an error, and the checker says which import to add. Each parameter says where its value comes from:
\`route.x\` (a $param of the path), \`query.x\`, \`site.store\`, an earlier entry's field (\`dish.store_id\`) or a value.
pages.json only names pages: their route, data and SEO are in their files.`,
  routes: `A store's own pages carry the store in their address and read it on the server: the menu at \`/stores/$storeId\`, a
product at \`/stores/$storeId/products/$productId\`, \`/stores/$storeId/cart\` and \`/stores/$storeId/checkout\`, each with
\`store<Store>(src: Tenant.store(store: route.storeId))\` first in usingServer (not Client.store()), so the store and its
currency are in the first render. Route.menu / Route.cart / Route.checkout fill $storeId themselves.

A route may declare its search params, \`?city=\` in its address:
\`Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1)))\`, read by its data as
\`query.city\` (one it doesn't declare is a mistake; one the address doesn't give is its default). A
\`Navigate(to: "/stores", search: Search(city: state.city))\` passes them. In \`Seo(...)\`, \`sitemap: false\` leaves the page
out of the website's sitemap.xml, and \`index: false\` asks search engines not to index it.`,
  components: `A component never has a route or data of its own: what it shows of a page's data comes in through a typed option
(\`product<Product>(required: true)\` in its Options), read as \`options.product.name\` and passed where it's placed
(\`DishCard(product: dish)\`). A component may import the customer's own data in its own \`usingClient\`
(\`cart<Cart>(src: Client.cart())\`, for a header's cart count); anything else a page passes it.

A component's blocks: \`Options\` (data as \`name<Type>(required: …)\`, \`name<Type[]>()\`; others \`name: String(…)\`,
\`Number\`, \`Bool\`, \`Color\`, \`Enum\`, \`Slot\` (another component) or \`Action\`), \`State\` (\`name: String(default: …)\`,
\`Number\`, \`Bool\`), \`Parts\` (\`name: <widget>\`, placed with \`Use(part: "name")\`), and \`Build(<widget>)\`, or for several
layouts \`Variants(compact: Variant(label: "Compact", options: Options(…), Build(…)), …)\` with \`defaultVariant:\` in the header.`,
  bindings: `Names every file can read without importing them:\n${Object.entries(rootBindingTypes)
    .map(([name, type]) => `- \`${name}\`: ${Array.isArray(type) ? `{ ${type.join(", ")} }` : type}`)
    .join("\n")}`,
};

/** What `lookup` takes besides a name: shown when one isn't found, and in CLAUDE.md. */
export function lookupKinds(): string {
  return `a widget or function name (\`Image\`, \`formatMoney\`), a group (\`Layout\`), a token family (\`Color\`), a data type (\`Store\`), or a guide (${Object.keys(TOPICS)
    .map((topic) => `\`${topic}\``)
    .join(", ")})`;
}

function tokenText(family: string): string {
  return `**${family}**: ${tokenFamilies[family].map((name) => `${family}.${name}`).join(", ")}`;
}

/** How alike two names are: the edits between them (for "did you mean"). */
function distance(a: string, b: string): number {
  a = a.toLowerCase();
  b = b.toLowerCase();
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row.push(Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    previous = row;
  }
  return previous[b.length];
}

/** Every name lookup answers, for "did you mean". */
function allNames(): string[] {
  return [
    ...constructors.map((item) => item.name),
    ...functions.map((item) => item.name),
    ...groupsOf(constructors).keys(),
    ...Object.keys(tokenFamilies),
    ...dataTypes().keys(),
    ...Object.keys(TOPICS),
  ];
}

function didYouMean(name: string): string {
  const close = allNames()
    .map((candidate) => ({ candidate, d: distance(name, candidate) }))
    .filter(({ candidate, d }) => d <= Math.max(2, Math.floor(name.length / 3)) || candidate.toLowerCase().includes(name.toLowerCase()))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map(({ candidate }) => candidate);
  return `No ${name} in Duet${close.length ? `: did you mean ${close.join(", ")}?` : "."} Lookup takes ${lookupKinds()}; \`search\` finds by words.`;
}

/** One name's answer, or undefined when nothing is called that. */
function lookupOne(name: string): string | undefined {
  const exact = (items: ReferenceEntry[]) => items.find((item) => item.name === name) ?? items.find((item) => item.name.toLowerCase() === name.toLowerCase());
  const entry = exact(constructors) ?? exact(functions);
  if (entry) return entryText(entry);
  const lower = name.toLowerCase();
  if (TOPICS[lower]) return TOPICS[lower];
  const family = Object.keys(tokenFamilies).find((key) => key.toLowerCase() === lower);
  if (family) return tokenText(family);
  const type = [...dataTypes()].find(([key]) => key.toLowerCase() === lower);
  if (type) return `${type[0]}: ${type[1].join(", ")}`;
  const group = [...groupsOf(constructors)].find(([key]) => key.toLowerCase() === lower);
  if (group) return `# ${group[0]} widgets\n\n${REFERENCE_KEY}\n\n${group[1].map(entryText).join("\n")}`;
  if (lower === "functions") return `# Functions\n\n${REFERENCE_KEY}\n\n${functions.map(entryText).join("\n")}`;
  return undefined;
}

/**
 * The reference for each name: a widget's or function's full entry, a
 * group's widgets, a token family's names, a data type's fields or a guide.
 * A name Duet doesn't have says so, with the closest ones it does.
 */
export function lookup(names: string[]): string {
  const answers = names
    .map((name) => name.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((name) => lookupOne(name) ?? didYouMean(name));
  if (!answers.length) return `Name what to look up: ${lookupKinds()}.`;
  const text = answers.join("\n\n");
  return text.length > MAX_ANSWER_CHARS ? text.slice(0, MAX_ANSWER_CHARS - 1) + "…\n(cut short: look up fewer names at once)" : text;
}

/**
 * Widgets and functions whose name, group or description has every word of
 * the query: a line each, `Name(required) [group]: what it is`, for when the
 * name isn't known.
 */
export function search(query: string): string {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return "Search for some words, like `image carousel` or `money`.";
  const scored = [...constructors, ...functions]
    .map((item) => {
      const name = item.name.toLowerCase();
      const haystack = `${name} ${item.group.toLowerCase()} ${item.description.toLowerCase()}`;
      if (!words.every((word) => haystack.includes(word))) return undefined;
      return { item, score: words.filter((word) => name.includes(word)).length };
    })
    .filter((hit): hit is { item: ReferenceEntry; score: number } => Boolean(hit))
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return `Nothing in Duet matches "${query}". Try fewer or other words; a thing Duet can't do can be asked for with Add component → Request a component.`;
  const lines = scored.slice(0, MAX_SEARCH_RESULTS).map(({ item }) => {
    const description = item.description.length > 90 ? item.description.slice(0, 89) + "…" : item.description;
    return `- ${signature(item)} [${item.group}]: ${description}`;
  });
  if (scored.length > MAX_SEARCH_RESULTS) lines.push(`… ${scored.length - MAX_SEARCH_RESULTS} more: search with more words.`);
  return lines.join("\n") + "\n\n`lookup` a name for its parameters.";
}

/** An example component's whole source, or the list of them. */
export function example(name?: string): string {
  const examples = lookupExamples();
  const found = name && examples.find((item) => item.name.toLowerCase() === name.trim().toLowerCase());
  if (found) return `## ${found.name}\n\n\`\`\`\n${found.source.trim()}\n\`\`\``;
  return `${name ? `No example called ${name}. ` : ""}Examples: ${examples.map((item) => item.name).join(", ")}.`;
}

/** Names only, a line per group: what exists, in the fewest words (CLAUDE.md's index). */
export function namesIndex(): string {
  const widgets = [...groupsOf(constructors)].map(([group, items]) => `- ${group}: ${items.map((item) => item.name).join(", ")}`);
  return [
    ...widgets,
    `- Functions: ${functions.map((item) => item.name).join(", ")}`,
    `- Token families: ${Object.keys(tokenFamilies).join(", ")}`,
    `- Data types: ${[...dataTypes().keys()].join(", ")}`,
  ].join("\n");
}
