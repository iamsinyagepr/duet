// Claude in flux dev's editor: Studio's Claude panel and session core
// (synced), sending each message to the person's own Claude Code, which
// flux dev runs in the project's folder (cmd/flux/claude.go). Claude saves
// into the project itself: flux dev rebuilds the page as for any editor.
import { useCallback, useEffect, useRef, useState } from "react";
import { useClaudeCore, type ClaudeMode } from "../studio/console/functions/studio/claude-core/index";
import { claudeReference } from "../studio/lib/studio/claudeWorkspace";
import { tokenFamilies } from "../studio/lib/studio/registry";
import type { ClaudeTurnOptions } from "../studio/platform/types";
import type { ProjectState } from "../host/channel";

/** Where the session's reference pages are, from the project's folder. */
const REFERENCE = ".flux/claude/";

/** Claude Code's settings: the project's files, edits only, and flux check after every one. No shell, no web. */
export function fluxSettings() {
  return {
    permissions: {
      allow: ["Read", "Edit", "Write", "MultiEdit", "Glob", "Grep"],
      deny: [
        "Bash",
        "PowerShell",
        "WebFetch",
        "WebSearch",
        "NotebookEdit",
        "Edit(.flux/**)",
        "Write(.flux/**)",
        "Edit(node_modules/**)",
        "Write(node_modules/**)",
      ],
      defaultMode: "acceptEdits",
    },
    hooks: {
      // flux dev puts its own flux check --hook in place of this.
      PostToolUse: [{ matcher: "Edit|Write|MultiEdit", hooks: [{ type: "command", command: "__FLUX_CHECK__" }] }],
    },
  };
}

/** The session's instructions (.flux/claude/CLAUDE.md, in Claude's system prompt): the project, its rules and where the reference is. */
export function fluxContext(project: ProjectState | undefined, reference: { path: string; content: string }[]): string {
  const name = project?.name || "this project";
  const files = (project?.files ?? []).map((file) => `- \`${file.path}\``).join("\n");
  const pages = (project?.pages ?? []).map((page) => `- \`${page.path}\`: ${page.name} (\`pages/${page.id}.flx\`)`).join("\n");
  const families = new Map<string, string[]>();
  for (const [family, names] of Object.entries(tokenFamilies)) families.set(names.join(","), [...(families.get(names.join(",")) ?? []), family]);
  const tokens = [...families]
    .map(([joined, group]) => `- ${group.map((family) => `**${family}**`).join(", ")}: ${joined.split(",").join(", ")}`)
    .join("\n");
  const index = reference.map((page) => `- \`${REFERENCE}${page.path}\`: ${page.content.split("\n")[0].replace(/^#\s*/, "")}`).join("\n");
  return `# ${name}: a Flux project

You are editing the Flux project "${name}"${project?.description ? `: ${project.description}` : ""}, open in \`flux dev\`.
Every file you save is rebuilt at once and shows on the page in the person's browser.

## Rules

- Write Flux (\`.flx\`), described in the reference below.
- After every edit, \`flux check\` runs on the project and reports any problems back to you. Fix each one before moving
  on: while there's an error, the page can't be rebuilt.
- Use design tokens (\`Color.primary\`, \`Space.md\`, \`Radius.lg\`, \`FontSize.lg\`), never raw colours or pixel sizes.
  The project's own are \`flux.json\`'s \`theme\`.
- Read only the files a change needs: start from the one in the \`<flux-focus>\` note, when there is one, and the
  components it uses. The file list below is enough to know what else exists.
- Read only the reference page you need (the index below), never all of \`${REFERENCE}docs/\`.
- Never edit \`.flux/\` (flux dev's own) or \`node_modules/\`.
- When something can't be built with Flux, say so plainly rather than guessing.

## The project

- \`flux.json\`: its name, theme, entry page, providers and packages.
- \`pages/<id>.flx\`: a page each. \`Page(name:, route: Route(path: "/…"))\`, then its blocks: \`usingServer(...)\` and
  \`usingClient(...)\` (its data, \`name<Type>(src: …)\`), \`State(...)\`, \`Let(...)\`, \`Parts(...)\` and \`Build(...)\`.
- \`components/<Name>.flx\`: the project's components, used by name like any widget. \`Component(id:, name:, kind:,
  description:)\`, then \`Options(...)\`, \`usingClient(...)\`, \`State(...)\`, \`Let(...)\`, \`Parts(...)\`, \`Build(...)\`.
  A layout places what it's given with \`Outlet()\`.
- \`lib.flx\`: one \`Let(...)\` block of values and functions every page and component can read.
- \`messages/<language>.json\`: what \`t("key")\` says in each language.
- \`custom/<Name>.tsx\` and \`.dart\`: the project's own widgets, placed with \`Custom(name:)\`.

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

/** Claude for flux dev's project, as ClaudePanel shows it. `focus` is what the person is looking at, sent with each message. */
export function useFluxClaude(project: ProjectState | undefined, focus: () => string | undefined): ClaudeMode {
  const { claude, chat, send, setup, check, install, signIn, options, setOptions, conversation } = useClaudeCore("flux:" + (project?.name || "project"));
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
        // Each file it saves is one of its edits.
        if (event.type === "assistant")
          for (const part of event.message?.content ?? [])
            if (part.type === "tool_use" && "name" in part && ["Edit", "Write", "MultiEdit"].includes(String(part.name))) setEdits((count) => count + 1);
      })
      .then(keep);
    void claude.onTurnEnd(({ code }) => send({ type: "end", code })).then(keep);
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
      try {
        const reference = claudeReference();
        await claude.prepare("flux", [], fluxContext(latest.current, reference), reference, JSON.stringify(fluxSettings()));
        const looking = where.current();
        const sent = [looking ? `<flux-focus>${looking}</flux-focus>` : "", message].filter(Boolean).join("\n\n");
        // The conversation carries on, message to message, until a new one is started.
        await claude.send("flux", sent, { ...options, ...override }, carry ? conversation.current : undefined);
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
    cancel: () => void claude?.cancel("flux").catch(() => {}),
    newConversation: () => {
      if (chat.running) return;
      send({ type: "reset" });
      setEdits(0);
    },
    openTerminal: async () => {
      try {
        await claude?.openTerminal("flux", project?.name ?? "Flux");
      } catch (error) {
        send({ type: "note", tone: "error", text: error instanceof Error ? error.message : String(error) });
      }
    },
    end: async () => {},
    memory: undefined,
  };
}
