# Upskale Studio decisions

Date: 13 October 2026.

## Established by the current request

- Studio belongs inside the existing dashboard.
- Scope includes the Studio UI and explicitly requested read-only storefront SDK live preview. Backend writes, deployment and publishing remain deferred.
- Existing React/TanStack/Vite application is the target checkout.

## Defaults adopted for this implementation

- Account-level Studio navigation, with optional store context in the workspace.
- Component authoring first; catalog/library next; store-owner layout inspector as a separate follow-up.
- CodeMirror 6, consistent with the supplied editor plan.
- Desktop and tablet authoring; phone browsing/read-only preview.
- Existing light/dark themes, English UI, local drafts and prepared fixtures.
- No telemetry or source upload in this UI pass.

These defaults are implemented in the local authoring UI. They are not decisions about production marketplace policy.

## Deferred until backend/compiler work

- Account vs business ownership of published components, and who may author or review them.
- Canonical DSL token names, breakpoints, icons, file extension and derived field rules.
- Shared package placement, API ownership, hosted CSP/iframe constraints and storefront integration.
- Buyer source visibility/editing, version pinning and licensing.
- Marketplace pricing, merchant of record, payment provider, revenue share, refunds and payouts.
- AI provider, usage allowance and cost controls.
- Asset policies and external-link policy.

No answers to these are required to build the local authoring UI described in UI_IMPLEMENTATION_PLAN.md. They are required before enabling their corresponding production behavior.


The storefront SDK currently exposes store/menu reads, but does not include store-directory or Places methods. Studio uses verified tenant GET routes for those reads. Moving this adapter into a future SDK release remains a package ownership follow-up, not a blocker for the requested preview.
