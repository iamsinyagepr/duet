# Upskale Studio: dashboard UI implementation plan

Date: 13 October 2026.
Status: UI milestones 1-4 implemented. See IMPLEMENTATION.md for shipped behavior and verification.

Follow-up implemented: the user requested local language checks, syntax highlighting, Docs/References, toolbar preview settings, a full-height no-scroll device and source-driven previews. The local parser/registry/renderer now handle authoring previews. Server compilation and authoritative release validation remain deferred. Earlier fixture-only language below records the original UI milestone; IMPLEMENTATION.md describes the current behavior.

## Intended outcome

A signed-in user can enter Upskale Studio from the dashboard, create a component project from an example, edit its `.duet` source, inspect a fixture preview, change preview options, save a local draft and review local revisions. The design should feel like a focused authoring workspace, with clear panels and real local interactions.

The supplied plans describe two products: component authoring in Studio, and store-owner layout editing. Prioritize component authoring here. The current storefront prompt console continues to serve existing stores. A new store-owner layout inspector is a separate follow-up UI milestone, rather than a rewrite bundled into this pass.

## Dashboard integration

Add **Studio** to `ACCOUNT_NAV` in `src/routes/app.tsx`. Recommended routes:

| Route | Screen |
| --- | --- |
| `/app/studio` | Studio projects and recent drafts |
| `/app/studio/new` | Create project / choose starting example |
| `/app/studio/projects/$projectId` | Component authoring workbench |
| `/app/studio/catalog` | Example component and template catalog |
| `/app/studio/library` | Locally added examples and saved projects |

All routes remain under the existing authenticated `/app` shell. The editor uses the available main area edge to edge, with the dashboard rail collapsible for more space. Do not add a new login flow or remove existing tenant gates elsewhere.

Use an optional organization/store context selector for future installation and real-data preview. Fixture authoring requires neither a live tenant connection nor tenant admin credentials. Account-level placement is recommended because authored components can be reused across stores.

## Screens and interactions

### 1. Project hub

- Recent drafts, component/template type filters, search, sort by modified time and clear empty states.
- Create, rename, duplicate, open and delete a local project.
- Start from Blank, Product Card, Product Collection or Drawer Navigation. Example sources come from DSL_SPEC section 9.
- Template examples: Classic Food, App-like and Minimal Menu, matching the overall plan.
- Show a small persistent label explaining that drafts are saved on this device.

### 2. Authoring workbench

```mermaid
flowchart TB
  Toolbar["Project name ? draft status ? save ? history ? review"]
  Toolbar --> Explorer["Left: files / example outline / reference"]
  Toolbar --> Editor["Center: .duet editor"]
  Toolbar --> Preview["Right: fixture preview"]
  Editor --> Problems["Bottom: problems / output / version details"]
  Preview --> Controls["Variant ? options ? fixture ? device ? theme"]
```

Suggested desktop proportions: 220px navigator, flexible editor, 340?480px preview. Panels have independent scrolling and a draggable editor/preview divider. Keep the toolbar and editor status bar visible within the available dashboard viewport.

- Toolbar: project name, component kind, local save state, save, source export, history and Review release.
- Navigator tabs: Files, Outline and Reference. Files are deliberately limited to the project's `.duet` source and editable metadata in this pass; avoid a general-purpose executable-code filesystem.
- Editor: CodeMirror 6, line numbers, undo/redo, find/replace, bracket matching, source-size meter and cursor position. Lazy-load the workbench and editor packages.
- Preview: device presets, zoom-to-fit, light/dark switch, variant selector, typed option controls and fixture selector.
- Bottom drawer: Problems, Checks and Revision details. Show that compiler checks are unavailable until the language service exists; an absent compiler is not a successful validation result.
- Tablet: navigator and inspector become drawers; allow switching between editor and preview.
- Phone: project browsing and read-only source/preview, matching the editor plan's intended scope.

### 3. Fixture preview

Build platform-owned React previews of the initial examples and templates. Source text is stored and displayed as data; it is never executed.

- Product Card: vertical/horizontal variants, optional image/description, long name, discount, unavailable and required-selection cases.
- Product Collection: grid/list/carousel examples with 0, 1 and 12 items initially; a large-list fixture is useful for later performance checks.
- Navigation: topbar/drawer/bottom tabs, with keyboard-operable preview controls.
- Use customer-facing `display_price_cents` and store currency in fixtures.
- Changing fixture, device, variant and supported options updates the example preview immediately.

The preview is an **example preview**, not a compiler for arbitrary edited `.duet`. If source changes, display ?Source changed; example preview has not been compiled.? Keep this state distinct from a real compiled preview.

Begin with scoped, platform-owned fixture components. Keep a PreviewAdapter boundary so the real DefinitionRenderer and same-origin iframe protocol can replace this without changing the workspace. Source maps and click-to-source are future service features; a prepared example outline can navigate known source ranges, clearly identified as example metadata.

### 4. Drafts, history and review UI

- Autosave local drafts after approximately two seconds idle; show ?Saved on this device? rather than cloud-save claims.
- Local revisions, read-only revision view, source diff and restore-as-new-revision.
- Export `.duet` source so a user can retain their work even when browser storage is unavailable.
- Metadata panel: name, kind, description, variants and draft listing information. Keep this as form data; do not silently rewrite DSL source without a parser.
- Review release opens a dialog with manifest information, screenshots/fixture selection and the planned checks.
- Server compile, authoritative checks and submission remain unavailable. Do not create fake published versions, approvals, purchases or deployed storefronts.

### 5. Catalog and library UI

- Search/filter example components and templates by kind and tags.
- Detail view with preview, variants, description and example version information.
- ?Add example to library? and ?Create local draft? work locally.
- Price, licensing and publisher information can have deliberate empty/example states. Purchase, install-to-live-store and payout actions remain unavailable until their services and policies exist.
- This is a secondary milestone after the authoring workspace, not a prerequisite for its first usable version.

## Code organization

```text
src/routes/app.studio.tsx
src/routes/app.studio.index.tsx
src/routes/app.studio.new.tsx
src/routes/app.studio.projects.$projectId.tsx
src/routes/app.studio.catalog.tsx
src/routes/app.studio.library.tsx

src/components/studio/
  StudioHome.tsx
  NewProjectDialog.tsx
  StudioWorkspace.tsx
  StudioToolbar.tsx
  ProjectExplorer.tsx
  CdslEditor.tsx
  PreviewPane.tsx
  PreviewControls.tsx
  ProblemsPanel.tsx
  VersionHistory.tsx
  ReleaseReviewDialog.tsx
  Catalog.tsx

src/lib/studio/
  types.ts
  exampleSources.ts
  fixtures.ts
  workspaceReducer.ts
  repository.ts
  localRepository.ts
  previewAdapter.ts
  languageService.ts

src/styles/studio.css
```

Use existing Button, Modal, Card, theme tokens, toast and icon conventions where they fit. Do not inherit the landing page's galaxy animations in the authoring workspace.

`StudioRepository` handles projects and local revisions; a local adapter implements it now. `StudioLanguageService` describes future analysis/completion/formatting, with an explicit unavailable state now. `StudioPreviewAdapter` distinguishes fixture previews from compiled definitions. These boundaries allow later API integration without rewriting screen components.

Use a workspace reducer for selection, active file, source, panel visibility, preview settings, dirty state and local revisions. Use IndexedDB for project source/revisions and localStorage for small UI preferences. Partition records by the authenticated account ID and schema version; handle unavailable storage with an in-memory fallback, a truthful save status and export.

## Editor dependency decision

Follow the supplied editor plan's CodeMirror 6 choice with `@uiw/react-codemirror`. The current React wrapper documentation confirms CodeMirror 6 and React integration: https://github.com/uiwjs/react-codemirror.

Verify and pin compatible package versions when implementation starts. Keep a single version of CodeMirror state/view packages and check dependency duplication. Implementation pins the wrapper and direct CodeMirror packages. Run npm run studio:check-editor to verify a single state/view installation.

There is no `cdsl-core` in this checkout. Do not create a second ad-hoc DSL parser or independently maintained constructor registry just to simulate production diagnostics. Initial source editing can be plain text with editor utilities; semantic highlighting, completion, canonical formatting and real diagnostics attach through the shared language service later. Reference/example data is descriptive UI content, not a substitute compiler registry.

## Delivery order and acceptance criteria

| Milestone | Deliverable | Acceptance |
| --- | --- | --- |
| UI 1 | Dashboard entry, project hub, creation flow and workspace shell | Signed-in user opens Studio, creates an example and navigates into a full-height workbench. |
| UI 2 | Code editor, preview controls and fixture rendering | Source editing, undo and search work; all supported variant/fixture/device changes visibly update examples; arbitrary source is never executed. |
| UI 3 | Local autosave, revisions, diff, restore, reference and review dialog | Refresh preserves drafts for the current account; revisions restore safely; unavailable storage is visible; review never invokes production publishing. |
| UI 4 | Catalog/library, responsive refinement and accessibility | Browse/add examples, keyboard navigation and light/dark modes work; tablet panels and phone read-only views remain usable. |

Build UI 1?3 as the first coherent implementation. Add UI 4 after the authoring path is stable. Keep real frontend interactions working rather than filling every action with a success toast.

## Verification

- TypeScript and production build when execution permissions allow.
- Targeted state/storage checks: create/duplicate/restore, account partitioning, refresh recovery and storage failure behavior.
- Browser flows: create project ? edit ? save locally ? refresh ? change preview controls ? view/restore a revision.
- Keyboard-only navigation, editor focus escape, dialog focus return, meaningful labels and status announcements.
- Desktop, tablet and phone layouts in both themes; sample data with missing fields and long labels.
- Confirm Studio opens without Firebase, Railway preview or tenant-menu requests. Existing dashboard authentication requests are still expected.
- Confirm no compiler/AI/publish/payment requests originate from prototype actions and no Studio source appears in logs.

## Production features deferred

Shared DSL parser/checker/compiler/registry, worker language service, actual source-driven rendering, generated autocomplete/hover/formatter, server drafts and concurrency, publisher/reviewer authorization, authoritative publish checks, source maps, AI layout edits, entitlements, payments, payouts, store installation and deployment.

The language/package/worker phases in STUDIO_EDITOR_PLAN remain a later implementation track. This UI-only plan does not claim their production acceptance criteria have been met.


Implemented follow-up: Storefront app starter based on the existing nine-route storefront-template flow. Studio now exposes a persistent page selector, individual page sources and a shared header, interactive local checkout/order/address/account examples, and full-app revision/export handling. Live SDK integration and compilation/deployment remain deferred under the UI-only scope.


Workspace follow-up implemented: device previews now scroll vertically at a scale determined only by available width. The left navigator has Pages/Files and Outline; references are available through the searchable Docs popup and full Docs page. The desktop Editing page row and the workspace Context row were removed. Context lives inside Preview settings, and the desktop page navigator supports pointer/keyboard resizing with a saved width preference.


Latest requested follow-up implemented: realistic device frames/status bars with fixed screen ratios; location and store-selection routes for multi-store clients; read-only live catalogue loading through the storefront SDK plus tenant directory/Places adapters; native browser context menu, Tab indentation/completion and named-parameter suggestions; editable shared component source compositions, including a declarative StoreMenu. Live backend writes, SDK deployment and marketplace publishing remain deferred.
