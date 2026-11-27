// Synced from Upskale Studio (upskaleapp/src/lib/studio/duetMessages.ts). Edit it there, then npm run sync.
// Duet's t("key", values): a project's messages in the language on screen,
// as Studio's preview and the website have them. The website has this same
// file (duet: web/runtime/src/studio/messages.ts) and the Flutter runtime the
// same rules in Dart (dartRuntime.ts, studioTranslate): change all three.
//
// Messages are by language, then key: a text with {name} placeholders, or
// plural forms { zero?, one?, other } chosen by values.count (zero when it's
// 0 and there's a zero form, one when it's 1, else other).

/** A message: a text, or its plural forms. */
export type DuetMessage = string | { zero?: string; one?: string; other: string };
/** A project's messages: language → key → message. */
export type DuetMessages = Record<string, Record<string, DuetMessage>>;

/** The language a project starts in when the visitor's own has no messages. */
export const DEFAULT_LANGUAGE = "en";

/** A text's {name} placeholders filled from values. */
function fill(text: string, values: Record<string, unknown>): string {
  return text.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) && values[name] != null ? String(values[name]) : whole,
  );
}

/** A message in a language, else the default language, else its key. */
export function translate(
  messages: DuetMessages | undefined,
  language: string,
  fallback: string,
  key: unknown,
  given: unknown,
): string {
  const name = typeof key === "string" ? key : String(key ?? "");
  const values = given && typeof given === "object" && !Array.isArray(given) ? (given as Record<string, unknown>) : {};
  const message = messages?.[language]?.[name] ?? messages?.[fallback]?.[name];
  if (message == null) return name;
  if (typeof message === "string") return fill(message, values);
  const count = values.count;
  const form = count === 0 && message.zero != null ? message.zero : count === 1 && message.one != null ? message.one : message.other;
  return fill(form ?? "", values);
}

/**
 * The language to start in: one the visitor's device asks for (en-ZA asks
 * for en too) that the project has messages in, else the project's own.
 */
export function startLanguage(messages: DuetMessages | undefined, wanted: readonly string[], fallback: string): string {
  const have = Object.keys(messages ?? {});
  for (const tag of wanted) {
    const lower = tag.toLowerCase();
    const exact = have.find((language) => language.toLowerCase() === lower);
    if (exact) return exact;
    const base = have.find((language) => language.toLowerCase() === lower.split("-")[0]);
    if (base) return base;
  }
  return fallback;
}
