// Light and dark project palettes (NOTES.md N08): config validation, the
// preview's per-theme variables, and what the generated app gets.
import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { validStudioConfig, paletteColors, configVariables, usesDarkTheme } = loadStudioModule("projectConfig");

const config = (extra = {}) => ({
  colors: { primary: "#d1003f", brand: "#123abc" },
  spacing: {},
  radii: {},
  fontSizes: {},
  iconSizes: {},
  iconLibrary: "material",
  ...extra,
});

test("dark palettes and theme modes validate; old configs stay valid", () => {
  assert.equal(validStudioConfig(config()), true, "no darkColors/themeMode: as before");
  assert.equal(validStudioConfig(config({ darkColors: { background: "#000000", brand: "#ffffff" }, themeMode: "system" })), true);
  assert.equal(validStudioConfig(config({ themeMode: "dusk" })), false);
  assert.equal(validStudioConfig(config({ darkColors: { nowhere: "#000000" } })), false, "a custom token light doesn't define");
  assert.equal(validStudioConfig(config({ darkColors: { text: "white" } })), false);
  assert.equal(validStudioConfig(config({ darkColors: [] })), false);
});

test("the dark palette: custom tokens fall back to light, built-in roles never do", () => {
  const value = config({ darkColors: { background: "#000000" } });
  assert.deepEqual({ ...paletteColors(value, "dark") }, { brand: "#123abc", background: "#000000" });
  assert.deepEqual({ ...paletteColors(value, "light") }, { primary: "#d1003f", brand: "#123abc" });

  const dark = configVariables(value, "dark");
  assert.equal(dark["--color-accent"], undefined, "light primary isn't painted over the dark preview");
  assert.equal(dark["--studio-color-brand"], "#123abc");
  assert.equal(dark["--fixture-bg"], "#000000");
  assert.equal(configVariables(value)["--color-accent"], "#d1003f");
});

test("only dark and system build a dark theme", () => {
  assert.equal(usesDarkTheme(config()), false);
  assert.equal(usesDarkTheme(config({ themeMode: "light" })), false);
  assert.equal(usesDarkTheme(config({ themeMode: "dark" })), true);
  assert.equal(usesDarkTheme(config({ themeMode: "system" })), true);
});
