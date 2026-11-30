import { StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { dart } from "@codemirror/legacy-modes/mode/clike";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { useMemberships } from "../../../../connect";
import CodeMirror from "@uiw/react-codemirror";
import { useCallback, useMemo, useRef, useState } from "react";
import { SiClaude } from "react-icons/si";
import { MdAdd, MdDeleteOutline, MdSave } from "react-icons/md";
import { Button, Field } from "../../../../components/ui";
import { DART_CONFIG_PATH, DART_PROJECT_PATH, dartProjectProblem } from "../../../../lib/studio/dartComponents";
import { highlighting } from "../../../../lib/studio/editorLanguage";
import type { StudioProject } from "../../../../lib/studio/types";
import { platform } from "../../../../platform";
import { studioReleaseBusiness } from "../../../functions/shell/index";
import { useStudio } from "../../../../functions/studio/studio-context/index";
import { EditorRunControls } from "../flutter-run-panel/EditorRunControls";
import { FlutterRunOutput } from "../flutter-run-panel/FlutterRunOutput";
import { StudioRelease } from "../release-review-dialog/StudioRelease";
import { ClaudePanel } from "../claude-panel/ClaudePanel";
import { useClaudeMode } from "../../../functions/studio/claude-session/index";
import type { WorkspaceAction } from "../../../../lib/studio/workspaceReducer";

/**
 * A project converted to Dart (dartMode.ts): its Flutter project, a file at
 * a time, built and run exactly as it's written. Studio adds only
 * lib/upskale_config.dart (the instance it talks to) to a build or a run.
 * There's no Duet here, no visual editor and no preview: Run on device shows
 * it.
 */
export function DartWorkspace({ project }: { project: StudioProject }) {
  const studio = useStudio();
  // The connected business's, if one is (Settings): releases go to it.
  const memberships = useMemberships();
  const releaseBusiness = studioReleaseBusiness(memberships);
  const [draft, setDraft] = useState(project);
  const [dirty, setDirty] = useState(false);
  const files = draft.dartProject ?? {};
  const paths = Object.keys(files).sort();
  const [open, setOpen] = useState(paths.includes("lib/main.dart") ? "lib/main.dart" : paths[0]);
  const [newPath, setNewPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<"editor" | "run" | "release">("editor");
  const dartExtensions = useMemo(() => [StreamLanguage.define(dart), syntaxHighlighting(highlighting)], []);
  const yamlExtensions = useMemo(() => [StreamLanguage.define(yaml), syntaxHighlighting(highlighting)], []);

  const change = (path: string, source: string | null) => {
    const next = { ...files };
    if (source === null) delete next[path];
    else next[path] = source;
    const problem = dartProjectProblem(next);
    if (problem) {
      setError(problem);
      return false;
    }
    setError("");
    setDraft((current) => ({ ...current, dartProject: next }));
    setDirty(true);
    return true;
  };
  const pathProblem = !newPath
    ? undefined
    : newPath === DART_CONFIG_PATH
      ? "That one is Studio's."
      : !DART_PROJECT_PATH.test(newPath)
        ? "A path in lib/, assets/ or test/, like lib/widgets/banner.dart."
        : Object.hasOwn(files, newPath)
          ? "There's a file there already."
          : undefined;
  const latest = useRef(draft);
  latest.current = draft;
  const save = useCallback(
    async (label = "Saved Dart") => {
      setSaving(true);
      setError("");
      try {
        const saved = await studio.saveProject(latest.current, label);
        setDraft(saved);
        setDirty(false);
        return saved;
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        setSaving(false);
      }
    },
    [studio],
  );

  // Claude on the project's Dart (claudeWorkspace.ts's Dart mode): what it
  // saves comes back here as an unsaved change, as in the Duet workspace.
  const latestDraft = useCallback(() => latest.current, []);
  const onClaude = useCallback((action: WorkspaceAction) => {
    if (action.type !== "external") return;
    setDraft(action.project);
    setDirty(true);
  }, []);
  const claudeMode = useClaudeMode(project.id, project.name, latestDraft, onClaude, save);
  const [claudeOpen, setClaudeOpen] = useState(false);
  const closeClaude = useCallback(() => {
    setClaudeOpen(false);
    void claudeMode.end();
  }, [claudeMode.end]);

  // Folders first in a path's order, then the file: lib/pages/menu.dart under lib/pages.
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    groups.set(folder, [...(groups.get(folder) ?? []), path]);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline px-4 py-2">
        <h1 className="text-sm font-semibold">{draft.name}</h1>
        <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-steel">Dart project</span>
        <span className="text-xs text-steel">{dirty ? "Unsaved changes" : "Saved"}</span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {platform().flutter && <EditorRunControls project={draft} onOutput={() => setPanel("run")} />}
          {releaseBusiness && (
            <Button variant="secondary" onClick={() => setPanel(panel === "release" ? "editor" : "release")}>
              Review release
            </Button>
          )}
          {claudeMode.available && (
            <Button variant="secondary" onClick={() => (claudeOpen ? closeClaude() : setClaudeOpen(true))}>
              <SiClaude className="text-claude" aria-hidden="true" /> Claude
            </Button>
          )}
          <Button disabled={!dirty || saving} onClick={() => void save()}>
            <MdSave aria-hidden="true" /> {saving ? "Saving…" : "Save"}
          </Button>
        </span>
      </header>
      {error && <p className="border-b border-hairline px-4 py-2 text-xs text-danger">{error}</p>}

      <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {panel === "release" && releaseBusiness ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <StudioRelease business={releaseBusiness} project={draft} onClose={() => setPanel("editor")} onLocalBuild={() => setPanel("run")} />
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-r border-hairline">
            <nav aria-label="Files" className="min-h-0 flex-1 overflow-y-auto p-2 text-sm">
              {[...groups].map(([folder, items]) => (
                <div key={folder} className="mb-2">
                  {folder && <p className="px-2 py-1 font-mono text-[11px] text-steel">{folder}/</p>}
                  {items.map((path) => (
                    <div key={path} className="group flex items-center">
                      <button
                        type="button"
                        aria-pressed={open === path}
                        onClick={() => setOpen(path)}
                        className={`min-w-0 flex-1 truncate rounded-lg px-2 py-1 text-left font-mono text-xs ${open === path ? "bg-surface text-ink" : "text-steel hover:bg-surface"}`}
                      >
                        {path.slice(folder ? folder.length + 1 : 0)}
                      </button>
                      {path !== "lib/main.dart" && path !== "pubspec.yaml" && (
                        <button
                          type="button"
                          aria-label={`Delete ${path}`}
                          onClick={() => {
                            if (window.confirm(`Delete ${path}?`) && change(path, null) && open === path) setOpen("lib/main.dart");
                          }}
                          className="rounded p-1 text-steel opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100"
                        >
                          <MdDeleteOutline aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ))}
              <p className="px-2 py-1 font-mono text-[11px] text-steel" title="Written by Studio on every build and run: the instance the app talks to.">
                {DART_CONFIG_PATH} · Studio's
              </p>
            </nav>
            <form
              className="flex items-end gap-2 border-t border-hairline p-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!newPath || pathProblem) return;
                if (change(newPath, newPath.endsWith(".dart") ? "import 'package:flutter/material.dart';\n" : "")) {
                  setOpen(newPath);
                  setNewPath("");
                }
              }}
            >
              <div className="min-w-0 flex-1">
                <Field label="New file" value={newPath} onChange={(value) => setNewPath(value.trim())} placeholder="lib/widgets/banner.dart" hint={pathProblem} />
              </div>
              <Button type="submit" variant="secondary" disabled={!newPath || Boolean(pathProblem)}>
                <MdAdd aria-hidden="true" /> Add
              </Button>
            </form>
          </aside>
          <div className="flex min-h-0 flex-col">
            {open && Object.hasOwn(files, open) ? (
              <div className="min-h-0 flex-1">
                <CodeMirror
                  key={open}
                  className="studio-code-editor h-full"
                  value={files[open]}
                  onChange={(value) => change(open, value)}
                  height="100%"
                  theme="none"
                  basicSetup={{ tabSize: 2, foldGutter: false, highlightActiveLine: true }}
                  extensions={open.endsWith(".yaml") ? yamlExtensions : open.endsWith(".dart") ? dartExtensions : []}
                  aria-label={open}
                />
              </div>
            ) : (
              <p className="p-4 text-sm text-steel">Choose a file.</p>
            )}
            {panel === "run" && platform().flutter && (
              <div className="max-h-[40%] min-h-[160px] overflow-auto border-t border-hairline">
                <FlutterRunOutput project={draft} />
              </div>
            )}
          </div>
        </div>
      )}
      </div>
      {claudeOpen && <ClaudePanel mode={claudeMode} onClose={closeClaude} />}
      </div>
    </div>
  );
}
