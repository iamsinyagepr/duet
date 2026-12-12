/**
 * upskale-studio: the Studio side of a Claude Code session (desktop only).
 *
 * The desktop app writes a project into its session folder and starts
 * `claude` there; this runs inside that folder, as Claude Code's hook after
 * every edit:
 *
 *   upskale-studio check [--hook]
 *
 * And, for Claude across the console, its tools as an MCP server
 * (consoleMcp.ts):
 *
 *   upskale-studio console-mcp
 *
 * And, for a Studio project's session, Studio's structural tools (outline,
 * insert, replace, remove, move, set, wrap) as one (studioMcp.ts):
 *
 *   upskale-studio studio-mcp <folder>
 *
 * And, for a big build Claude wrote as Flutter in the folder's flutter/,
 * Studio's import of it into the project's pages and components (also the
 * studio-mcp tool import_flutter):
 *
 *   upskale-studio import-flutter [--replace] [folder]
 *
 * check checks every source with Studio's own parser and language service. Plain,
 * it prints the problems and exits 1 when there are any. With --hook it is
 * silent when the folder is clean and otherwise exits 2 with the problems on
 * stderr, which Claude Code hands back to Claude to fix.
 *
 * Built into one file by scripts/build-studio-cli.mjs and shipped with the
 * desktop app.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { checkWorkspace, formatProblems, type WorkspaceFile } from "../lib/studio/claudeWorkspace";
import { runConsoleMcp } from "./consoleMcp";
import { importFlutterTool, runStudioMcp } from "./studioMcp";

const MAX_FILES = 200;

function readWorkspace(root: string): WorkspaceFile[] {
  const files: WorkspaceFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if ((name.endsWith(".duet") || name.endsWith(".json") || name.endsWith(".dart")) && files.length < MAX_FILES)
        files.push({ path: relative(root, path).replace(/\\/g, "/"), content: readFileSync(path, "utf8") });
    }
  };
  walk(root);
  return files;
}

function main(args: string[]): number {
  const [command, ...rest] = args;
  if (command === "import-flutter") {
    const folder = rest.find((arg) => !arg.startsWith("--")) ?? process.cwd();
    const outcome = importFlutterTool(readWorkspace(folder), rest.includes("--replace") ? "replace" : "add");
    if (outcome.ok) {
      for (const file of outcome.write) {
        mkdirSync(dirname(join(folder, file.path)), { recursive: true });
        writeFileSync(join(folder, file.path), file.content);
      }
      for (const path of outcome.remove) unlinkSync(join(folder, path));
    }
    (outcome.ok ? process.stdout : process.stderr).write(outcome.text + "\n");
    return outcome.ok ? 0 : 1;
  }
  if (command !== "check") {
    process.stderr.write("usage: upskale-studio check [--hook] [folder] | import-flutter [--replace] [folder] | console-mcp | studio-mcp <folder>\n");
    return 64;
  }
  const hook = rest.includes("--hook");
  const folder = rest.find((arg) => !arg.startsWith("--")) ?? process.cwd();
  const problems = checkWorkspace(readWorkspace(folder));
  if (!problems.length) {
    if (!hook) process.stdout.write("No problems.\n");
    return 0;
  }
  const text = `Studio found ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n${formatProblems(problems)}\n`;
  if (hook) {
    process.stderr.write(text + "Fix these before continuing: Studio can't render a source with errors.\n");
    return 2;
  }
  process.stdout.write(text);
  return 1;
}

// The MCP server runs until Claude Code closes its stdin; check exits with its answer.
if (process.argv[2] === "console-mcp") runConsoleMcp();
else if (process.argv[2] === "studio-mcp") runStudioMcp(process.argv[3] ?? process.cwd(), readWorkspace);
else process.exitCode = main(process.argv.slice(2));
