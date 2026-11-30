// Writes Upskale's store templates as Duet projects, for `duet new --template
// <slug>` (duet/cmd/duet/templates): each template's pages and components in
// the block form (blockSource.ts), its duet.json, and catalog.json, the list
// the CLI checks a slug against and the Duet site's Templates page reads.
//
//   npx tsx scripts/export-duet-templates.mts [path/to/duet/cmd/duet/templates]
//
// Run it after changing a store template (catalog.ts, storeTemplatePages.ts,
// storeTemplateKit.ts, storeKitTemplates.ts), then rebuild duet. Each
// template's folder is written whole; the CLI's own templates (site, app,
// store) are left alone.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { toBlockSource } from "../src/lib/studio/blockSource";
import { STORE_TEMPLATES } from "../src/lib/studio/templates";

const here = resolve(import.meta.dirname, "..");
const out = resolve(process.argv[2] ?? join(here, "..", "duet", "cmd", "duet", "templates"));
const BUILT_IN = new Set(["site", "app", "store"]);
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

const catalog = STORE_TEMPLATES.map((template) => {
  const slug = template.id.slice(template.id.lastIndexOf(":") + 1);
  if (BUILT_IN.has(slug)) throw new Error(`A store template can't be named ${slug}: duet new has its own.`);
  const example = template.example;
  const pages = example.pages ?? [];
  const components = Object.entries(example.componentSources ?? {});
  const dir = join(out, slug);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "pages"), { recursive: true });
  for (const page of pages) writeFileSync(join(dir, "pages", page.id + ".duet"), toBlockSource(page.source));
  if (components.length) {
    mkdirSync(join(dir, "components"), { recursive: true });
    for (const [name, source] of components) writeFileSync(join(dir, "components", name + ".duet"), toBlockSource(source));
  }
  // {{name}}: duet new puts the project's own name there.
  writeFileSync(
    join(dir, "duet.json"),
    json({ name: "{{name}}", description: template.description, entry: example.entryPageId, theme: example.config, providers: { upskale: { api: "" } } }),
  );
  return {
    id: slug,
    title: template.title,
    description: template.description,
    premium: template.premium,
    tags: template.tags,
    colors: example.config?.colors ?? {},
    entryPageId: example.entryPageId,
    pageCount: pages.length,
    componentCount: components.length,
    pages: pages.map((page) => ({ name: page.name, path: page.path })),
  };
});
writeFileSync(join(out, "catalog.json"), json(catalog));
console.log(`Wrote ${catalog.length} templates and catalog.json to ${out}`);
