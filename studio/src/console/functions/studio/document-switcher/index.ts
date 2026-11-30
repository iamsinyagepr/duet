import { PAGE_GROUPS } from "../../../constants/studio/document-switcher/index";

export const pageGroup = (path?: string) => PAGE_GROUPS.find(([, test]) => test.test(path ?? ""))?.[0] ?? "Other pages";
/** A page under another one: /orders/$orderId under /orders. */
export const parentPath = (path: string | undefined, paths: Set<string>) => {
  if (!path || path === "/") return undefined;
  const parts = path.split("/").filter(Boolean);
  for (let length = parts.length - 1; length > 0; length--) {
    const candidate = "/" + parts.slice(0, length).join("/");
    if (paths.has(candidate)) return candidate;
  }
  return undefined;
};
