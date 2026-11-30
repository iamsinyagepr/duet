export const title = (
  props: Record<string, unknown>,
  key: string,
  fallback: string,
) => (typeof props[key] === "string" ? String(props[key]) : fallback);
