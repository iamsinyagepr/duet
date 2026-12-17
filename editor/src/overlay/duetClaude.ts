// Claude in duet dev's editor: Studio's Claude panel and session core
// (synced), sending each message to the person's own Claude Code, which
// duet dev runs in the project's folder (cmd/duet/claude.go). Claude saves
// into the project itself: duet dev rebuilds the page as for any editor.
import { useCallback, useEffect, useRef, useState } from "react";
import { useClaudeCore, type ClaudeMode } from "../studio/console/functions/studio/claude-core/index";
import { bigBuildsBrief, claudeReference } from "../studio/lib/studio/claudeWorkspace";
import { tokenFamilies } from "../studio/lib/studio/registry";
import type { ClaudeTurnOptions } from "../studio/platform/types";
import type { ProjectState } from "../host/channel";

/**
 * What Claude is doing, step by step, for the page to show (LiveBuild): it
 * reads a file, says something, changes a file (before, the text it replaces,
 * and after, what it writes), and finishes. From its stream of events, as
 * they come: a change shows on the page before its save has rebuilt it.
 */
export type ClaudeStep =
  | { kind: "start"; text: string }
  | { kind: "say"; text: string }
  | { kind: "read"; path: string }
  | { kind: "look" }
  | { kind: "edit"; path: string; before: string; after: string }
  | { kind: "end"; failed: boolean };

/** Claude's steps, as they happen: listen with onClaudeStep. */
const steps = new EventTarget();
const emit = (step: ClaudeStep) => steps.dispatchEvent(new CustomEvent<ClaudeStep>("step", { detail: step }));
export function onClaudeStep(listener: (step: ClaudeStep) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<ClaudeStep>).detail);
  steps.addEventListener("step", handle);
  return () => steps.removeEventListener("step", handle);
}

/** A path as the project has it: "pages/home.duet", from Claude's absolute one or "./pages/home.duet". */
function projectPath(raw: unknown): string {
  const path = String(raw ?? "").replace(/\\/g, "/");
  const at = path.search(/(^|\/)(pages|components|custom|messages|data)\/|(^|\/)(lib|types)\.duet$|(^|\/)duet\.json$/);
  return (at < 0 ? path : path.slice(at)).replace(/^\.?\//, "");
}

/** A sentence of what it said, short enough for a caption. */
function firstSentence(text: string): string {
  const line = text.replace(/[`*_#>]/g, "").replace(/\s+/g, " ").trim();
  const end = line.search(/[.!?:](\s|$)/);
  const sentence = end > 0 ? line.slice(0, end + 1) : line;
  return sentence.length > 110 ? sentence.slice(0, 107) + "…" : sentence;
}

/** Where the session's reference pages are, from the project's folder. */
const REFERENCE = ".duet/claude/";

/** Claude Code's settings: the project's files, edits only, and duet check after every one. No shell, no web. */
export function duetSettings() {
  return {
    permissions: {
      allow: ["Read", "Edit", "Write", "MultiEdit", "Glob", "Grep"],
      deny: [
        "Bash",
        "PowerShell",
        "WebFetch",
        "WebSearch",
        "NotebookEdit",
        "Edit(.duet/**)",
        "Write(.duet/**)",
        "Edit(node_modules/**)",
        "Write(node_modules/**)",
      ],
      defaultMode: "acceptEdits",
    },
    hooks: {
      // duet dev puts its own duet check --hook in place of this.
      PostToolUse: [{ matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: "__DUET_CHECK__" }] }],
      // And duet import flutter when it stops, for a big build written as Flutter in flutter/.
      Stop: [{ hooks: [{ type: "command", command: "__DUET_IMPORT__" }] }],
    },
  };
}

/** The session's instructions (.duet/claude/CLAUDE.md, in Claude's system prompt): the project, its rules and where the reference is. */
export function duetContext(project: ProjectState | undefined, reference: { path: string; content: string }[]): string {
  const name = project?.name || "this project";
  const files = (project?.files ?? []).map((file) => `- \`${file.path}\``).join("\n");
  const pages = (project?.pages ?? []).map((page) => `- \`${page.path}\`: ${page.name} (\`pages/${page.id}.duet\`)`).join("\n");
  const families = new Map<string, string[]>();
  for (const [family, names] of Object.entries(tokenFamilies)) families.set(names.join(","), [...(families.get(names.join(",")) ?? []), family]);
  const tokens = [...families]
    .map(([joined, group]) => `- ${group.map((family) => `**${family}**`).join(", ")}: ${joined.split(",").join(", ")}`)
    .join("\n");
  const index = reference.map((page) => `- \`${REFERENCE}${page.path}\`: ${page.content.split("\n")[0].replace(/^#\s*/, "")}`).join("\n");
  return `# ${name}: a Duet project

You are editing the Duet project "${name}"${project?.description ? `: ${project.description}` : ""}, open in \`duet dev\`.
Every file you save is rebuilt at once and shows on the page in the person's browser.

## Rules

- Write Duet (\`.duet\`), described in the reference below.
- After every edit, \`duet check\` runs on the project and reports any problems back to you. Fix each one before moving
  on: while there's an error, the page can't be rebuilt.
- Use design tokens (\`Color.primary\`, \`Space.md\`, \`Radius.lg\`, \`FontSize.lg\`), never raw colours or pixel sizes.
  The project's own are \`duet.json\`'s \`theme\`.
- Never ship Duet's default colours. When you start an app, or the first time you build in a project whose
  \`duet.json\` has no \`theme.colors\` of its own, give it a palette of its own that fits what it is (its brand, its
  logo's colours, its mood) before anything else: every Color token (${tokenFamilies.Color.join(", ")}) in
  \`theme.colors\`, and each again in \`theme.darkColors\` for dark mode (darker backgrounds and surfaces, lighter text,
  the brand colours adjusted to read on them), with \`"themeMode": "system"\`. Keep text readable on its background in
  both (4.5:1), and \`primaryInk\` readable on \`primary\`. A font that suits it goes in \`theme.font\`.
- Read only the files a change needs: start from the one in the \`<duet-focus>\` note, when there is one, and the
  components it uses. The file list below is enough to know what else exists.
- Read only the reference page you need (the index below), never all of \`${REFERENCE}docs/\`.
- Never edit \`.duet/\` (duet dev's own) or \`node_modules/\`.
- Data that changes while it's on screen follows the API: \`live: true\` on a usingClient \`Tenant.order(...)\` (an order
  being tracked) or \`Tenant.menu(...)\` (a staff screen), never a timer; \`poll:\` only for other APIs.
- Duet's widgets first. When what's asked goes beyond them (a chart Duet's Chart can't draw, a signature pad, a
  scanner, a 3D or canvas effect, a third-party SDK's view, gestures or animation they don't offer), don't fake it
  with stacked boxes or say it can't be done: write a custom widget (below) and place it with \`Custom(name:)\`.

## The project

- \`duet.json\`: its name, theme, entry page, providers and packages.
- \`pages/<id>.duet\`: a page each. \`Page(name:, route: Route(path: "/…"))\`, then its blocks: \`usingServer(...)\` and
  \`usingClient(...)\` (its data, \`name<Type>(src: …)\`), \`State(...)\`, \`Let(...)\`, \`Parts(...)\` and \`Build(...)\`.
- \`components/<Name>.duet\`: the project's components, used by name like any widget. \`Component(id:, name:, kind:,
  description:)\`, then \`Options(...)\`, \`usingClient(...)\`, \`State(...)\`, \`Let(...)\`, \`Parts(...)\`, \`Build(...)\`.
  A layout places what it's given with \`Outlet()\`.
- \`lib.duet\`: one \`Let(...)\` block of values and functions every page and component can read.
- \`messages/<language>.json\`: what \`t("key")\` says in each language.
- \`custom/<Name>.tsx\` and \`.dart\`: the project's own widgets, placed with \`Custom(name:)\`.

## Custom widgets

\`Custom(name: "SignaturePad", values: { strokeWidth: 2 }, onEvent: SetState(state: "signature", value: event.svg))\`
draws the project's own code: write both halves, with the same name, so the website and the apps both have it.

- \`custom/SignaturePad.tsx\`, for the website: a React component as the file's default export, given
  \`{ values, onEvent }\`: \`values\` is the record Custom was given, \`onEvent(event)\` runs Custom's action with that
  object as \`event\`. Style it with the theme's CSS variables (\`var(--studio-primary)\`, \`var(--studio-text)\`), so
  it follows the palette and dark mode.
- \`custom/SignaturePad.dart\`, for the apps: a Flutter widget named as the file,
  \`const SignaturePad({super.key, this.values = const {}, this.onEvent});\` with
  \`final Map<String, dynamic> values;\` and \`final StudioAction? onEvent;\` (\`import '../studio_runtime.dart';\`,
  \`onEvent?.call({'svg': …})\`). Colours from \`Theme.of(context).colorScheme\`.
- Their packages go in \`duet.json\`'s \`packages\`: \`{ "npm": { "signature_pad": "^5.0.0" }, "pub": { "signature": "^5.5.0" } }\`.
- One custom widget does one thing; the page around it (headings, buttons, layout, data) stays Duet.

## Packages' triggers and actions

An installed package can bring triggers and actions (its \`duet.json\`'s \`package.triggers\` and \`package.actions\`, in
\`packages/<name>/\`). React to a trigger with \`On(trigger: Notifications.message, do: ShowMessage(message: event.title))\`,
placed where it should listen (in the layout component every page sits in, the one with an \`Outlet()\`, for every page); run an action like a built-in one,
\`Notifications.enable(onDone: …, onError: ShowMessage(message: event.error))\`. Use what a package offers before
writing your own; never edit a package's files.
${bigBuildsBrief("hook", REFERENCE + "docs/")}
## Pages

${pages || "(none)"}

## Files

${files || "(none)"}

## Tokens

${tokens}

## Reference

${index}
`;
}

/** Claude for duet dev's project, as ClaudePanel shows it. `focus` is what the person is looking at, sent with each message. */
export function useDuetClaude(project: ProjectState | undefined, focus: () => string | undefined): ClaudeMode {
  const { claude, chat, send, setup, check, install, signIn, options, setOptions, conversation } = useClaudeCore("duet:" + (project?.name || "project"));
  const [edits, setEdits] = useState(0);
  const latest = useRef(project);
  latest.current = project;
  const where = useRef(focus);
  where.current = focus;

  useEffect(() => {
    if (!claude) return;
    const offs: Array<() => void> = [];
    let cancelled = false;
    const keep = (off: () => void) => (cancelled ? off() : offs.push(off));
    void claude
      .onEvent(({ event }) => {
        send({ type: "event", event });
        if (event.type === "assistant")
          for (const part of event.message?.content ?? []) {
            if (part.type === "text" && "text" in part && part.text.trim()) emit({ kind: "say", text: firstSentence(part.text) });
            if (part.type !== "tool_use" || !("name" in part)) continue;
            const input = part.input ?? {};
            const path = projectPath(input.file_path);
            // Each file it saves is one of its edits.
            if (["Edit", "Write", "MultiEdit"].includes(part.name)) setEdits((count) => count + 1);
            if (part.name === "Read") emit({ kind: "read", path });
            else if (part.name === "Glob" || part.name === "Grep") emit({ kind: "look" });
            else if (part.name === "Edit") emit({ kind: "edit", path, before: String(input.old_string ?? ""), after: String(input.new_string ?? "") });
            else if (part.name === "Write") emit({ kind: "edit", path, before: "", after: String(input.content ?? "") });
            else if (part.name === "MultiEdit")
              for (const one of (input.edits as { old_string?: string; new_string?: string }[] | undefined) ?? [])
                emit({ kind: "edit", path, before: String(one.old_string ?? ""), after: String(one.new_string ?? "") });
          }
      })
      .then(keep);
    void claude
      .onTurnEnd(({ code }) => {
        send({ type: "end", code });
        emit({ kind: "end", failed: code !== 0 && code !== null });
      })
      .then(keep);
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, [claude, send]);

  const ask = useCallback(
    async (text: string, override?: Partial<ClaudeTurnOptions>, carry = true, again = false) => {
      const message = text.trim();
      if (!claude || !message || (chat.running && !again)) return;
      if (!again) send({ type: "user", text: message });
      emit({ kind: "start", text: firstSentence(message) });
      try {
        const reference = claudeReference();
        await claude.prepare("duet", [], duetContext(latest.current, reference), reference, JSON.stringify(duetSettings()));
        const looking = where.current();
        const sent = [looking ? `<duet-focus>${looking}</duet-focus>` : "", message].filter(Boolean).join("\n\n");
        // The conversation carries on, message to message, until a new one is started.
        await claude.send("duet", sent, { ...options, ...override }, carry ? conversation.current : undefined);
      } catch (error) {
        send({ type: "failed", message: error instanceof Error ? error.message : String(error) });
      }
    },
    [claude, chat.running, send, options, conversation],
  );

  const approvePlan = useCallback(() => {
    setOptions({ mode: "edit" });
    void ask("Go ahead and make those changes.", { mode: "edit" }, true);
  }, [ask, setOptions]);

  return {
    available: Boolean(claude),
    setup,
    recheck: check,
    install,
    signIn,
    chat,
    edits,
    options,
    setOptions,
    ask,
    approvePlan,
    cancel: () => void claude?.cancel("duet").catch(() => {}),
    newConversation: () => {
      if (chat.running) return;
      send({ type: "reset" });
      setEdits(0);
    },
    openTerminal: async () => {
      try {
        await claude?.openTerminal("duet", project?.name ?? "Duet");
      } catch (error) {
        send({ type: "note", tone: "error", text: error instanceof Error ? error.message : String(error) });
      }
    },
    end: async () => {},
    memory: undefined,
  };
}
