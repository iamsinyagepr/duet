import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const lock = JSON.parse(
  readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"),
);
for (const name of ["@codemirror/state", "@codemirror/view"]) {
  const installs = Object.entries(lock.packages).filter(([path]) =>
    path.endsWith("node_modules/" + name),
  );
  assert.equal(installs.length, 1, name + " must have one installation");
  assert.equal(installs[0][1].version, lock.packages[""].dependencies[name]);
  console.log(
    name + ": one pinned installation (" + installs[0][1].version + ")",
  );
}
