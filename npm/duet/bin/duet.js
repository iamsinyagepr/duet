#!/usr/bin/env node
// Runs the duet binary npm installed for this machine: one of the
// @upskale/duet-<os>-<cpu> packages, each holding that platform's build.
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const platform = `${process.platform}-${process.arch}`;
const exe = process.platform === "win32" ? "duet.exe" : "duet";
let binary = process.env.DUET_BINARY;
if (!binary) {
  try {
    binary = require.resolve(`@upskale/duet-${platform}/bin/${exe}`);
  } catch {
    console.error(
      `duet: no build for ${platform} was installed.\n` +
        `Reinstall without --no-optional (npm install @upskale/duet), or install the binary\n` +
        `from https://github.com/iamsinyagepr/duet/releases and put it on your PATH.`,
    );
    process.exit(1);
  }
}
const result = spawnSync(binary, process.argv.slice(2), { stdio: "inherit" });
if (result.error) {
  console.error(`duet: couldn't run ${path.basename(binary)}: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
