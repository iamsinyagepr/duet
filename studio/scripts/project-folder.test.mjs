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
