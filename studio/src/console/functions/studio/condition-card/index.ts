export const plainValue = (literal: string) => {
  try {
    const value = JSON.parse(literal) as unknown;
    return typeof value === "string" ? value : literal;
  } catch {
    return literal;
  }
};
