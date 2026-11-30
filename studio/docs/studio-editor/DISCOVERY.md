# Upskale Studio discovery

Date: 13 October 2026.
Scope requested: plan an implementation inside the existing dashboard, UI only.

## Sources inspected

- `../upskale editor plans/plan.md`: layout customization, component Studio, templates and marketplace.
- `../upskale editor plans/DSL_SPEC.md`: draft Component DSL, `.duet` source, kinds, fixtures, limits and diagnostics.
- `../upskale editor plans/STUDIO_EDITOR_PLAN.md`: CodeMirror editor, language service, preview, versions and review workflow.
- Current routes, dashboard shell, account types, legacy builder, storefront console, theme and package scripts.

The source documents remain unchanged. This implementation plan narrows their full production scope to a frontend prototype.

## Current application

| Area | Finding | Consequence |
| --- | --- | --- |
| UI stack | React 18, TypeScript, Vite 6, TanStack Router and Query, Tailwind 4 | Add normal file routes and lazy-loaded React components in this application. |
| Dashboard | `src/routes/app.tsx` supplies the authenticated shell, rail, mobile drawer and account loader | Reuse the existing session checks and shell. |
| Navigation | Instance sections and account navigation are separate lists | Account navigation can expose a reusable Studio independently of a selected instance. |
| Instance layout | `app.$business.instances.$instanceId.tsx` supplies tenant context and a padded content container; `/builder` receives an edge-to-edge exception | An account-level Studio avoids requiring a tenant login or squeezing the editor into this container. |
| Existing builder | Hidden `/app/$business/instances/$instanceId/builder` route, DESIGN JSON, Firebase persistence, separate preview URL | It is a different model from the planned declarative DSL. Build the new Studio in its own modules. |
| Existing storefront console | Instance storefront detail route calls real prompt, rollback and publishing APIs | Preserve this production workflow. Studio prototype actions must not call these APIs. |
| Preview discrepancy | The overall plan mentions Sandpack; current console explicitly uses a separate Railway preview after abandoning a previous Sandpack implementation | Use a local fixture preview for this UI pass. Reassess production rendering separately. |
| DSL foundations | No `cdsl-core`, language service, ComponentDefinition renderer or Studio modules found in this checkout | Semantic diagnostics, arbitrary-source preview and formatter cannot be claimed as working frontend features yet. |
| Editor dependency | CodeMirror is not installed | Introduce CodeMirror 6 when implementing the editor milestone; verify exact versions then. |
| Theme | `tokens.css` and `lib/theme.ts` support both themes | Studio chrome and editor styling must follow the existing theme. |
| Authorization | Account identity and owner/admin/member business membership exist; no publisher/builder role found | Keep existing authentication. Defer production author/reviewer permissions. |
| Checks | Build and TypeScript scripts exist; no test runner configured in package scripts | Plan targeted interaction/browser checks; introduce a small test setup only for necessary state/storage tests. |
| CSP | No explicit CSP found in inspected frontend files | Hosted response headers and backend policy remain unverified. |

## Recommended placement

Use `/app/studio` in account navigation, with an optional store/organization context inside the workspace. Component authors can reuse their work across stores. Installation into a store later belongs to the instance/storefront context.

This is a proposed product choice for the UI plan. An instance-only placement remains possible if each business should own an entirely separate authoring library.

## Implementation boundary

This task creates planning documents only. No Studio routes, dependencies or backend integrations have been introduced. Existing landing-page edits are unrelated work already present in the checkout.
