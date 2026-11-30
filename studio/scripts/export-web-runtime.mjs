// Splits Duet's website runtime (../duet: web/runtime/src/
// studio) into modules: each top-level function, class, constant, interface
// or type alias is one, as { id, code, dependencies }, with the imports and
// the studio-* classes it uses. studio.css is split per rule. The web
// compiler (package web) then writes only the modules a site uses, and what
// those depend on, instead of the whole runtime.
//
// usage: node scripts/export-web-runtime.mjs [../web]
// Run after any change to the runtime: the Go tests check modules.json was
// made from the sources as they are.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";

const webDir = resolve(process.argv[2] ?? "../web");
const srcDir = join(webDir, "runtime", "src", "studio");
const sha = (text) => createHash("sha256").update(text).digest("hex");
const stemOf = (file) => file.replace(/\.(tsx?|css)$/, "");

const codeFiles = readdirSync(srcDir).filter((file) => /\.tsx?$/.test(file)).sort();
const parsed = codeFiles.map((file) => {
  const text = readFileSync(join(srcDir, file), "utf8").replace(/\r\n/g, "\n");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return { file, stem: stemOf(file), text, source: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind) };
});
const stems = new Set(parsed.map((p) => p.stem));
/** "./runtime" → "runtime", when it's one of the runtime's own files. */
const internal = (specifier) => {
  const match = /^\.\/([\w.]+)$/.exec(specifier);
  return match && stems.has(match[1]) ? match[1] : null;
};

/** The names a top-level statement declares. */
function declared(statement) {
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : bindingNames(d.name)));
  if (
    (ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement)) &&
    statement.name
  )
    return [statement.name.text];
  return [];
}
function bindingNames(pattern) {
  return pattern.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : ts.isIdentifier(element.name) ? [element.name.text] : bindingNames(element.name),
  );
}

/** An identifier that names a property or member, not a value in scope. */
function memberName(node) {
  const parent = node.parent;
  if (!parent) return false;
  if ((ts.isPropertyAccessExpression(parent) || ts.isQualifiedName(parent)) && (parent.name === node || parent.right === node)) return true;
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  )
    return true;
  if (ts.isJsxAttribute(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && parent.propertyName === node) return true;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return true;
  return false;
}

const files = [];
const modules = [];
const unitsByName = new Map(); // "stem:name" → [ids]

for (const { file, stem, text, source } of parsed) {
  const imports = []; // { local, module, kind, imported, type }
  const units = [];
  let header = "";
  const first = source.statements[0];
  if (first) {
    // The file's own opening comment, before anything it imports.
    const ranges = ts.getLeadingCommentRanges(text, 0) ?? [];
    if (ranges.length && ts.isImportDeclaration(first)) header = text.slice(0, ranges[ranges.length - 1].end).trimEnd() + "\n";
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const module = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (!clause) {
        imports.push({ local: "", module, kind: "side", imported: "", type: false });
        continue;
      }
      const typeOnly = clause.isTypeOnly;
      if (clause.name) imports.push({ local: clause.name.text, module, kind: "default", imported: "default", type: typeOnly });
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings))
        imports.push({ local: bindings.name.text, module, kind: "namespace", imported: "*", type: typeOnly });
      if (bindings && ts.isNamedImports(bindings))
        for (const element of bindings.elements)
          imports.push({
            local: element.name.text,
            module,
            kind: "named",
            imported: (element.propertyName ?? element.name).text,
            type: typeOnly || element.isTypeOnly,
          });
      continue;
    }
    const names = declared(statement);
    // With its leading comments: they're its own (the file's opening one is
    // the first import's, taken above).
    const code = text.slice(statement.getFullStart(), statement.getEnd()).replace(/^\n+/, "");
    const id = stem + ":" + (names[0] ?? "#" + units.length);
    units.push({ id, statement, names, code });
    for (const name of names) {
      const key = stem + ":" + name;
      unitsByName.set(key, [...(unitsByName.get(key) ?? []), id]);
    }
  }
  files.push({ path: "src/studio/" + file, stem, header, imports, units });
}

for (const entry of files) {
  const locals = new Map(entry.imports.filter((i) => i.local).map((i) => [i.local, i]));
  const own = new Set(entry.units.flatMap((u) => u.names));
  for (const unit of entry.units) {
    const deps = new Set();
    const used = new Set();
    const depend = (key) => {
      for (const id of unitsByName.get(key) ?? []) if (id !== unit.id) deps.add(id);
    };
    const visit = (node) => {
      if (ts.isIdentifier(node) && !memberName(node)) {
        const name = node.text;
        if (own.has(name) && !unit.names.includes(name)) depend(entry.stem + ":" + name);
        const imported = locals.get(name);
        if (imported) {
          used.add(name);
          const target = internal(imported.module);
          if (target && imported.kind === "named") depend(target + ":" + imported.imported);
          if (target && imported.kind === "namespace") {
            const parent = node.parent;
            const member =
              ts.isPropertyAccessExpression(parent) && parent.expression === node
                ? parent.name.text
                : ts.isQualifiedName(parent) && parent.left === node
                  ? parent.right.text
                  : null;
            // rt.text needs runtime's text; rt on its own, all of runtime.
            if (member) depend(target + ":" + member);
            else for (const [key] of unitsByName) if (key.startsWith(target + ":")) depend(key);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(unit.statement);
    const classes = [...new Set(unit.code.match(/\bstudio-[a-z0-9-]+/g) ?? [])].sort();
    modules.push({
      id: unit.id,
      file: entry.path,
      names: unit.names,
      code: unit.code,
      dependencies: [...deps].sort(),
      imports: [...used].sort(),
      classes,
      // A statement that declares nothing runs for its effect: always kept.
      always: unit.names.length === 0,
    });
  }
}

// --- studio.css: one entry per rule ------------------------------------------
const cssText = readFileSync(join(srcDir, "studio.css"), "utf8").replace(/\r\n/g, "\n");
const css = [];
/** Top-level blocks of a stylesheet: [prelude, body, full text with its comments]. */
function blocks(text) {
  const out = [];
  let i = 0;
  let pending = "";
  while (i < text.length) {
    if (text.startsWith("/*", i)) {
      const end = text.indexOf("*/", i + 2) + 2;
      pending += text.slice(i, end);
      i = end;
      continue;
    }
    if (/\s/.test(text[i])) {
      pending += text[i++];
      continue;
    }
    const open = text.indexOf("{", i);
    if (open < 0) break;
    let depth = 0;
    let j = open;
    for (; j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}" && --depth === 0) break;
    }
    out.push({ prelude: text.slice(i, open).trim(), body: text.slice(open + 1, j), comments: pending });
    pending = "";
    i = j + 1;
  }
  return out;
}
const selectorsOf = (prelude) =>
  prelude.split(",").map((selector) => [...new Set(selector.match(/\.studio-[a-z0-9-]+/g) ?? [])].map((c) => c.slice(1)).sort());
const cssHeader = (() => {
  const match = /^\s*\/\*[\s\S]*?\*\//.exec(cssText);
  return match ? match[0].trim() + "\n" : "";
})();
for (const block of blocks(cssText)) {
  const keyframes = /^@keyframes\s+([\w-]+)/.exec(block.prelude);
  if (keyframes) {
    css.push({ code: block.prelude + " {" + block.body + "}", wrap: "", selectors: [], keyframes: keyframes[1] });
  } else if (block.prelude.startsWith("@")) {
    // @media and the like: each rule inside on its own, wrapped again.
    for (const inner of blocks(block.body))
      css.push({ code: inner.prelude + " {" + inner.body + "}", wrap: block.prelude, selectors: selectorsOf(inner.prelude), keyframes: "" });
  } else {
    css.push({ code: block.prelude + " {" + block.body + "}", wrap: "", selectors: selectorsOf(block.prelude), keyframes: "" });
  }
}

const sources = {};
for (const file of [...codeFiles, "studio.css"]) sources["src/studio/" + file] = sha(readFileSync(join(srcDir, file), "utf8").replace(/\r\n/g, "\n"));

const out = {
  // Made by studio/scripts/export-web-runtime.mjs: don't edit by hand.
  sources,
  files: files.map(({ path, header, imports }) => ({ path, header, imports })),
  modules,
  css: { path: "src/studio/studio.css", header: cssHeader, rules: css },
};
writeFileSync(join(webDir, "runtime", "modules.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`Split the web runtime into ${modules.length} modules and ${css.length} style rules: ${join(webDir, "runtime", "modules.json")}`);
