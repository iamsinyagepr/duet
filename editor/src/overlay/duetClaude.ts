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
- Read only the files a change needs: start from the one in the \`<duet-focus>\` note, when there is one, and the
  components it uses. The file list below is enough to know what else exists.
- Read only the reference page you need (the index below), never all of \`${REFERENCE}docs/\`.
- Never edit \`.duet/\` (duet dev's own) or \`node_modules/\`.
- When something can't be built with Duet, say so plainly rather than guessing.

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
