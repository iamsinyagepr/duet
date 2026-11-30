# Claude mode (desktop)

A Studio project edited by the person's own Claude Code, from a panel beside
the editor and its live preview. Desktop only, one project per session, every
plan.

## How it runs

1. **Claude** in the workspace's actions (only when `platform().claude`
   exists: the desktop editor window) opens the panel
   (`console/components/studio/claude-panel/ClaudePanel.tsx`). It checks that
   Claude Code and Node.js are installed (`claude_status`).
2. **Each message** (`useClaudeMode`,
   `console/functions/studio/claude-session/index.ts`):
   - `claude_prepare` rewrites the project's folder,
     `<app data>/claude/<project id>/`, from the editor's current draft
     (`src/lib/studio/claudeWorkspace.ts`), so Claude always starts from what
     Studio has, edits made there included:
     - `main.duet`, or `pages/<id>.duet` + `pages.json` + `shell.duet`
     - `components/<Name>.duet` and `config.json`
     - `CLAUDE.md`: the rules, the files, the tokens and data bindings, and
       an index of the DSL (each widget and function with its required
       parameters). Claude Code sends it with every message, so it's kept
       short.
     - `docs/reference.md`: the whole DSL reference from `registry.ts`
       (every parameter, type and usage line) with short examples. Claude
       reads (greps) only the entries it needs, so it costs only what's
       read. Not a project file: never read back into Studio, and Claude
       can't edit it.
     - Both are regenerated every time, so they can't drift from the editor.
     - `.claude/settings.json`: edits only (no shell, no web), auto-accepted,
       and the checker as a `PostToolUse` hook after every edit.
   - `claude_send` (`src-tauri/src/claude.rs`) runs
     `claude -p --output-format stream-json --verbose --permission-mode acceptEdits --max-turns 30`
     in the folder, with `--resume <id>` to continue the project's
     conversation, and `--model <id>` (a version from `src/lib/studio/claudeModels.ts`, e.g. `claude-opus-5-5`) unless the person
     keeps Claude Code's default. The step cap stops one vague message
     reading and editing without end. No money is shown: Claude Code's
     `rate_limit_event` lines give the person's Claude plan limits, and the
     panel shows those as Session (5 hours) and Week, each how much is used
     and when it resets (`limitsFrom` in `claudeChat.ts`), remembered under
     `upskale.claude-limits` since they're the account's, not a session's. The message goes in on stdin, never on the command line.
     Before the person's words it carries a `<studio-focus>` note
     (`focusNote` in `claudeWorkspace.ts`): the session file they have open,
     the page's name and path, the editor view, the cursor's line, and the
     widget there with the ones around it. `CLAUDE.md` tells Claude to start
     there, so "make this bigger" goes straight to the right file and line
     instead of a search. The chat shows only the person's words; the panel
     shows the focus (`pages/menu.duet:24 · Text`) above the message box.
     Each output line comes back as `claude-event`, then `claude-turn-end`.
   - `claudeChat.ts` turns those lines into the conversation: messages,
     replies, steps in words ("Edited pages/about.duet"), and why a turn
     failed. The conversation id and transcript are remembered per project.
3. **Claude's saves.** The folder is watched; each settled change arrives as
   `claude-files`, read back with `applyWorkspaceFiles` (which refuses what
   Studio wouldn't save itself, and says why) and applied as an unsaved edit
   (`external` in `workspaceReducer.ts`): the preview updates while Claude
   works.
4. **Closing** the panel (or leaving the project) ends the session: the watch
   and any reply stop, and Claude's work is saved as one revision, "Edited
   with Claude". **Stop** ends just the reply being written.
5. **Open in a terminal** runs the same session in Claude Code's own window,
   for whoever prefers it; its edits still arrive while the panel is open.

## The checker

`src/cli/upskale-studio.ts`, built by `npm run studio-cli:build` into
`src-tauri/resources/upskale-studio.mjs` and bundled with the app (dev and
build run it first). `upskale-studio check --hook` runs Studio's own parser
and language service over the folder: silent when clean; otherwise exit 2
with `file:line:col: message` on stderr, which Claude Code hands back to
Claude to fix. Plain `check [folder]` prints the same for a person.

## Requirements, and setting them up from the panel

The panel lists three steps until they're done, each with its button
(`claude_setup`, `claude_sign_in`, `src-tauri/src/claude.rs`):

- **Claude Code**: Install runs Anthropic's own installer
  (`irm https://claude.ai/install.ps1 | iex` on Windows,
  `curl -fsSL https://claude.ai/install.sh | bash` elsewhere), its output shown
  as it goes. Found on PATH, then in `~/.local/bin`, `%APPDATA%\npm` and
  `~/.claude/local` (the VS Code extension's copy isn't used).
- **Node.js**, for the checker: Install runs `winget install OpenJS.NodeJS.LTS`
  on Windows (a UAC prompt may appear) or `brew install node` on a Mac; on
  Linux, or without either, the panel says to install it from nodejs.org.
  Found on PATH, then where those installers put it.
- **Sign in**: opens Claude Code once in a terminal, where it signs the person
  in to their own Anthropic account in the browser. Upskale never sees their
  account. Signed in means `~/.claude/.credentials.json` exists or
  `ANTHROPIC_API_KEY` is set; on a Mac (Keychain) it can't be told, so the step
  isn't shown and a signed-out turn says so in the chat.

Coming back to the window (or an install finishing) checks again.
- Don't edit in Studio while Claude is replying: its next save replaces the
  draft. Between replies, edits made in Studio reach Claude with the next
  message.

## Tests

- `scripts/studio-claude.test.mjs`: the folder round trip, refusals, the
  checker, the context, the settings, and the conversation built from
  stream-json.
- `npm run desktop:test`: the session folder, and conversation ids kept to
  ids before they reach a command line.

## Not done yet

- A live run against a real Claude Code install.
- Letting Claude see the preview (a screenshot tool over MCP).

## Claude across the console

The same panel, for the whole console (desktop only): a Claude button in the
window's title bar opens it beside any page but a Studio project.

- `console_claude_prepare` (`src-tauri/src/console_claude.rs`) writes
  `<app data>/claude/console/`: a short `CLAUDE.md` (`consoleContext`), the
  tools as `tools.json`, settings that allow those tools and nothing else (no
  files, shell or web), and `mcp.json`. `claude_send` passes `--mcp-config
  mcp.json --strict-mcp-config` whenever a session folder has one.
- The tools (`src/lib/consoleClaude.ts`) are an MCP server in the bundled CLI:
  `upskale-studio console-mcp` (`src/cli/consoleMcp.ts`). It never touches a
  business's data: each call goes over a local socket (127.0.0.1, with a token
  only this run of the app knows) to the app's bridge, which hands it to the
  window that started the session as `console-tool-call`.
- The console runs each call (`src/console/functions/console-claude`) with
  the person's own sign-ins, the same `tenantApi` the pages use, and answers
  with `console_tool_result`. A change (create, update, open or close) first
  waits for the person to approve it in the panel; declining tells Claude not
  to retry.
- Each message starts with a `<console-focus>` note: the page open, and the
  business, instance, store or brand on it, so "this store" has an answer.

### Keeping the console's Claude cheap

Most of what people ask is the same few jobs, on data that changes slowly.

- **Skills.** `CONSOLE_SKILLS` (`consoleClaude.ts`) are recipes for the
  usual jobs (trade report, link a brand to a store, open a store, prices,
  sold out, store status, ordering settings). They're written as a plugin
  (`console_claude::write_skills`) and loaded with `--plugin-dir`, since a
  session folder's own `.claude/skills` would need a trust prompt. Claude sees
  each one's name and description, and reads its steps only when it uses it.
- **Fewer calls.** `find` turns names into ids (stores, brands, and menu items
  with `products`) in one call; `sales_stats` with `compare` returns the period
  before too. Answers drop empty fields.
- **The console's memory.** Reads go through the console's own query cache
  (the same entries its pages fill): the same question within a minute, or
  data already on screen, costs no network call. A period's end is rounded to
  the minute so it can be. It's memory only, never written to disk, and
  cleared at sign-out. Changes clear it; `refresh: true` skips it.
- **No tool search, no bundled skills.** The console session runs with
  `ENABLE_TOOL_SEARCH=false` (its tools there from the start, not a
  ToolSearch step each message) and `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`.
- **Settings passed explicitly.** `claude_send` passes each session's
  `.claude/settings.json` with `--settings` (and the console's tools with
  `--allowedTools`): Claude Code ignores a folder's own settings until its
  trust prompt is accepted, which never happens for the app's folders.
- **A conversation per topic.** Each message is sorted by its words
  (`topicOf` in `consoleClaude.ts`, no model involved) into trade, menu,
  stores, settings or general. Each topic keeps its own Claude Code
  conversation (`upskale.claude-console-threads`) and only that one is
  resumed, so a trade question never resends the brand edits before it. A
  short follow-up ("yes", "and yesterday?") stays in the last topic; with no
  clear words, the page decides. The panel still shows one timeline, each
  message tagged with its topic. "+" starts every topic afresh, and a topic
  whose conversation Claude Code no longer has starts again by itself.
- **Going where the question is.** When a message clearly belongs to a topic
  and the person is on another's page (a stats question from a brand's menu),
  the console opens that topic's page first (`topicPath`: the overview, the
  brands, the stores, or the ordering settings), and the note Claude gets
  names that page. A message about the store or brand open ("this store",
  "here": `aboutWhatsOpen`) stays where it is, or the overview would lose it.
- **Comparisons are like for like.** `sales_stats` with `compare` moves the
  period back by whole days (`previousPeriod`): today so far against yesterday
  up to the same time, never against yesterday's evening.

### Approval cards

Each change's card says what it is (`CHANGE_TITLES`) and names what it touches
(`namesBehind`), with money in the store's or brand's currency (`changeLines`),
so nobody approves an id. A charge, till, delivery place or ingredient is only
listed under its store, so those tools take `store_id` too. A delete of
something that can't be found is refused before the person is asked.
