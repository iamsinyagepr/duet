/**
 * Studio's Flutter importer (lib/studio/flutterImport.ts) for Duet's CLI:
 * `duet import flutter` runs this bundle (cmd/duet/importflutter/import.mjs,
 * written by scripts/export-flutter-import.mjs) on Node, so the CLI converts
 * exactly as Studio does.
 *
 *   stdin:  { "files": [{ "path": "lib/main.dart", "content": "…" }], "config": { …duet.json's theme } }
 *   stdout: { "files": [...], "notes": [...], "ok": true, "report": "…", "config": { …the theme, grown } }
 */
import { formatImportNotes, importFlutter, type ImportFile } from "../lib/studio/flutterImport";
import { withTheme } from "../lib/studio/flutterTheme";
import type { StudioConfig } from "../lib/studio/projectConfig";

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  const { files, config } = JSON.parse(input) as { files: ImportFile[]; config?: StudioConfig };
  const result = importFlutter(files, { config });
  const grown = result.theme ? withTheme(config, result.theme) : undefined;
  process.stdout.write(JSON.stringify({ ...result, report: formatImportNotes(result.notes), config: grown }));
});
