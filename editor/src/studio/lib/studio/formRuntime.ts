// Synced from Duet Studio (studio/src/lib/studio/formRuntime.ts). Edit it there, then npm run sync.
/** A FileInput's value: the file, its bytes in base64. */
export interface FileValue {
  name: string;
  type: string;
  size: number;
  data: string;
}
export type InputValue = string | number | boolean | null | FileValue;
export function isFileValue(value: unknown): value is FileValue {
  return !!value && typeof value === "object" && typeof (value as FileValue).name === "string" && typeof (value as FileValue).data === "string";
}
/**
 * What's wrong with a chosen file, or undefined: over maxSize MB (5), or not
 * one accept takes ("image/*", ".pdf", several with commas). The website's
 * and the apps' FileInput say the same.
 */
export function fileProblem(file: FileValue, label: string, accept = "", maxSize = 5): string | undefined {
  if (file.size > maxSize * 1024 * 1024) return `${label} is over ${maxSize} MB.`;
  const tokens = accept.split(",").map((token) => token.trim().toLowerCase()).filter(Boolean);
  const name = file.name.toLowerCase(),
    type = file.type.toLowerCase();
  const fits = (token: string) =>
    token.startsWith(".") ? name.endsWith(token) : token.endsWith("/*") ? type.startsWith(token.slice(0, -1)) : type === token;
  if (tokens.length && !tokens.some(fits)) return `${label} must be ${tokens.join(" or ")}.`;
}
export interface FieldRules {
  label: string;
  type?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  /** A check of the page's own: its message, when it isn't empty. */
  error?: string;
  /** A FileInput's: what it takes, and its largest file in MB. */
  accept?: string;
  maxSize?: number;
}
export function validInputName(name: string): boolean {
  return (
    /^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(name) &&
    !["__proto__", "constructor", "prototype"].includes(name)
  );
}
export function validateField(
  value: InputValue,
  rules: FieldRules,
): string | undefined {
  if (rules.disabled) return;
  if (rules.error) return rules.error;
  const empty =
    value === null ||
    value === "" ||
    (typeof value === "string" && !value.trim()) ||
    // A FileInput's Record state with no file in it yet.
    (typeof value === "object" && Object.keys(value).length === 0);
  if (rules.required && (empty || value === false))
    return `${rules.label} is required.`;
  if (empty) return;
  if (isFileValue(value)) return fileProblem(value, rules.label, rules.accept, rules.maxSize);
  if (
    rules.type === "number" &&
    (typeof value !== "number" || !Number.isFinite(value))
  )
    return `Enter a number for ${rules.label}.`;
  if (typeof value === "number") {
    if (rules.min !== undefined && value < rules.min)
      return `${rules.label} must be at least ${rules.min}.`;
    if (rules.max !== undefined && value > rules.max)
      return `${rules.label} must be at most ${rules.max}.`;
  }
  if (typeof value === "string") {
    if (rules.minLength !== undefined && value.length < rules.minLength)
      return `${rules.label} needs at least ${rules.minLength} characters.`;
    if (rules.maxLength !== undefined && value.length > rules.maxLength)
      return `${rules.label} allows at most ${rules.maxLength} characters.`;
    if (rules.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      return "Enter a valid email address.";
    if (rules.type === "url") {
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol))
          return "Enter an HTTP(S) URL.";
      } catch {
        return "Enter a valid URL.";
      }
    }
  }
}
function fieldValue(item: unknown, field: string): unknown {
  let value = item;
  for (const part of field.split(".").slice(0, 6)) {
    if (
      ["__proto__", "constructor", "prototype"].includes(part) ||
      !value ||
      typeof value !== "object" ||
      !Object.hasOwn(value, part)
    )
      return null;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}
const normalise = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export function searchRecords<T>(
  items: T[],
  query: unknown,
  fields: unknown,
): T[] {
  if (!Array.isArray(items)) return [];
  const terms = normalise(String(query ?? "").slice(0, 500))
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const keys = Array.isArray(fields)
    ? fields
        .filter((field): field is string => typeof field === "string")
        .slice(0, 10)
    : [];
  return items.slice(0, 200).filter((item) => {
    if (!terms.length) return true;
    const values =
      typeof item === "string"
        ? [item]
        : keys.map((key) => fieldValue(item, key));
    const text = normalise(
      values
        .flatMap((value) =>
          Array.isArray(value)
            ? value.filter((part) => typeof part === "string")
            : typeof value === "string" || typeof value === "number"
              ? [String(value)]
              : [],
        )
        .join(" ")
        .slice(0, 16000),
    );
    return terms.every((term) => text.includes(term));
  });
}
export function filterRecords<T>(
  items: T[],
  field: unknown,
  value: unknown,
): T[] {
  return Array.isArray(items) && typeof field === "string"
    ? items.slice(0, 200).filter((item) => fieldValue(item, field) === value)
    : [];
}
