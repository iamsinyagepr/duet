// formatAround (src/lib/studio/formatter.ts): after an edit, only the call it
// touched is formatted; the rest of the file stays exactly as it was written.
import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { formatAround, formatSource } = loadStudioModule("formatter");

// Hand-written, not in the formatter's style: long one-line lists, odd spacing.
const source = `Component(dsl: 1, id: "qa/around", name: "Around", kind: Kind.section, description: "x",
  variants: [
    Variant(id: "main", label: "Main", build: Column(children: [Text(child: "kept   as written"),   Box(padding: Space.md, child: Text(child: "also kept"))]))
  ]
)
`;

test("only the touched call is formatted; the rest is byte-for-byte unchanged", () => {
  const at = source.indexOf("Box(");
  const result = formatAround(source, at, at + 4);
  const box = result.slice(result.indexOf("Box("), result.lastIndexOf(")]))"));
  assert.match(box, /\n/, "the touched Box is laid out on lines");
  assert.ok(result.startsWith(source.slice(0, source.indexOf("Box("))), "everything before it is as written");
  assert.ok(result.includes('Text(child: "kept   as written"),   Box('), "its neighbours keep their own spacing");
  assert.ok(result.endsWith("\n    )]))\n  ]\n)\n"), "everything after it is as written");
});

test("the formatted call keeps the indentation of the line it's on", () => {
  const at = source.indexOf("Box(");
  const result = formatAround(source, at, at + 4);
  const lineIndent = "    "; // the Variant(...) line's own indentation
  for (const line of result.slice(result.indexOf("Box(")).split("\n").slice(1, 3)) assert.ok(line.startsWith(lineIndent), JSON.stringify(line));
});

test("same tokens as the full format: whitespace is all that changes", () => {
  const at = source.indexOf("Box(");
  const strip = (text) => text.replace(/\s+/g, "");
  assert.equal(strip(formatAround(source, at, at + 4)), strip(formatSource(source)));
});

test("an edit at the component itself formats the whole file, as before", () => {
  assert.equal(formatAround(source, 0, source.length), formatSource(source));
});

test("comments inside the touched call are kept", () => {
  const commented = source.replace('Box(padding: Space.md,', "Box(padding: Space.md, /* roomy */");
  const at = commented.indexOf("Box(");
  assert.match(formatAround(commented, at, at + 4), /\/\* roomy \*\//);
});
