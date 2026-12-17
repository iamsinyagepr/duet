/**
 * Duet packages (project/packages.go): another project's components, lib
 * lets and types, used by this one. `duet add` copies a package's files into
 * packages/<name>/ beside the project's own, and duet.json's "use" lists
 * them; Studio reads them from there and never writes them.
 *
 * The draft keeps them apart (StudioAppFiles.packages), so an edit can't
 * land in a package's file; what compiles, previews and checks the project
 * reads it with them (withPackages), as `duet build` does: one set of names,
 * the project's lib.duet with the packages' lets added at the end of its
 * Let(...), so every position in it stays where it was.
 */
import { parseExpressions } from "./parser";
import type { StudioAppFiles, StudioPackage } from "./types";

export const PACKAGES_DIR = "packages";
export const PACKAGE_NAME = /^[a-z][a-z0-9-]{0,59}$/;

/** Whether a folder's file is one of a package's that Studio reads. */
export function isPackageFile(path: string): boolean {
  return /^packages\/[a-z][a-z0-9-]{0,59}\/(duet\.json|(lib|types)\.duet|components\/[A-Za-z0-9_-]+\.duet)$/.test(path);
}

/** A lib.duet's Let(...): where its lets are (between "Let(" and its ")"), and their names. */
function letBlock(source: string): { open: number; close: number; names: string[] } | undefined {
  const { items, diagnostics } = parseExpressions(source);
  const let_ = items[0];
  if (diagnostics.length || items.length !== 1 || let_.type !== "call" || let_.name !== "Let") return undefined;
  const open = source.indexOf("(", let_.from) + 1;
  const close = let_.to - 1;
  if (open <= 0 || open > close || source[close] !== ")") return undefined;
  return { open, close, names: Object.keys(let_.args) };
}

/** Type names a types.duet declares: Type(name: "Dish", …). */
function typeNames(source: string | undefined): string[] {
  if (!source?.trim()) return [];
  return parseExpressions(source).items.flatMap((item) => {
    const name = item.type === "call" && item.name === "Type" ? item.args.name : undefined;
    return name?.type === "literal" && typeof name.value === "string" ? [name.value] : [];
  });
}

/**
 * A name the project and a package both give, or two packages: the
 * project's own is the one used (else the first package's, by name), and
 * the clash is a problem of the file to fix (project.Clash, the same).
 */
export interface PackageConflict {
  /** The project's document that gives the name ("component:MenuCard", "lib", "types"), or "duet.json". */
  documentId: string;
  /** Where the name is in it, when it's there (`"Dish"`, `vat`). */
  find: string;
  message: string;
}

function clashWith(what: string, name: string, was: string | undefined, pkg: string): PackageConflict {
  if (was === undefined)
    return { documentId: "", find: "", message: `${name} is also the package ${pkg}'s ${what}: rename this one, or stop using the package.` };
  return {
    documentId: "duet.json",
    find: "",
    message: `The packages ${was} and ${pkg} both have a ${what} named ${name} (${was}'s is used): stop using one of them.`,
  };
}

/**
 * The project as it builds: its packages' components beside its own, their
 * lets at the end of its lib's Let(...), their types after its own; each
 * name once, the project's own first, and every clash a conflict.
 */
export function withPackages<T extends StudioAppFiles>(project: T): { project: T; conflicts: PackageConflict[] } {
  const packages = project.packages ?? [];
  if (!packages.length) return { project, conflicts: [] };
  const conflicts: PackageConflict[] = [];

  const components: Record<string, string> = { ...project.componentSources };
  const componentOwners: Record<string, string | undefined> = Object.fromEntries(Object.keys(components).map((name) => [name, undefined]));
  for (const pkg of packages)
    for (const name of Object.keys(pkg.componentSources).sort()) {
      if (name in componentOwners) {
        const c = clashWith("component", name, componentOwners[name], pkg.name);
        conflicts.push(c.documentId ? c : { ...c, documentId: `component:${name}`, find: `"${name}"` });
        continue;
      }
      components[name] = pkg.componentSources[name];
      componentOwners[name] = pkg.name;
    }

  let types = project.typesSource ?? "";
  const typeOwners: Record<string, string | undefined> = Object.fromEntries(typeNames(project.typesSource).map((name) => [name, undefined]));
  for (const pkg of packages) {
    if (!pkg.typesSource?.trim()) continue;
    const { items, diagnostics } = parseExpressions(pkg.typesSource);
    if (diagnostics.length) continue;
    for (const item of items) {
      const nameArg = item.type === "call" && item.name === "Type" ? item.args.name : undefined;
      const name = nameArg?.type === "literal" && typeof nameArg.value === "string" ? nameArg.value : "";
      if (!name) continue;
      if (name in typeOwners) {
        const c = clashWith("type", name, typeOwners[name], pkg.name);
        conflicts.push(c.documentId ? c : { ...c, documentId: "types", find: `"${name}"` });
        continue;
      }
      typeOwners[name] = pkg.name;
      types += "\n" + pkg.typesSource.slice(item.from, item.to);
    }
  }

  // The packages' lets, each name once (project.packageLets).
  const letOwners: Record<string, string> = {};
  const lets: { pkg: string; name: string; text: string }[] = [];
  for (const pkg of packages) {
    if (!pkg.libSource?.trim()) continue;
    const { items, diagnostics } = parseExpressions(pkg.libSource);
    const block = items[0];
    if (diagnostics.length || items.length !== 1 || block.type !== "call" || block.name !== "Let") {
      conflicts.push({ documentId: "duet.json", find: "", message: `The package ${pkg.name}'s lib.duet isn't one Let(...) block: its lets are left out.` });
      continue;
    }
    for (const name of Object.keys(block.args)) {
      if (name in letOwners) {
        conflicts.push(clashWith("lib let", name, letOwners[name], pkg.name));
        continue;
      }
      letOwners[name] = pkg.name;
      const value = block.args[name];
      lets.push({ pkg: pkg.name, name, text: `${name}: ${pkg.libSource.slice(value.from, value.to)}` });
    }
  }
  // Added at the end of the project's Let(...), so its positions stay (project.withPackageLib).
  let lib = project.libSource;
  const own = lib?.trim() ? letBlock(lib) : undefined;
  if (lets.length && (!lib?.trim() || own)) {
    const ownNames = new Set(own?.names ?? []);
    const parts: string[] = [];
    let last = "";
    for (const let_ of lets) {
      if (ownNames.has(let_.name)) {
        conflicts.push({ ...clashWith("lib let", let_.name, undefined, let_.pkg), documentId: "lib", find: let_.name });
        continue;
      }
      let text = "  " + let_.text;
      if (let_.pkg !== last) {
        text = `  // ${let_.pkg}\n` + text;
        last = let_.pkg;
      }
      parts.push(text);
    }
    if (parts.length) {
      const added = parts.join(",\n");
      if (!lib?.trim() || !own) lib = `Let(\n${added},\n)`;
      else {
        const before = lib.slice(own.open, own.close).trimEnd();
        const separator = !before || before.endsWith(",") ? "\n" : ",\n";
        lib = lib.slice(0, own.close) + separator + added + ",\n" + lib.slice(own.close);
      }
    }
  }
  return {
    project: {
      ...project,
      componentSources: components,
      ...(lib !== undefined && { libSource: lib }),
      ...(types && { typesSource: types }),
    },
    conflicts,
  };
}

/** Where a conflict's name is in a source (project.clashAt): its range, or the start. */
export function conflictAt(source: string, find: string): { from: number; to: number } {
  if (!find) return { from: 0, to: 0 };
  let at = -1;
  if (find.startsWith('"')) at = source.indexOf(find);
  else {
    // A let's name: letters and digits, nothing a pattern would read.
    const match = new RegExp(`(^|[\\s,(])${find}\\s*:`).exec(source);
    if (match) at = match.index + match[1].length;
  }
  return at < 0 ? { from: 0, to: 0 } : { from: at, to: at + find.length };
}

/** withPackages, kept for what reads the project as it builds. */
export function builtProject<T extends StudioAppFiles>(project: T): { project: T; conflicts: PackageConflict[] } {
  return withPackages(project);
}

/**
 * A folder's packages, from packages/<name>/: those its duet.json uses
 * ("use": { name: source }), each read as the CLI reads it. Throws, with
 * what to run, for one that isn't there.
 */
export function readFolderPackages(
  files: { path: string; content: string }[],
  use: unknown,
): StudioPackage[] {
  if (!use || typeof use !== "object" || Array.isArray(use)) return [];
  const names = Object.keys(use as Record<string, unknown>).sort();
  return names.map((name) => {
    if (!PACKAGE_NAME.test(name)) throw new Error(`duet.json: use: "${name}" isn't a package's name: lowercase letters, digits and dashes.`);
    const prefix = `${PACKAGES_DIR}/${name}/`;
    const own = files.filter((file) => file.path.startsWith(prefix));
    const config = own.find((file) => file.path === `${prefix}duet.json`);
    if (!config) throw new Error(`The project uses the package ${name}, which isn't in packages/${name}: run duet install.`);
    let settings: { package?: { name?: unknown; version?: unknown } };
    try {
      settings = JSON.parse(config.content);
    } catch {
      throw new Error(`packages/${name}/duet.json isn't valid JSON.`);
    }
    if (settings.package?.name !== name) throw new Error(`packages/${name} holds another package: run duet install.`);
    const text = (rel: string) => own.find((file) => file.path === prefix + rel)?.content.replace(/\r\n/g, "\n");
    const componentSources: Record<string, string> = {};
    for (const file of own) {
      const component = /^components\/([A-Z][A-Za-z0-9]{0,59})\.duet$/.exec(file.path.slice(prefix.length));
      if (component) componentSources[component[1]] = file.content.replace(/\r\n/g, "\n");
    }
    const lib = text("lib.duet");
    const types = text("types.duet");
    return {
      name,
      ...(typeof settings.package?.version === "string" && { version: settings.package.version }),
      componentSources,
      ...(lib !== undefined && { libSource: lib }),
      ...(types !== undefined && { typesSource: types }),
    };
  });
}
