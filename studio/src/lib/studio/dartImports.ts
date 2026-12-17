/**
 * One import as the Flutter runtime's StudioImport: a page's (StudioPageData
 * around it in main.dart) or a component's own (around its build). The
 * tenant's by API path, an external one by address, one sent with a secret
 * through the website's server. Go's dart.StudioImport writes the same.
 */
import { LIVE_STREAMS, TENANT_RESOURCES, type PageDataImport, type TenantResource } from "./pageData";

/** A Dart string literal (double-quoted, `$` escaped). */
const separators = new RegExp("[" + String.fromCharCode(0x2028, 0x2029) + "]", "g");
const dart = (value: string) =>
  JSON.stringify(value)
    .replace(/\$/g, "\\$")
    // Line and paragraph separators are legal in JSON but not in a Dart string.
    .replace(separators, (c) => "\\u" + c.charCodeAt(0).toString(16));

export function studioImport(item: PageDataImport): string {
  const fields = [`name: ${dart(item.name)}`];
  if (item.source === "client") return `StudioImport(${fields[0]}, client: ${dart(item.resource ?? "")})`;
  if (item.source === "tenant" && item.resource) {
    const resource = TENANT_RESOURCES[item.resource as TenantResource];
    fields.push(`path: ${dart(resource.path)}`);
    const query = resource.params.map((param) => param.name).filter((name) => !resource.path.includes(`{${name}}`));
    if (query.length) fields.push(`query: [${query.map(dart).join(", ")}]`);
  } else if (item.source === "file") fields.push(`value: ${dart(item.value ?? "null")}`);
  else if (item.secret) fields.push("viaSite: true");
  else fields.push(`url: ${dart(item.url ?? "")}`);
  if (item.select && !(item.source === "external" && item.secret)) fields.push(`select: ${dart(item.select)}`);
  // The signed-in visitor's: asked with their session or token.
  if ((item.source === "tenant" && item.resource && TENANT_RESOURCES[item.resource as TenantResource].auth) || item.auth) fields.push("auth: true");
  if (item.poll) fields.push(`poll: ${item.poll}`);
  if (item.live && item.source === "tenant" && item.resource) fields.push(`live: ${dart(LIVE_STREAMS[item.resource] ?? "")}`);
  if (item.pages) {
    const pages = [dart(item.pages.param)];
    if (item.pages.start !== undefined) pages.push(`start: ${item.pages.start}`);
    if (item.pages.size !== undefined) pages.push(`size: ${item.pages.size}`);
    if (item.pages.next) pages.push(`next: ${dart(item.pages.next)}`);
    fields.push(`pages: StudioPages(${pages.join(", ")})`);
  }
  if (item.params?.length)
    fields.push(
      `params: [${item.params
        .map(
          (param) =>
            `StudioImportParam(${[param.name, param.from, ...(param.value || param.fallback !== undefined ? [param.value ?? ""] : []), ...(param.fallback !== undefined ? [param.fallback] : [])].map(dart).join(", ")})`,
        )
        .join(", ")}]`,
    );
  return `StudioImport(${fields.join(", ")})`;
}
