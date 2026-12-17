import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { previewRead } from "./liveData";
import { TENANT_RESOURCES, requiredParams, type ClientResource, type PageDataImport, type TenantResource } from "./pageData";
import { clientValue } from "./clientData";

type Json = Record<string, any>;

/** What the preview knows without asking: its live connection or sample data. */
export interface PreviewImportContext {
  /** The live tenant API, when the preview is connected to one. */
  base?: string;
  /** The store the preview shows (the site's store, for "store" params). */
  storeId?: string;
  /** The page's route params as the preview opened it. */
  params: Record<string, string | undefined>;
  /** The preview's own data (live or samples), by binding name. */
  bindings: Json;
  /** A component's options, for what it fetches itself (options.sku). */
  options?: Record<string, unknown>;
}

/** Where each import is, as the runtimes say it (imports.dish): loading, error, empty, more. */
export function importStatuses(entries: PreviewDataEntry[]): Json {
  return Object.fromEntries(
    entries.map((entry) => [
      entry.name,
      {
        loading: entry.state === "loading" && !entry.loadingMore,
        error: entry.state === "failed" ? (entry.detail ?? "It couldn't be fetched.") : null,
        empty: !entry.loadingMore && (entry.state !== "ok" || entry.value == null || (Array.isArray(entry.value) && entry.value.length === 0) || entry.value === ""),
        more: entry.more === true,
        loadingMore: entry.loadingMore === true,
      },
    ]),
  );
}

/**
 * One Data of the page as the preview ran it: where it came from, what it
 * asked, how it went. Shown in the editor's Data panel (previewDataStatus.ts),
 * so it's never a guess whether the page shows live data, samples, or
 * nothing because a request failed.
 */
export interface PreviewDataEntry {
  name: string;
  /** How the source declares it: "Tenant.product(id: route.dish)", "Http(api.example.com)". */
  declared: string;
  /** live: from the connected API; sample: the preview's own sample data; none: not loaded. */
  source: "live" | "sample" | "none";
  state: "loading" | "ok" | "failed";
  /** What was asked: "GET /products/42", or an address. */
  request?: string;
  ms?: number;
  /** Why it failed, or why it's a sample or wasn't loaded. */
  detail?: string;
  /** What came back, for a look at its shape. */
  value?: unknown;
  /** Live, from the preview's cache: when it was fetched (ms since the epoch). */
  cachedAt?: number;
  /** A paged import (pages:): whether there may be another page. */
  more?: boolean;
  /** A paged import: whether LoadMore's next page is coming. */
  loadingMore?: boolean;
}

// ------------------------------------------------------------------ cache
//
// What the preview fetched live, by the address and what was asked: kept
// across saves (an edit that asks the same thing gets the same answer, with
// no request), until the editor's Refresh, which empties it in every window
// (a preview in a window of its own too). A failure isn't kept.

const answers = new Map<string, { value: unknown; at: number }>();
const MAX_ANSWERS = 200;
let generation = 0;
const generationListeners = new Set<() => void>();
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("upskale-studio-preview-data");

/** How many pages of each paged import the preview shows: LoadMore adds one. */
const wantedPages = new Map<string, number>();

function forget() {
  answers.clear();
  wantedPages.clear();
  generation++;
  for (const listener of generationListeners) listener();
}
if (channel) channel.onmessage = (event) => event.data === "refresh" && forget();

/** Fetches the page's data again, in this window and any other with a preview. */
export function refreshPreviewData() {
  forget();
  channel?.postMessage("refresh");
}

/** LoadMore in the preview: one more page of a paged import, the rest from the cache. */
export function loadMorePreview(name: string) {
  wantedPages.set(name, (wantedPages.get(name) ?? 1) + 1);
  generation++;
  for (const listener of generationListeners) listener();
}

function useGeneration(): number {
  return useSyncExternalStore(
    (listener) => {
      generationListeners.add(listener);
      return () => generationListeners.delete(listener);
    },
    () => generation,
    () => generation,
  );
}

/** An answer from the cache (with when it was fetched), or fetched and kept. */
async function cachedAnswer(key: string, load: () => Promise<unknown>): Promise<{ value: unknown; at?: number }> {
  const kept = answers.get(key);
  if (kept) return { value: kept.value, at: kept.at };
  const value = await load();
  if (answers.size >= MAX_ANSWERS) answers.delete(answers.keys().next().value!);
  answers.set(key, { value, at: Date.now() });
  return { value };
}

export interface PreviewImports {
  data: Json;
  /** Why an import isn't shown, for the preview's banner. */
  notes: string[];
  entries: PreviewDataEntry[];
}

function paramOf(param: NonNullable<PageDataImport["params"]>[number]): string {
  switch (param.from) {
    case "value":
      return JSON.stringify(param.value ?? "");
    case "store":
      return "site.store";
    case "import":
      return param.value ?? "";
    default:
      return param.from + "." + (param.value ?? "");
  }
}

function declaredOf(item: PageDataImport): string {
  if (item.source === "file") return `File(${item.file ?? ""})`;
  const params = (item.params ?? []).map((param) => `${param.name}: ${paramOf(param)}`).join(", ");
  if (item.source === "tenant") return `Tenant.${item.resource}(${params})`;
  if (item.source === "client") return `Client.${item.resource}()`;
  let host = item.url ?? "";
  try {
    host = new URL(item.url ?? "").host;
  } catch {
    // An address that isn't one yet: shown as written.
  }
  return `Http(${host}${params ? ", " + params : ""})`;
}

function read(value: unknown, path: string): unknown {
  let current: any = value;
  for (const key of path.split(".")) {
    if (current == null || key === "__proto__") return undefined;
    current = Array.isArray(current) && /^\d+$/.test(key) ? current[Number(key)] : current[key];
  }
  return current;
}

/**
 * A tenant import answered from the preview's own data when it isn't
 * connected (or a parameter isn't known yet): the same shapes the API sends.
 */
function fromBindings(item: PageDataImport, params: Record<string, string>, bindings: Json): unknown {
  const products: Json[] = bindings.products ?? [];
  const categories: Json[] = bindings.categories ?? [];
  switch (item.resource) {
    case "product":
      return products.find((product) => String(product.id) === params.id) ?? products[0] ?? null;
    case "products":
      return { data: params.category_id ? products.filter((product) => product.category_id === params.category_id) : products };
    case "store":
      return bindings.store ?? null;
    case "menu": {
      if (bindings.menu) return bindings.menu;
      // The samples as a menu: each category with its products, the rest uncategorised.
      const known = new Set(categories.map((category) => category.id));
      return {
        store: bindings.store,
        categories: categories.map((category) => ({
          ...category,
          products: products.filter((product) => product.category_id === category.id),
        })),
        uncategorised: products.filter((product) => !known.has(product.category_id)),
      };
    }
    case "categories":
      return { data: categories };
    case "category":
      return categories.find((category) => String(category.id) === params.id) ?? categories[0] ?? null;
    case "stores":
      return { data: bindings.stores ?? [] };
    case "cuisines":
      return bindings.cuisinesPage ?? { data: bindings.cuisines ?? [] };
    case "cities":
      return { data: bindings.cities ?? [] };
    case "deliveryOptions":
      return bindings.deliveryOptions ?? null;
    case "reviews":
      return { data: bindings.reviews ?? [] };
    // The signed-in customer's, as the preview's sample customer has them.
    case "me":
      return bindings.customer ?? bindings.user ?? null;
    case "history":
      return { data: bindings.orders ?? [] };
    case "order":
      return (bindings.orders ?? []).find((order: Json) => String(order.id) === params.id) ?? bindings.order ?? bindings.orders?.[0] ?? null;
    case "addresses":
      return { data: bindings.addresses ?? [] };
  }
  return null;
}

/**
 * A page's imports as bindings, as the runtimes read them (importedBindings
 * in the web runtime, studioImported in Flutter's): one not fetched leaves
 * the built-in of its name; an imported menu brings its store, categories
 * and the products shown online.
 */
export function importedBindings(data: Json | undefined): Json {
  const out: Json = {};
  for (const [name, value] of Object.entries(data ?? {})) if (value != null) out[name] = value;
  const menu = out.menu;
  if (menu && typeof menu === "object" && Array.isArray(menu.categories)) {
    const categories = menu.categories as Json[];
    out.categories ??= categories;
    out.category ??= categories[0] ?? null;
    if (menu.store) out.store ??= menu.store;
    out.products ??= [
      ...categories.flatMap((category) => (Array.isArray(category?.products) ? category.products : [])),
      ...(Array.isArray(menu.uncategorised) ? menu.uncategorised : []),
    ].filter((product: Json) => product?.is_available_online !== false);
  }
  return out;
}

/**
 * A page's imports in the preview, run as the website runs them: in order,
 * each parameter from where its Data settings say. Tenant data comes from
 * the live connection (or the preview's samples); an external API is asked
 * from the browser; one sent with a secret can't be, and says so.
 */
/** The project's data files (data/*.json), by path: what a File(path: …) import reads in the preview. */
let previewDataFiles: Record<string, string> = {};
let previewDataKey = "";
export function setPreviewDataFiles(files: Record<string, string> | undefined): void {
  previewDataFiles = files ?? {};
  previewDataKey = JSON.stringify(previewDataFiles);
}

export function usePreviewImports(imports: PageDataImport[] | undefined, context: PreviewImportContext): PreviewImports {
  const [result, setResult] = useState<PreviewImports>({ data: {}, notes: [], entries: [] });
  // A Refresh runs them again, past the cache.
  const fresh = useGeneration();
  // A component's options, only those its imports read.
  const optionValues = (imports ?? []).flatMap((item) => (item.params ?? []).filter((param) => param.from === "option").map((param) => context.options?.[param.value ?? ""] ?? null));
  const key = JSON.stringify([imports ?? [], context.base ?? "", context.storeId ?? "", context.params, optionValues, fresh, imports?.some((item) => item.source === "file") ? previewDataKey : ""]);
  // The samples change with every render's bindings; read them when asked.
  const bindings = useMemo(() => context.bindings, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!imports?.length) {
      setResult({ data: {}, notes: [], entries: [] });
      return;
    }
    const controller = new AbortController();
    // Loading, each of them, until it's in: shown as it goes.
    const entries: PreviewDataEntry[] = imports.map((item) => ({
      name: item.name,
      declared: declaredOf(item),
      source: "none",
      state: "loading",
      ...(item.pages && (wantedPages.get(item.name) ?? 1) > 1 && { loadingMore: true }),
    }));
    const publish = (data: Json, notes: string[]) =>
      setResult({ data: { ...data }, notes: [...notes], entries: entries.map((entry) => ({ ...entry })) });
    setResult((current) => ({ ...current, entries: entries.map((entry) => ({ ...entry })) }));
    void (async () => {
      const data: Json = {};
      const notes: string[] = [];
      const search = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
      for (const [index, item] of imports.entries()) {
        const entry = entries[index];
        const started = performance.now();
        const done = (patch: Partial<PreviewDataEntry>) =>
          Object.assign(entry, { ms: Math.round(performance.now() - started), ...patch });
        if (item.source === "file") {
          // A data file of the project's: read as it is, the part it selects.
          const text = previewDataFiles[item.file ?? ""];
          if (text === undefined) {
            notes.push(`${item.name}: ${item.file} isn't in the project.`);
            done({ state: "failed", detail: `${item.file} isn't in the project: add it to data/.` });
            continue;
          }
          try {
            const value = JSON.parse(text);
            data[item.name] = item.select ? read(value, item.select) : value;
            done({ source: "live", state: "ok", value: data[item.name], detail: `from ${item.file}.` });
          } catch {
            done({ state: "failed", detail: `${item.file} isn't valid JSON.` });
          }
          continue;
        }
        const values: Record<string, string> = {};
        for (const param of item.params ?? []) {
          const key = param.value ?? "";
          const value =
            param.from === "route"
              ? context.params[key]
              : param.from === "query"
                ? // The Navigate that opened it ("?key" beside the route's
                  // params), the preview's address, or its search param's default.
                  (context.params["?" + key] ?? search.get(key) ?? param.fallback)
                : param.from === "import"
                  ? read(data, key)
                  : param.from === "store"
                    ? context.storeId
                    : param.from === "option"
                      ? (context.options?.[key] as string | number | undefined)
                      : param.value;
          if (value != null && value !== "") values[param.name] = String(value);
        }
        let missing = requiredParams(item).filter((name) => !values[name]);
        try {
          if (item.source === "client") {
            // The customer's own: the page reads it live (clientData.ts); this
            // is it as it is now, for an import after it that reads its fields.
            data[item.name] = clientValue(item.resource as ClientResource, bindings);
            done({ source: context.base ? "live" : "sample", state: "ok", value: data[item.name], detail: "the customer's own, read live as it changes." });
          } else if (item.source === "tenant") {
            const resource = item.resource && TENANT_RESOURCES[item.resource as TenantResource];
            if (!resource) {
              done({ state: "failed", detail: "unknown tenant read: " + item.resource });
              continue;
            }
            // What the preview wasn't opened with (no ?storeId= in Studio's
            // address, a product page opened from the page list), it fills
            // with what it's showing: its store, its first product or category.
            const examples: string[] = [];
            for (const name of missing) {
              const example =
                name === "store"
                  ? context.storeId
                  : name === "id" && item.resource === "product"
                    ? bindings.products?.[0]?.id
                    : name === "id" && item.resource === "category"
                      ? bindings.categories?.[0]?.id
                      : undefined;
              if (example) {
                values[name] = String(example);
                examples.push(name);
              }
            }
            missing = missing.filter((name) => !values[name]);
            if (resource.auth) {
              // The preview has no customer signed in to ask as: its sample one's.
              const sample = fromBindings(item, values, bindings);
              data[item.name] = item.select ? read(sample, item.select) : sample;
              done({
                source: "sample",
                state: "ok",
                value: data[item.name],
                detail: "a sample: it's the signed-in customer's, and the preview has none to ask as.",
              });
              continue;
            }
            if (!context.base || missing.length) {
              // Not connected, or still without what it needs: the preview's
              // own sample data stands in, and says so.
              const sample = fromBindings(item, values, bindings);
              data[item.name] = item.select ? read(sample, item.select) : sample;
              if (missing.length && context.base) notes.push(`${item.name}: an example, since the page wasn't opened with ${missing.join(", ")}.`);
              done({
                source: "sample",
                state: "ok",
                value: data[item.name],
                detail: context.base
                  ? `a sample: the page wasn't opened with ${missing.join(", ")}.`
                  : "a sample: the preview isn't connected to a live API.",
              });
              continue;
            }
            // The preview's store standing in for a page's store ($storeId) is
            // what the page is for: only a stand-in product or category is noted.
            const notable = examples.filter((name) => name !== "store");
            if (notable.length)
              notes.push(`${item.name}: loaded for the preview's first ${item.resource}, as the page wasn't opened with ${notable.join(", ")}.`);
            const path = resource.path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(values[name] ?? ""));
            const query = Object.fromEntries(
              Object.entries(values).filter(([name]) => !resource.path.includes(`{${name}}`)),
            );
            const asked = new URLSearchParams(query).toString();
            entry.request = "GET " + path + (asked ? "?" + asked : "");
            const base = context.base;
            const { value: answer, at } = await cachedAnswer(base + " " + entry.request, () =>
              previewRead<unknown>(base, path, query, controller.signal),
            );
            data[item.name] = item.select ? read(answer, item.select) : answer;
            done({
              source: "live",
              state: "ok",
              value: data[item.name],
              ...(at !== undefined && { cachedAt: at }),
              ...(examples.length && { detail: `loaded for the preview's ${examples.join(" and ")}: the page wasn't opened with them.` }),
            });
          } else if (item.secret) {
            notes.push(`${item.name}: sent with ${item.secret}, so it loads on the website and in the apps, not in the preview.`);
            done({ state: "ok", detail: `sent with the secret ${item.secret}: it loads on the website and in the apps, not in the preview.` });
          } else if (missing.length) {
            notes.push(`${item.name}: needs ${missing.join(", ")} to load.`);
            done({ state: "failed", detail: `needs ${missing.join(", ")} to load.` });
          } else {
            const used = new Set<string>();
            const url = new URL(
              (item.url ?? "").replace(/\{([A-Za-z_][A-Za-z0-9_-]*)\}/g, (_, name: string) => {
                used.add(name);
                return encodeURIComponent(values[name] ?? "");
              }),
            );
            for (const [name, value] of Object.entries(values)) if (!used.has(name)) url.searchParams.set(name, value);
            const ask = (address: URL) =>
              cachedAnswer("GET " + address.toString(), async () => {
                const response = await fetch(address, { signal: controller.signal, credentials: "omit", headers: { Accept: "application/json" } });
                if (!response.ok) throw new Error(`answered ${response.status}`);
                return response.json();
              });
            if (item.pages) {
              // A page at a time, as many as LoadMore has asked for, each added to the end.
              const pages = item.pages;
              const wanted = wantedPages.get(item.name) ?? 1;
              const list: unknown[] = [];
              let more = true;
              let cursor: string | undefined;
              let at: number | undefined;
              for (let index = 0; index < wanted && more; index++) {
                const address = new URL(url);
                if (pages.next) {
                  if (cursor !== undefined) address.searchParams.set(pages.param, cursor);
                } else address.searchParams.set(pages.param, String((pages.start ?? 1) + index));
                if (index === 0) entry.request = "GET " + address.toString();
                const answer = await ask(address);
                at ??= answer.at;
                const items = item.select ? read(answer.value, item.select) : answer.value;
                if (!Array.isArray(items)) throw new Error("a page of it isn't a list" + (item.select ? ` at "${item.select}"` : ""));
                list.push(...items);
                if (pages.next) {
                  const next = read(answer.value, pages.next);
                  cursor = next == null || next === "" ? undefined : String(next);
                  more = cursor !== undefined;
                } else more = items.length > 0 && (pages.size === undefined || items.length >= pages.size);
              }
              if (wanted > 1) entry.request += ` (and ${wanted - 1} more)`;
              data[item.name] = list;
              done({ source: "live", state: "ok", value: list, more, loadingMore: false, ...(at !== undefined && { cachedAt: at }) });
            } else {
              entry.request = "GET " + url.toString();
              const { value: answer, at } = await ask(url);
              data[item.name] = item.select ? read(answer, item.select) : answer;
              done({ source: "live", state: "ok", value: data[item.name], ...(at !== undefined && { cachedAt: at }) });
            }
          }
        } catch (failure) {
          if (controller.signal.aborted) return;
          const why =
            item.source === "external" && failure instanceof TypeError
              ? "the API doesn't let a browser ask it (CORS); it loads on the website and in the apps"
              : // A tenant read that never got an answer ("Failed to fetch"):
                // offline, a wrong address, or a server that didn't say why.
                item.source === "tenant" && failure instanceof TypeError && context.base
                ? `couldn't reach ${context.base}: check the preview's API address, or that it's online`
                : failure instanceof Error
                ? failure.message
                : "couldn't load";
          notes.push(`${item.name}: ${why}.`);
          // Failed is failed: nothing stands in for it.
          done({ source: "none", state: "failed", detail: why + "." });
        }
        // Each one shows as it finishes, not all at the end.
        if (!controller.signal.aborted) publish(data, notes);
      }
    })();
    return () => controller.abort();
  }, [key, bindings]); // eslint-disable-line react-hooks/exhaustive-deps

  return result;
}
