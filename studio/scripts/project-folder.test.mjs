// Duet Studio reads a project folder as the Duet CLI does: for every
// template the CLI ships (cmd/duet/templates), projectFolder.ts and Go's
// project.Load (through scripts/project-json) must give the same project.
// And writing a project back changes nothing that wasn't edited.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { build } from "esbuild";

const studio = resolve(import.meta.dirname, "..");
const duet = resolve(studio, "..");
const templates = join(duet, "cmd/duet/templates");

const { outputFiles } = await build({
  entryPoints: [join(studio, "src/lib/studio/projectFolder.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const folder = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

/** A folder's project files, as the platform's folders.read gives them. */
function filesOf(dir) {
  const out = [];
  const walk = (at) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else {
        const rel = relative(dir, path).replace(/\\/g, "/");
        if (folder.isFolderProjectFile(rel)) out.push({ path: rel, content: readFileSync(path, "utf8") });
      }
    }
  };
  walk(dir);
  return out;
}

const dirs = readdirSync(templates)
  .map((name) => join(templates, name))
  .filter((dir) => statSync(dir).isDirectory());
const fromGo = JSON.parse(
  execFileSync("go", ["run", "./studio/scripts/project-json", ...dirs.map((dir) => relative(duet, dir).replace(/\\/g, "/"))], {
    cwd: duet,
    encoding: "utf8",
    maxBuffer: 64 << 20,
  }),
);

const pick = (project) => ({
  name: project.name,
  description: project.description ?? "",
  source: project.source ?? "",
  shellSource: project.shellSource ?? "",
  libSource: project.libSource ?? undefined,
  entryPageId: project.entryPageId,
  componentSources: project.componentSources ?? {},
  config: project.config ?? null,
  pages: (project.pages ?? []).map((page) => ({ id: page.id, name: page.name, path: page.path, source: page.source, transition: page.transition })),
});

for (const dir of dirs) {
  const name = relative(templates, dir);
  test(`${name}: read as the CLI reads it`, () => {
    const go = fromGo[relative(duet, dir).replace(/\\/g, "/")];
    const ts = folder.readProjectFolder(filesOf(dir), name);
    assert.deepEqual(pick(ts), pick(go));
  });
}

test("writing a project back changes only what was edited, and keeps duet.json's other settings", () => {
  const dir = join(templates, "store");
  const before = filesOf(dir);
  const settings = folder.folderSettings(before);
  const project = folder.readProjectFolder(before, "store");
  const same = folder.folderChanges(before, folder.projectFolderFiles(project, settings));
  assert.deepEqual(same.remove, []);
  // duet.json may be laid out afresh, but says the same.
  for (const file of same.write) {
    assert.equal(file.path, "duet.json", `${file.path} was rewritten without an edit`);
    assert.deepEqual(JSON.parse(file.content), JSON.parse(before.find((f) => f.path === "duet.json").content));
  }

  const page = project.pages[0];
  const edited = { ...project, pages: project.pages.map((p) => (p === page ? { ...p, source: p.source + "\n" } : p)).slice(0, -1) };
  const changes = folder.folderChanges(before, folder.projectFolderFiles(edited, settings));
  assert.ok(changes.write.some((file) => file.path === `pages/${page.id}.duet`));
  assert.deepEqual(changes.remove, [`pages/${project.pages.at(-1).id}.duet`]);
  assert.ok(!changes.write.some((file) => file.path.startsWith("components/")), "untouched components aren't written");
});

test("a folder without duet.json, or with a bad page name, says what to fix", () => {
  assert.equal(folder.isDuetFolder([{ path: "pages/home.duet", content: "" }]), false);
  assert.throws(
    () => folder.readProjectFolder([{ path: "duet.json", content: "{}" }, { path: "pages/Home.duet", content: "Page()" }], "x"),
    /a page's file name is its id/,
  );
  assert.throws(() => folder.readProjectFolder([{ path: "duet.json", content: "{}" }], "x"), /Nothing to open/);
});

// Duet packages (packages/<name>/, duet.json's use): read as the CLI reads
// them, joined to the project as `duet build` joins them, and never written.
test("a project's packages join it as the CLI joins them, and are never written", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { outputFiles: built } = await build({
    entryPoints: [join(studio, "src/lib/studio/packages.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
  });
  const packages = await import("data:text/javascript;base64," + Buffer.from(built[0].text).toString("base64"));
  const dir = mkdtempSync(join(tmpdir(), "duet-packages-"));
  try {
    const files = {
      "duet.json": JSON.stringify({ name: "Shop", use: { ui: "../ui" } }),
      "lib.duet": "Let(\n  vat: 0.15\n)",
      "pages/home.duet": 'Page(name: "Home")\nBuild(Column(children: [MenuCard(title: "Pizza"), Text(child: shout("hi"))]))',
      "packages/ui/duet.json": JSON.stringify({ name: "UI", package: { name: "ui", version: "0.1.0" } }),
      "packages/ui/components/MenuCard.duet":
        'Component(dsl: 1, id: "ui/menu-card", name: "MenuCard", kind: Kind.section, description: "A dish",\n  options: [StringOption(name: "title", label: "Title", default: "Dish", maxLength: 60)],\n  variants: [Variant(id: "default", label: "Default", build: Text(child: shout(options.title)))])',
      "packages/ui/lib.duet": "Let(\n  shout: text => upper(text),\n)",
      "packages/ui/types.duet": 'Type(name: "Dish", fields: { name: "string" })',
    };
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(dir, rel, ".."), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    const go = JSON.parse(execFileSync("go", ["run", "./studio/scripts/project-json", dir], { cwd: duet, encoding: "utf8" }))[dir];
    const before = filesOf(dir);
    const read = folder.readProjectFolder(before, "shop");
    assert.deepEqual(Object.keys(read.componentSources ?? {}), [], "a package's component isn't one of the project's own");
    assert.equal(read.packages[0].name, "ui");
    const { project: joined, conflicts } = packages.withPackages(read);
    assert.deepEqual(conflicts, []);
    assert.deepEqual(joined.componentSources, go.componentSources);
    assert.equal(joined.libSource, go.libSource);

    const changes = folder.folderChanges(before, folder.projectFolderFiles(read, folder.folderSettings(before)));
    assert.ok(!changes.write.some((file) => file.path.startsWith("packages/")), "a package's file was written");
    assert.ok(!changes.remove.some((path) => path.startsWith("packages/")), "a package's file was removed");
    assert.ok(JSON.parse(folder.projectFolderFiles(read, folder.folderSettings(before))[0].content).use, "duet.json keeps use");

    // A name the project gives too: the project's own is used, and the clash
    // is a conflict of its file, at the name, as the CLI reports it.
    const clashing = folder.readProjectFolder(
      [...before.filter((f) => f.path !== "lib.duet"), { path: "lib.duet", content: "Let(\n  shout: 1,\n)" }, { path: "components/MenuCard.duet", content: files["packages/ui/components/MenuCard.duet"].replace("ui/menu-card", "shop/menu-card") }],
      "shop",
    );
    const result = packages.withPackages(clashing);
    assert.deepEqual(result.conflicts.map((c) => c.documentId).sort(), ["component:MenuCard", "lib"]);
    assert.ok(result.project.componentSources.MenuCard.includes("shop/menu-card"), "the project's own component is used");
    const lib = result.conflicts.find((c) => c.documentId === "lib");
    const at = packages.conflictAt("Let(\n  shout: 1,\n)", lib.find);
    assert.equal("Let(\n  shout: 1,\n)".slice(at.from, at.to), "shout");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
