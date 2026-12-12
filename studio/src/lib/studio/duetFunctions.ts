// Duet's functions over text, numbers, lists and dates, as Studio's preview
// runs them. The website's runtime has this same file (duet:
// web/runtime/src/studio/functions.ts) and the Flutter runtime the same
// rules in Dart (dartRuntime.ts, studioLibraryFunction): change all three.
//
// Dates are ISO text: "2026-11-22" (a day, at local midnight) or
// "2026-11-22T09:30:00Z" (a moment). What a function makes of a date is the
// same kind of text.

const text = (value: unknown): string =>
  value == null ? "" : typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";

const num = (value: unknown): number => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return 0;
};

const int = (value: unknown): number => Math.trunc(num(value));

/** Duet's truth: anything but null, false, "" and 0. */
const truthy = (value: unknown) => value != null && value !== false && value !== "" && value !== 0;

/**
 * What a list function reads of an item: a field ("price", or "store.name"),
 * what a function (x => x.price * 2) makes of it, or the item itself.
 */
function field(item: unknown, path: unknown): unknown {
  if (typeof path === "function") return (path as (item: unknown) => unknown)(item) ?? null;
  if (path == null || path === "") return item;
  let current: unknown = item;
  for (const key of text(path).split(".")) {
    if (current == null || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[key];
  }
  return current ?? null;
}

/** Two values in order: numbers by value, anything else by its text. */
function compare(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const x = text(a),
    y = text(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** 1234567.891 → "1,234,567.89" (decimals places, commas between thousands). */
export function formatNumber(value: unknown, decimals?: unknown): string {
  const places = Math.min(10, Math.max(0, int(decimals ?? 0)));
  const n = num(value);
  const [whole, fraction] = Math.abs(n).toFixed(places).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const sign = n < 0 && Number((Math.abs(n)).toFixed(places)) !== 0 ? "-" : "";
  return sign + grouped + (fraction ? "." + fraction : "");
}

// ------------------------------------------------------------------- dates

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date's text as a Date: a day at local midnight, a moment as it says; null when it isn't one. */
function parseDate(value: unknown): Date | null {
  const given = text(value).trim();
  if (!given) return null;
  const day = DAY.exec(given);
  // A time of day on its own ("14:30", as PickTime keeps it) is today's.
  const time = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(given);
  if (time) {
    const today = new Date();
    return Number(time[1]) < 24 && Number(time[2]) < 60 ? new Date(today.getFullYear(), today.getMonth(), today.getDate(), Number(time[1]), Number(time[2]), Number(time[3] ?? 0)) : null;
  }
  const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(given);
  return Number.isNaN(date.getTime()) ? null : date;
}

const two = (n: number) => String(n).padStart(2, "0");

/** A day as "2026-11-22". */
function dayText(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * A date as a pattern says: yyyy yy MMMM MMM MM M dd d EEEE EEE HH H hh h
 * mm ss a, and 'quoted' words as they are. "d MMM yyyy" without one.
 */
export function formatDate(value: unknown, pattern?: unknown): string {
  const date = parseDate(value);
  if (!date) return "";
  const hours = date.getHours();
  return text(pattern || "d MMM yyyy").replace(/'[^']*'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|ss|a/g, (token) => {
    switch (token) {
      case "yyyy": return String(date.getFullYear());
      case "yy": return two(date.getFullYear() % 100);
      case "MMMM": return MONTHS[date.getMonth()];
      case "MMM": return MONTHS[date.getMonth()].slice(0, 3);
      case "MM": return two(date.getMonth() + 1);
      case "M": return String(date.getMonth() + 1);
      case "dd": return two(date.getDate());
      case "d": return String(date.getDate());
      case "EEEE": return DAYS[date.getDay()];
      case "EEE": return DAYS[date.getDay()].slice(0, 3);
      case "HH": return two(hours);
      case "H": return String(hours);
      case "hh": return two(hours % 12 || 12);
      case "h": return String(hours % 12 || 12);
      case "mm": return two(date.getMinutes());
      case "ss": return two(date.getSeconds());
      case "a": return hours < 12 ? "AM" : "PM";
      default: return token.slice(1, -1);
    }
  });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "3 days ago", "in 2 hours", "just now": how long from now. */
function timeAgo(value: unknown, now: Date): string {
  const date = parseDate(value);
  if (!date) return "";
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  const ahead = seconds < 0;
  const s = Math.abs(seconds);
  if (s < 45) return "just now";
  const say = (n: number, unit: string) => {
    const words = n === 1 ? (unit === "hour" ? "an hour" : "a " + unit) : `${n} ${unit}s`;
    return ahead ? "in " + words : words + " ago";
  };
  if (s < 3600) return say(Math.max(1, Math.round(s / 60)), "minute");
  if (s < 86400) return say(Math.round(s / 3600), "hour");
  const days = Math.round(s / 86400);
  if (days === 1) return ahead ? "tomorrow" : "yesterday";
  if (days < 30) return say(days, "day");
  if (days < 365) return say(Math.round(days / 30), "month");
  return say(Math.round(days / 365), "year");
}

// ------------------------------------------------------------- the library

/** The functions this file has, by name. */
export const LIBRARY_FUNCTIONS = new Set([
  "replace", "split", "trim", "startsWith", "endsWith", "padStart",
  "formatNumber", "percent", "abs", "sin", "cos",
  "sum", "last", "reverse", "unique", "sort", "map", "find", "any", "all", "groupBy",
  "now", "today", "formatDate", "addDays", "daysBetween", "timeAgo",
]);

/** Whether the library runs this call: one of its functions, or filter given a function. */
export function isLibraryCall(name: string, args: unknown[]): boolean {
  return LIBRARY_FUNCTIONS.has(name) || (name === "filter" && typeof args[1] === "function");
}

/** One of the library's functions, run on its arguments (now: the time it runs at). */
export function libraryFunction(name: string, args: unknown[], now: Date = new Date()): unknown {
  const [a, b, c] = args;
  const list = Array.isArray(a) ? (a as unknown[]) : [];
  switch (name) {
    case "replace": return a == null ? null : text(a).split(text(b)).join(text(c));
    case "split": return a == null ? [] : text(b) === "" ? [...text(a)] : text(a).split(text(b));
    case "trim": return a == null ? null : text(a).trim();
    case "startsWith": return text(a).startsWith(text(b));
    case "endsWith": return text(a).endsWith(text(b));
    case "padStart": return text(a).padStart(Math.max(0, int(b)), c == null || text(c) === "" ? " " : text(c));
    case "formatNumber": return formatNumber(a, b);
    case "percent": return formatNumber(num(a) * 100, b) + "%";
    case "abs": return Math.abs(num(a));
    case "sin": return Math.sin(num(a));
    case "cos": return Math.cos(num(a));
    case "sum": return list.reduce<number>((total, item) => total + num(field(item, b)), 0);
    case "last": return list.length ? list[list.length - 1] : null;
    case "map": return list.slice(0, 1000).map((item) => field(item, b));
    case "filter": return list.filter((item) => truthy(field(item, b))).slice(0, 200);
    case "find": return list.find((item) => truthy(field(item, b))) ?? null;
    case "any": return list.some((item) => truthy(field(item, b)));
    case "all": return list.every((item) => truthy(field(item, b)));
    case "groupBy": {
      // [{ key, items }], in the order each key first comes.
      const groups = new Map<string, { key: unknown; items: unknown[] }>();
      for (const item of list) {
        const key = field(item, b) ?? null;
        const id = JSON.stringify(key);
        if (!groups.has(id)) groups.set(id, { key, items: [] });
        groups.get(id)!.items.push(item);
      }
      return [...groups.values()];
    }
    case "reverse": return [...list].reverse();
    case "unique": {
      const seen = new Set<string>();
      return list.filter((item) => {
        const key = JSON.stringify(field(item, b) ?? null);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    case "sort": {
      // Stable: what compares equal keeps its order; an item without the field goes last.
      const descending = c === true;
      return list
        .map((item, index) => ({ item, index }))
        .sort((x, y) => {
          const p = field(x.item, b),
            q = field(y.item, b);
          const order = p == null || q == null ? compare(p, q) : descending ? compare(q, p) : compare(p, q);
          return order !== 0 ? order : x.index - y.index;
        })
        .map(({ item }) => item);
    }
    case "now": return now.toISOString();
    case "today": return dayText(now);
    case "formatDate": return formatDate(a, b);
    case "addDays": {
      const date = parseDate(a);
      if (!date) return null;
      const moved = new Date(date.getFullYear(), date.getMonth(), date.getDate() + int(b), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
      return DAY.test(text(a).trim()) ? dayText(moved) : moved.toISOString();
    }
    case "daysBetween": {
      const from = parseDate(a),
        to = parseDate(b);
      return from && to ? Math.round((startOfDay(to) - startOfDay(from)) / 86400000) : 0;
    }
    case "timeAgo": return timeAgo(a, now);
  }
  return null;
}
