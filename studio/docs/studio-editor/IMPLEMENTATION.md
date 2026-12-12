# Upskale Studio UI

Implemented 13 October 2026 inside the existing authenticated dashboard.

## Open Studio

Choose Studio in the dashboard rail, or visit /app/studio after signing in.

- Projects: search, filter, sort, create, rename, duplicate and delete.
- New project: eight component/template starting points. The three worked component sources are copied from DSL_SPEC section 9.
- Workbench: CodeMirror 6 .duet syntax highlighting, catalog completions, local diagnostics, undo/redo, search/replace, cursor/source-size status, Files/Pages, Components and Outline, editable local name/description and source export.
- Desktop: independent scrolling panels, keyboard/pointer resizing for the page navigator and editor/preview divider and existing collapsible dashboard rail. Tablet: navigator drawer and source/preview switching. Phone: source/metadata are read-only.
- Live source preview: the selected source variant renders declarative widgets using fixture data. The icon-only Preview settings button in the preview header opens a dropdown with Context, device/theme/fixture selection and actual source-declared options. Phone (375 x 812), tablet (768 x 1024) and desktop (1200 x 750) frames retain their device ratio with status/browser chrome. Only the hardware frame scales to the available area; page content scrolls inside its screen. Carousels use item paging controls.
- Docs: searchable References with parameter tables, usage examples, tokens, data bindings and copy buttons. The workspace Docs button opens a searchable popup with these same references, keeping the current editor open.
- Local revisions: source comparison, saved-source view and restore as a new revision. A dirty draft is checkpointed before restoring.
- Catalog/library: browse/search examples, view interactive details, add/remove local library entries and create local drafts.
- Release review: local manifest and real source-size check; authoritative checks and submission remain unavailable.

## Storage and service boundaries

LocalStudioRepository stores versioned account-scoped snapshots in IndexedDB (upskale-studio / accounts). Idle autosave runs after about two seconds, with up to 50 revisions per project. Source is limited to 65,536 UTF-8 bytes. Validation checks source, preview and revision shapes when loading/saving.

When IndexedDB fails, the repository retains the current snapshot in memory. The UI shows a storage notice and session-only save state. Export remains available. These drafts are local to the browser; they are not cloud backups. Cross-tab synchronization and concurrent editing are deferred.

The live renderer reads a bounded local Duet AST; it never evaluates JavaScript. The local registry supplies documentation, constructor/parameter checks, tokens and completion choices. Syntax checks also cover scopes, aliases, option bounds and part cycles. Invalid source shows editor diagnostics and an explicit preview error.

The source adapter parses variants, defaults, parts and widget trees. Supported local expressions include interpolation, null fallback, conditional/arithmetic operators, indexing and the documented pure functions. Platform-owned React handles layout, text, images, actions, drawers, tabs, collections and the local product-card embed. Actions affect only fixture UI state.

Fixture images remain local illustrations. Live catalogue images use returned public HTTP(S) URLs. Uploaded assets, live order/auth mutations and server compilation are not connected. The three earlier template sources remain minimal section starters; the project workbench displays their actual source rather than the larger illustrative compositions used in the catalog.

Name/description forms remain separate from source headers. Current kind, variants and outline are now read from the source AST. Server full type/manifest/accessibility checks and canonical compilation remain deferred; local checks must not be treated as release approval.

StudioRepository, StudioLanguageService and StudioPreviewAdapter define the boundaries for later services. Compiler, AI, Firebase, deployment, publishing and payment requests do not originate from Studio. The requested live data mode performs catalogue and directory reads only. The parent dashboard still uses its existing authentication loader.

## Verification

- npm run typecheck
- npm run build
- npm run test:studio: seventeen regression checks covering save races, restoring reducer state, UTF-8 byte limits, bounded diffs, storage isolation/fallback, all source examples, diagnostics, expressions/interpolation, edited defaults and bounded/cyclic source.
- npm run studio:check-editor: one pinned installation each of CodeMirror state and view.
- npm run test:studio:browser against a running local preview. This optional script requires Playwright Core and Chromium. Set STUDIO_PLAYWRIGHT_PATH to an existing Playwright Core installation if it is outside node_modules. STUDIO_PREVIEW_URL overrides the default http://127.0.0.1:5173. Screenshots go to the system temporary directory unless STUDIO_QA_ARTIFACTS is set.

Browser checks mock only /v1/me in an isolated QA browser context. They cover live source text/color/layout/default changes, syntax highlighting, diagnostic navigation, Docs, dropdown options, scrollable device previews, all starting sources, create/edit/undo/search, autosave/refresh, oversized insertion, revision diff/restore, export contents, project/library actions, account partitioning, storage fallback and desktop/tablet/phone layouts. No auth bypass is added to production code.

The production build retains the application's existing large-main-chunk warning. Studio's editor/workbench is a separate lazy chunk.

## Deferred

Authoritative shared DSL compiler/SDK registry/worker, full semantic type checking, canonical formatter, production DefinitionRenderer/iframe integration, source maps, server drafts, shared collaboration, production marketplace/review/entitlements/payments, live-store installation and deployment, and the store-owner layout inspector.


## Storefront app starter

The eleven-page Storefront app template extends the local `client apps/storefront-template` flow with select location (`/select-location`) and select store (`/select-store`), then menu (`/`), product options (`/product/$productId`), cart, checkout, order history, tracking (`/orders/$orderId`), account, addresses and reset password. It is available directly from the Studio home page, New project and Catalog. SharedHeader is a reusable component with an explicit call in each starter page. No external source files, environment values, credentials or API requests are copied into Studio.

The compact, resizable navigator App pages list opens each source file independently. Navigator replaces the Editing page dropdown at every screen size. On phones, the Actions dropdown contains workspace navigation, Docs, Config, preview settings, live data, exports and revision history. Projects is in the bottom bar. The preview fills the available width and height without a simulated device frame; desktop and tablet retain device previews. Context is inside Preview settings and its former workspace row is removed. Edits remain in the same draft when switching pages; clicking preview navigation selects the relevant page source. Source diagnostics and outline refer to the selected document. While editing a component, Preview target switches between the component and the most recently selected page.

Storefront constructors in Docs configure platform-owned local flow widgets. Headings, labels, column count and example delivery fee can be edited through Duet, and widgets can be combined with ordinary layout/content constructors. Product selection includes required choices, nested groups, selection limits and pricing. Cart quantities, pickup/delivery checkout, optional account details, order status controls, addresses and password reset forms are interactive local examples. Passwords are discarded, and customer/cart/order/address state is only in preview memory; refresh resets it.

Optional `pages`, `entryPageId` and `shellSource` fields extend existing account-local schema version 1 without replacing legacy component drafts. Each file is limited to 64 KB, with at most 20 uniquely identified/routed pages and 512 KB of app source in total. The legacy project source mirrors the entry-page source. Creation, save, duplicate, revision capture and full revision restore include every page and the shared shell. History can compare each page separately; release review checks all sources. Export app bundle downloads a `.studio-app.json` manifest and all Duet sources for future runtime integration. This is an editable UI starter with optional SDK catalogue reads; compilation/deployment remains deferred.

`npm run test:studio:app-browser` uses the same optional Playwright configuration as the component browser script. It checks the eleven-page starter, independent live edits, nested add-on validation, full checkout/tracking flow, address/account/reset forms, full-app save/export/restore, discarded passwords, responsive page selection and full-height scrollable previews. Only the isolated QA session request `/v1/me` is mocked.


## Devices, multi-store flow, component sources and live preview

Location selection supports example address search, live Places predictions/details when connected, and an interactive Leaflet/OpenStreetMap map with pin/centre selection and coordinate fields. Store selection searches by query and selected coordinates. The new starter begins at location selection. Existing Storefront drafts gain the missing pages without replacing edited menu sources or their entry route.

Select an editable component call in the source and use Make unique in the Components navigator to create a separate local component source for that call. StoreMenu starts with a complete declarative menu composition (headings, grid, products, images and actions). Other flow widgets begin as editable compositions that include the original widget. A component's own same-named call uses the original flow widget; cross-component nesting remains bounded. Page arguments override component defaults, and source-option preview controls can override these for inspection. Save, revisions, restore, release-size checks and app export include component sources. Tokens, live catalogues and connections are not included.

Use Live storefront data in the phone Actions menu or its icon in the larger-screen preview header to enter the tenant API base URL and store ID or slug, then Load live data. The installed `@sinyagepr/storefront-sdk@1.0.0` reads `/api/v1/stores/{id}/menu`. It does not expose directory or Places methods, so a narrow read adapter uses the verified tenant GET routes `/stores?q=...&latitude=...&longitude=...`, `/places/autocomplete?input=...` and `/places/details?place_id=...`. The optional tenant customer token is sent only to Places. Dashboard credentials are never reused. Catalogue/directory reads use no token. Browser CORS still applies. A catalogue timeout and request generations prevent indefinite loading and stale UI updates.

Only public store/product fields and normalized nested choices reach the renderer. Prices use display_price_cents and the selected store currency. Switching stores resets the preview cart. No live orders, signups, password resets, address mutations or payments are submitted. API URLs and optional tokens are held in tab memory, rather than project snapshots or exports. Use fixtures disconnects the live session. Map tiles come from OpenStreetMap with attribution.

The editor leaves the native browser context menu available. Tab accepts an active completion or indents, Shift+Tab outdents, and Escape then Tab exits focus according to CodeMirror's accessibility behavior. Parameter-key completion follows the enclosing constructor and excludes existing keys; value completion continues to offer constructors, tokens and bindings.

`npm run test:studio:live-browser` intercepts tenant reads in an isolated browser context. It verifies actual SDK menu requests, currency/add-on rendering, authenticated Places reads, directory queries, component customization/save/history and all three frame ratios/status bars. It checks that no live writes occur and connection details are absent from snapshots. Real-tenant availability is not asserted without user-supplied connection settings.


## Formatting and Docs popup scrolling

The source file header includes Format, also available with Shift+Alt+F. Formatting uses the existing local parser and changes whitespace with two-space indentation. Comments, raw strings, interpolation and expression tokens are preserved. It applies as one undoable editor transaction and keeps the caret on its token; invalid/incomplete syntax or output exceeding 64 KB leaves the document unchanged. Phone source views remain read-only. This is a local authoring formatter; the authoritative shared DSL formatter remains deferred.

Preview settings now lives in the preview header as an accessible icon button. The menu is anchored to the button in a portal, so editor/device panel clipping does not hide its controls. The searchable Docs popup has a fixed modal height with independently bounded category and reference scrollers. Wheel input over reference text, tables and code examples scrolls the content, including on phone layouts.


## Project components and explicit header placement

The Components navigator tab supports creating named components and customizing platform flow widgets. Names begin with a capital letter, contain letters/numbers and are unique within a project. Built-in names are reserved; Make unique generates a new component name for an editable platform widget. The component's declared options are available as call parameters, with matching constructor/parameter completion and local diagnostics. Cross-component calls render in the preview; cycles are reported. Components can be edited directly and previewed alone or inside the selected page.

Shared Header lives in this tab as SharedHeader. Its source includes editable brand/navigation buttons, rows, spacing and divider rather than an opaque header widget. Place SharedHeader() inside any layout, omit it on pages that do not need navigation, or use Place on a page to move it to the top or bottom. Existing arguments and adjacent comments are retained. New templates place it explicitly; legacy shell sources are migrated while keeping their edited content. shellSource mirrors the header for compatibility with existing revisions/exports and is no longer rendered implicitly after migration.

Pages shows names without visible route paths; a tooltip retains the route for inspection. Live storefront data has its own icon button and dialog in the preview header. Configuration fields survive closing/reopening the dialog within the tab, and stay outside saved project data.

npm run test:studio:components-browser verifies creating/editing custom components, dynamic name/parameter suggestions, page argument overrides, detailed header editing and movement, component/page previews, persistence, revisions and export, plus the separate live-data dialog and compact Pages list.

Component-only projects also retain their reusable definitions in history and export a .studio-components.json bundle containing the primary source and its components.


## Hover references and Flutter-style layout authoring

Hover over a constructor name to open a scrollable reference card with its description, parameter types/requirements and usage. Built-ins and project components use the same registry as completion and diagnostics. Custom examples include their option defaults. Strings and comments do not trigger component cards, incomplete source remains hoverable, and cards close when source changes. Tooltips attach outside the editor's clipped panes.

Stack/Positioned add relative-to-stack overlays, signed offsets, opposite-edge stretching, parent alignment and clipping. SizedBox supplies explicit width/height bounds. Flex adds Axis.horizontal/vertical and Flutter-style main/cross alignment and main-axis sizing; Row/Column accept these same alignment aliases while preserving the existing align/justify controls. Expanded fills a weighted allocation; Flexible supports loose/tight fitting, and Wrap uses spacing/runSpacing and run alignment. Existing Layers/Layer remains available for anchored overlays. The local web preview models these layouts; production Flutter compilation remains deferred. Give vertical flex or positioned-only stacks finite height constraints instead of relying on the scroll viewport to provide them.

The shared registry generates Docs, hover cards, completions and local layout checks. Checks reject invalid parent placement, over-constrained Positioned axes, negative dimensions and invalid flex factors. npm run test:studio:layout-browser verifies actual preview geometry, flex ratios/loose fit, wrapped runs, built-in/custom hover cards, suppression inside strings, positioning completions and Docs.


## Fixed bottom navigation and compact hover cards

Use `Scaffold` as the page root. Its optional `appBar` and `bottomNavigationBar` occupy their own fixed rows; `body` fills the remaining device height. Put a `ScrollView` in `body` so long menus scroll independently of the navigation. The layout uses the selected device's content height, excluding its status and home bars, and does not force the outer device viewport to scroll. Existing pages retain their ordinary scrolling behavior.

`ScrollView` supports vertical scrolling by default and `direction: Axis.horizontal` for wide content. Its `label` names the keyboard-focusable scroll region. Give it finite height through `Scaffold.body`, `SizedBox`, or `Expanded` in a bounded vertical flex layout. The `viewport.width` and `viewport.height` bindings expose the device content dimensions in expressions and completion.

[BOTTOM_NAVIGATION_EXAMPLE.duet](./BOTTOM_NAVIGATION_EXAMPLE.duet) is a complete replacement for the Storefront starter's Menu page: a fixed store heading, independently scrollable product menu, and Menu/Orders/Cart/Account navigation. Navigation is declared in that page's source; use a reusable project component and place it in other page Scaffolds to show it throughout the app.

Hover references now use a 320 px wide card capped at 260 px (or 40dvh), with a compact heading and parameter table. Descriptions use two visible lines, and the full parameters and usage remain accessible by scrolling the card. Docs retains the full reference view.

The 28 state checks include the ready-to-paste example, required Scaffold body, horizontal scrolling and viewport bindings. The layout browser check verifies footer placement before/after scrolling on all three devices, independent horizontal scrolling, outer viewport geometry, the example's actual menu and Cart navigation, and compact hover bounds.


## Current preview route

`currentRoute()` returns the selected preview page's path (for example `/cart`), and `isCurrentRoute(Route.cart)` tests a token or exact path. Route.home aliases menu. Product/order paths include URL-encoded selected IDs; without a selected ID they retain the declared `$parameter`. Token checks without an ID match their page; parameterized Route.product/Route.order calls match a specific selection. The `route.path`, `route.pattern` and `route.pageId` bindings expose the resolved path, declared path template and page ID.

Route context follows page selection, navigation actions and the selected page while inspecting a reusable component. Component-only previews begin at `/` and inspect local Navigate targets. These helpers describe the preview, never the dashboard URL. Conditional `onTap` actions are resolved when clicked; route changes alone do not execute actions. Completion, hover and searchable Docs include both methods. The bottom-navigation example uses isCurrentRoute for its active Menu appearance.

State tests cover aliases, exact/template paths, dynamic IDs, custom paths, fallback and argument validation. The layout browser check covers reuse inside SharedHeader, conditional navigation and active styles after page selection/navigation, a real product path, Docs and completion.


## Definition navigation and user-created pages

Ctrl+left-click a component constructor in the source editor (Cmd+click on Mac) to open its project definition. Supported Storefront widgets create a bounded editable definition on first use. Existing page/source edits remain in the draft when switching. Plain clicks, strings/comments and the native context menu retain their usual behavior. Constructors without editable source open a searched Docs popup. The Components tab continues to provide direct source navigation.

Add page in the navigator creates a named source and unique page ID/route. Pencil buttons edit a page's name and route without rewriting its Duet or changing its ID. Use as start page updates the entry source consistently for save/history/export. Routes accept static segments and whole-segment parameters such as `/offers/$offerId`; duplicate or equivalent patterns, invalid paths, more than 20 pages and source limits are rejected. Adding a page to a component-only project preserves the original source as Main at `/` and expands the project into an app draft.

Use `Navigate(to: "/offers")` for custom pages. Concrete dynamic paths such as `/offers/summer` resolve to the declared page, preserve decoded parameters in preview memory, and expose the resolved path through currentRoute()/route.path. Static routes take precedence over dynamic matches. Built-in Route tokens use the actual project's page routes, including edited paths. Unknown destinations display a preview notice. Selecting a page manually clears the concrete route parameters. No dashboard/browser navigation or network writes are performed.

The 31 state checks cover page additions, name/route edits, entry/source consistency, immutable drafts, conversion, route/size limits, static precedence and dynamic navigation. `npm run test:studio:navigation-browser` covers Ctrl/Cmd+click, ordinary-click/string suppression, editable widget customization, primitive Docs, page creation/validation, route editing, concrete dynamic paths, start-page persistence/export and conversion. Existing app and component browser checks cover the prior flow and authoring features.


## Complete Storefront SDK response bindings

The binding registry is generated from the installed `@sinyagepr/storefront-sdk@1.0.0` declarations, following all API return types and their nested/inherited response shapes, plus ErrorBody/ApiError and stream StatusEvent/DriverLocationEvent. It covers 23 response types, all declared properties, their exact types and optionality, pagination envelopes and recursive add-on structures. Request-only bodies are not response bindings; void-returning methods are documented as having no response body.

Run `npm run studio:generate-bindings` after an SDK update and `npm run studio:check-bindings` to detect schema, version, alias or method-return drift. The checked-in `sdkBindingSchema.ts` supplies local validation, typed ForEach alias inference, dotted/nested completion and Docs ? SDK responses. These fields are available on every page/component kind, rather than only within hard-coded product-card or collection contexts. Strings/comments continue to suppress suggestions, and unknown nested fields remain errors.

Catalogue bindings include store/stores, menu, categories/category, products/product and addonGroups/addonGroup/addon. Native SDK add-on properties (`min_select`, `max_select`, `options`, `child_group`) remain intact in source bindings; the flow widgets retain their separately normalized selection model. Store branding/contact/location/delivery/payment fields, category descriptions/order/activity and all product fields are preserved. `price_cents` remains vendor data: use `display_price_cents` for customer-facing prices and totals. Normalized flow products omit vendor pricing; their declared response data retains it for schema completeness.

Connecting live data performs the existing SDK menu read and optional SDK cuisines/deliveryOptions reads, all public and without a customer token. Optional reads have a short deadline and failure leaves empty cuisine data/null delivery options while preserving the menu. Menu categories, uncategorised products and nested groups/options are available directly. Extra undeclared response properties are dropped, image URLs are checked, and response depth/list/node counts are bounded. Connection and response data remain outside snapshots/exports.

Customer/order fixtures include orders/order/ordersPage, orderItems/orderItem/orderAddon, orderEvents/orderEvent/orderHistoryPage, addresses/address/addressesPage and me/session. App preview orders and saved addresses map into SDK-shaped fields and update with the local flow. Component-only previews have examples. error/apiError, statusEvent and driverLocation illustrate error and event responses; real authenticated customer reads, auth/order/address writes and SSE subscriptions remain unconnected. session.token is always null and never receives a connection credential or dashboard session.

Cuisines/cuisine/cuisinesPage and deliveryOptions/deliveryPresets/deliveryPreset expose the public list/envelope and delivery responses. Lists and optional values can be empty/null. Use `??` and ForEach; for example, iterate menu.categories as c, c.products as p, p.addon_groups as g, and g.options as a. Typed aliases expose exactly the relevant SDK fields, including a.child_group.min_select. Error record fields support `error.fields["email"]` and null-safe dotted access; prototype properties remain blocked.

The 34 state checks verify all registered fields, nested aliases, dynamic completions, unknown fields, catalogue preservation, local flow projection, empty data, pagination, response bounds and credential exclusion. The live browser check verifies actual SDK public reads and rendering of contact/delivery/category/nested add-on/cuisine/preset fields, typed alias completion, searchable response Docs and absent credential bindings. Existing editor checks cover starters, formatting, diagnostics and authoring/persistence behavior.

Live catalogue errors populate error/apiError with the SDK error code, message, HTTP status and validation fields. Successful live previews expose null for these bindings. Fixture mode retains example error bodies.


## Inputs, search and local forms

Declare `StringState`, `NumberState` or `BoolState` in a definition's `states` list. `TextField`, `SearchField`, `Checkbox` and `SelectField` bind to a declared `state`, or use a `name` and optional initial `value` inside a `Form`. Text fields support text, email, password, telephone, URL and number types; `rows` adds multiline input. Select options use `SelectOption` and may be produced by `ForEach`. Each reusable component instance owns its state and named forms independently. Labels, keyboard operation, clear buttons, helpers, inline errors and first-invalid-field focus are included.

`search(items, query, fields)` filters a bounded collection by case/accent-insensitive terms across string, number and string-list fields, including safe dotted paths. `filter(items, field, value)` selects exact matches. These functions preserve the source item's binding type for typed ForEach aliases. `StoreMenu(query: state.query)` applies the same local search to the current preview catalogue, including connected live data, and displays an empty-results message. Search performs no additional server request.

`Form(id: ..., child: ..., onSubmit: ...)` validates enabled fields before running its submit action. Supported rules include required values/checkboxes, email/URL format, numeric ranges and text lengths. Read `form.values`, `form.errors`, `form.valid` and `form.submitted`; field callbacks expose `input.value`, `input.name` and `input.checked`. The editor suggests declared state names, form fields, event bindings, constructors, parameters and input types. Registry entries provide searchable Docs and hover usage.

`SubmitButton` and `ResetButton` provide native form controls, including Enter submission. `SubmitForm()`/`ResetForm()` target the closest form, including within submit/reset callbacks; supply `form: "contact"` to target a form in the same component instance. `SetState` updates typed local state, `Actions(actions: [...])` runs ordered actions, and `ShowMessage` displays a preview notice. Recursive submission/reset is guarded. Reset restores initial values and clears validation/submission state.

[INPUTS_AND_FORMS_EXAMPLE.duet](./INPUTS_AND_FORMS_EXAMPLE.duet) is a complete source example with product search, text/email/number/multiline fields, fulfilment selection, required terms and submit/reset actions. Entered values exist only in preview memory and stay out of saved drafts, history and exports. Source/page/settings changes reset the preview. Submission currently runs local DSL actions; it does not send form data to a backend.

The 36 state checks cover the complete example, declaration/type/name/placement diagnostics, form/state/event completions, search/filter semantics and inference, safe paths, bounds and validation rules. `npm run test:studio:forms-browser` verifies live typing/filtering, empty results, validation/focus, button and Enter submission, ordered actions, submit-triggered reset and recursion guards, native select/checkbox controls, reset defaults, instance isolation, Docs, state completion and exclusion of entered values from drafts. Existing app/component browser checks and the production build verify the previous flow still works.


## Make unique

The Components navigator replaces the Customize component dropdown with a single `Make unique` button. Select an editable Storefront or project component call in the source first. The action copies its current definition to a new name such as `StoreMenuUnique`, replaces only the selected call's constructor name, preserves arguments/comments and opens the copy for editing. Other calls, pages and the original definition stay intact. Existing names receive a numeric suffix. Selecting the root `Component` declaration also duplicates its definition without changing its callers. Selecting an unrelated native widget does not silently copy the enclosing file.

Ctrl/Cmd+click continues to open shared definitions. Unique definitions use the same component registry, completion, preview, persistence, history and export as other project components. Page and component source limits still apply; syntax errors or invalid selections leave the draft unchanged. Phone editing remains read-only.

The 37 state checks cover immutable one-call detachment, preservation of arguments/comments/other pages/shared definitions, name collisions, missing optional metadata, platform-native wrappers, limits and reducer selection/dirty state. `npm run test:studio:unique-browser` verifies dropdown removal, selection and button availability, editable platform/custom copies, isolated edits, Ctrl+click, save/refresh and bundle export. The live-data browser check now uses Make unique when customizing its menu.


## Project config: colors, sizes and icon libraries

The workspace `Config` button opens a bounded, scrollable dialog with Colors, Sizes and Icons categories. Colors includes picker/HEX inputs for every Color token. Sizes configures Space, Radius, FontSize and icon Size tokens in logical pixels. Per-token Reset removes an override; Reset defaults clears all overrides and restores Material icons. Apply validates and saves dialog changes to the draft; Cancel/Escape leaves the draft unchanged. Existing source keeps its named tokens and literals.

Config is shared across project pages and reusable components. Named token values update the source preview directly, and palette overrides also style its controls. Preview CSS variables are scoped to the device/source content and source drawers; dashboard styling stays independent. Overrides apply to both preview themes; unspecified colors follow the selected theme. Fixed numeric layout dimensions and the device frame dimensions remain their declared values.

Icons defaults to Material, with Feather and Bootstrap alternatives. Each provides the same curated names, including existing navigation icons plus settings/location/heart/email/check. `Icons.cart` uses the configured default; `MaterialIcons.cart`, `FeatherIcons.cart` and `BootstrapIcons.cart` choose explicit styles. These namespaces are recognized by checks, suggestions and Docs. The Icons category offers search, glyph previews and copyable Icon usage. No extra dependencies, remote scripts or icon-font downloads are required.

Optional project `config` is validated by local storage and copied through appFiles for project duplication, revisions and restoration. Old projects without config retain their defaults. Bundle exports include config, and a component-only project with config exports a component bundle even when it has no reusable components, so its settings are preserved.

The 39 state checks include bounds/HEX/library/key validation, immutable config updates and file copies, storage round trips/rejection, scoped variables, all icon names/namespaces and explicit/default library selection. `npm run test:studio:config-browser` verifies actual computed colors/spacing/radii/text/icon sizes, default and mixed icon glyphs, Cancel/validation/reset, scrolling over dialog content, preview isolation, actions, saving/refresh/revision restoration and config-only bundle export.


## Editor block folding

Line-gutter arrows collapse and expand multiline calls, lists and block comments. Fold placeholders also reopen their hidden source. Matching ignores quoted strings, interpolation and comment delimiters, and completed inner blocks remain foldable while a file is being edited. Document-scoped caching avoids scanning the source separately for every gutter line.

Use Ctrl+Shift+[ / Ctrl+Shift+] to fold/unfold the current block (Cmd+Alt+[ / Cmd+Alt+] on Mac), and Ctrl+Alt+[ / Ctrl+Alt+] for all blocks. Folding changes only the editor view; source, preview and saved drafts stay intact. The editor remains mounted when its pane collapses, preserving its folds and undo history. Source navigation unfolds ranges covering the revealed cursor.

The 40 state checks cover nested ranges, delimiter suppression, multiline comments, incomplete source and mismatched brackets. Browser checks cover gutter clicks, nested/root folding, placeholder reopening, unchanged source/preview/dirty state, keyboard shortcuts and fold preservation across pane collapse/expand.


## Preview scroll gutters and themed scroll indicators

The preview device and all its descendant scroll areas hide native scrollbars and reserve no gutter space. This covers the outer viewport, nested vertical/horizontal ScrollViews, carousel regions and input overflow; source drawers receive the same treatment. Scrolling, focus and keyboard access remain enabled. The full-height workbench also removes the document's empty reserved scrollbar lane.

Scroll indicators elsewhere in the application use thin rounded thumbs, canvas tracks and theme-derived colors, including the editor, navigator and dialogs. Standard scrollbar properties and WebKit fallbacks follow the existing light/dark theme tokens. Preview rules override these application defaults.

Browser checks verify actual zero gutter width and hidden tracks on mobile/tablet/desktop previews, vertical and horizontal wheel scrolling, nested regions and light/dark indicator colors. Code-fold controls and keyboard shortcuts are also verified alongside the 40 state checks.


## Create component template drawer

Create component opens a dedicated page drawer docked to the right, with Starter templates, Your library, Developers and Buy templates views. Search matches names, descriptions, authors and tags. Choose a card, inspect its source-rendered preview, then name and create a reusable component. Blank creation remains available. Starters include the existing component examples plus Store menu, Shared header, Search menu and Contact form.

Your library includes saved component examples, component-only projects and reusable definitions from the account's other projects, including unsaved definitions in the current draft. Standard example cards can be saved to the existing library. Full app templates are kept out of the component picker. Template previews use an isolated storefront flow and the current project config, so preview navigation does not change the page being edited.

Imports rename the selected definition's metadata, retain its layout/options/states/parts and copy only its required component dependencies. Identical existing dependencies are reused; conflicting names receive new aliases and the imported references change with them. Existing definitions are never overwritten. Cycles, invalid source, component/source limits and incompatible native-wrapper overrides are rejected before the draft changes. Imports open the new component and expand the editor; saving, revision history and exports include the copied definitions.

Developer listings, creators and prices are clearly marked demo examples. Buy template opens a purchase preview with checkout unavailable. Try demo imports a local example; it neither charges the user nor records purchase/ownership. Real developer discovery, catalog entitlements and checkout remain unconnected in this UI phase.

The 42 state checks cover all starter/demo imports, layout/state/option preservation, dependency closure/reuse/collision aliases, cycles, limits, library discovery and atomic reducer updates. `npm run test:studio:templates-browser` verifies drawer positioning, template/library search and empty states, interactive isolated previews, creation, saved examples, developer/buy/demo flows, Escape, persistence/refresh and export. The existing component browser check verifies prior creation, editing, placement and authoring behavior.


`node scripts/studio-mobile-workspace-browser-check.mjs` checks the phone Actions menu, keyboard and outside dismissal, Navigator page selection, full-size preview scrolling, footer placement, settings, Docs, Config, live-data dialog, exports, reload and desktop/tablet compatibility. It uses the same optional Playwright environment variables as the other browser checks.


## Editable built-in layouts and input appearance

The Components navigator includes a Built-in components list, and Create component offers the same layouts as starter templates. ProductDetails, cart, checkout, orders, account, addresses, password reset and store/location selection expose their layout as Duet rather than wrapping an opaque page widget. Text, images, fields, buttons and containers can be edited individually. Complex product-choice, cart-line and picker behavior remains in smaller Storefront controls. Existing public page widgets remain supported.

Make unique copies the selected component call and changes only that call. Exact legacy generated wrappers expand to the detailed layout on load/save or detachment, preserving metadata and option defaults. Manually rearranged definitions are left intact; source and project limits still apply.

TextField, SearchField, SelectField and Checkbox accept background, color, border, radius, padding, fontSize, labelColor, helperColor, placeholderColor and focusColor. TextField and SearchField also take prefixIcon and suffixIcon (any Icons token) and prefixText and suffixText, drawn inside the field's ends in the preview, on the web and in Flutter (InputDecoration's own). Source-field CSS variables scope these values to the selected field; Config still supplies shared token values. Storefront controls accept the same theme parameters for their internal inputs. Validation and keyboard behavior remain native.

Product selections are shared between the detailed editor layout and the existing preview flow. The local AddConfiguredProduct action validates nested choices and quantity before adding the configured price to the cart. SubmitExampleOrder, SavePreviewAddress, ResetPreviewPassword and SignOutPreviewCustomer run in preview memory. Password fields are reset and remain excluded from saved sources, history and exports.

The state suite covers detailed source validity, field parameters, precise selection, legacy migration and nested option validation/prices. The editable-components browser script checks detached product/checkout/address/password layouts, computed field styling, sustained quantity and checkout typing, configured cart totals, validation, built-in discovery and save/reload. Deferred stateful definition/form renders receive a fresh bounded evaluation pass, so repeated input edits do not exhaust a cumulative lifetime quota. Run it with node scripts/studio-editable-components-browser-check.mjs against the local dev server; it uses the same optional Playwright settings as the other browser checks.


## Source tree and linked selection

Pages and reusable definitions expand into a source tree with nested layout, variants, options, state declarations, parts and component references. Constructor ranges come from the Duet parser. Tree selection reveals the exact constructor in CodeMirror; cursor changes select and expand the smallest matching source node. Reference arrows open shared definitions. Native controls and arrow-key navigation keep expansion separate from opening a document. Invalid syntax temporarily omits the tree without changing source.

Opening a component or making a call unique preserves the current page in the device preview. Preview target explicitly switches between Page and Component. Source-rendered DOM elements carry document/range metadata without introducing layout wrappers, including reusable component roots and repeated items. Selected source nodes receive an outline in the preview. Inspect mode (or Alt-click) intercepts a preview click to reveal its source and explorer branch without executing an app action. Ordinary preview interaction stays available when picking is off.

The source tree unit check covers declaration ranges, nested layout, paths, duplicate references and incomplete syntax. Run node scripts/studio-tree-browser-check.mjs against the local server to verify linked selection, keyboard movement, pinned page preview, explicit component preview and preview picking versus app actions.


The Pages navigator displays layout nodes directly beneath each page, omitting the Outline wrapper and duplicate Components reference section. Single-variant pages also omit the variant wrapper. Options, States and Parts remain available; the Components and Outline tabs retain their full source trees. Explorer labels use 13px text and compact rows, with reduced document gaps and indentation.


## Responsive device checks

Duet exposes isMobile(), isTablet() and isDesktop() as zero-argument boolean functions. They use the logical render width: mobile below 768px, tablet from 768px to below 1024px, and desktop from 1024px. The evaluator shares deviceForWidth with Responsive value resolution, preserving its existing base/md/lg fallbacks. These functions update as preview width changes and are available in reused definitions and conditional actions. They do not inspect user agent strings or the dashboard window. Framed previews use their declared logical width even when scaled; frameless previews use the actual available width.

The shared function registry supplies argument validation, autocomplete, hover references and searchable Docs. RESPONSIVE_LAYOUT_EXAMPLE.duet demonstrates conditional content and 1/2/4-column grids using both the boolean checks and Responsive values. Use the functions directly in layout expressions; state and option defaults retain their existing literal-value requirements.


Completion menus open with selected index -1. A CodeMirror transaction extender clears a browsed selection to -1 atomically on document edits, including typing, paste, composition and deletion, while preserving explicit completion acceptance. Subsequent asynchronous completion results also remain unselected. Arrow keys choose a result; typing again clears it, so Enter does not accept a stale suggestion. The responsive browser check covers opening, repeated browsing/typing resets and explicit acceptance alongside responsive layouts.


The preview toolbar uses an accessible Inspect/Preview switch instead of a Select elements button and status heading. Inspect selects source elements without executing app actions; Preview enables ordinary interaction. Mobile/tablet/desktop buttons and a light/dark theme toggle update the same saved preview settings used by the settings menu. Component/Page target selection, live-data settings and source options remain available. Controls wrap within narrow panes; the phone Actions menu retains preview settings and its frameless display. Browser checks cover the mode switch, picking versus navigation, quick screen sizes, theme switching and responsive layouts.


## Scaffold inside screen overlays

The preview wrapper removes its implicit 16px padding whenever its rendered layout contains Scaffold, including a root Stack or Layers wrapper and reusable definitions. This fixes the direct-child-only selector that introduced an inset when Scaffold was wrapped. Authored Box/Column/ScrollView padding remains unchanged. Scaffold still supplies the logical viewport height; surrounding Stack/Positioned or Layers/Layer widgets can cover its app bar and bottom navigation from outside the Scaffold clipping boundary. SCREEN_OVERLAY_EXAMPLE.duet shows interactive fixed overlays with an independently scrolling body.

## Callback props and Explorer moves

`ActionOption(name: "onToggle")` declares an optional callback. Pass a parent action or forward another callback; use `onTap: options.onToggle` in the child. Callbacks capture the declaring caller's scope instead of evaluating during rendering, so deeply nested components can change parent state without accessing another component's local state. `RunAction(action: options.onSelect, value: "profile")` supplies `event.value`. Form callbacks also preserve the input event. Omitted callbacks are no-ops, and callbacks share the existing action budget. They never execute arbitrary JavaScript and are not persisted runtime values. The registry supplies checks, completion, hover and Docs; preview value controls exclude actions. `CALLBACK_PROPS_EXAMPLE.md` contains a complete three-file example.

Explorer rows support native desktop dragging and keyboard movement: Space picks up, arrows navigate, Enter drops inside, Alt+Up/Down drops before/after, and Escape cancels. A wrapper highlight means append to a literal children list or fill an empty child slot; insertion lines reorder siblings. Occupied single-child wrappers require choosing an inner layout. Moving out of a single widget slot leaves `SizedBox()` so required slots remain valid. Source edits preserve expressions and comments, format whitespace, then validate before applying. Descendant/self targets, generated children expressions, invalid Stack/Flex placement, lost loop bindings, stale source and cross-file moves are rejected. Moves use one isolated CodeMirror history transaction; source selection, Explorer and preview stay linked. Phone source editing remains read-only.

## Editing and displaying variants

The preview always stays on the current page. Selecting a reusable component's Variant in the source or Explorer shows that variant in the component's placements on the page, preserving each placement's data and callbacks. Selecting a page variant updates that page's layout. There are no additional variant controls above the editor and no isolated component preview target. Preview focus never edits source display rules.

Developers author Component.defaultVariant to choose a definition's layout and a placement's variant to override it. Both accept IDs, Responsive values and conditional expressions in the appropriate owner scope. Omitted rules use the first variant. The renderer resolves reusable components' selected variants, including variant-local options and callback props. Registry metadata exposes variant parameters and IDs, and checks report unknown IDs in conditional/Responsive branches. VARIANTS_EXAMPLE.md provides a complete two-file example. Saved sources/history/exports retain these rules; Flutter compilation remains deferred.

## Initial Dart compiler backend

`compileDartProject` translates each page and component into a separate Dart file, alongside a runtime and an export barrel. It returns source mappings and diagnostics per document. Invalid source blocks only its file and dependent files. Registered constructs without a native emitter generate explicit StudioPlatform integration calls and warning notes; their Flutter implementations are still required. All current starters and expanded editable definitions generate files. Preview settings are excluded. Full application packaging, integrations and release builds remain deferred. See [DART_COMPILER.md](DART_COMPILER.md) for the API and `npm run studio:check-dart` validation across 72 generated corpus files.

The workspace toolbar includes Review Flutter code, also available through Actions on phones. Its dedicated review page compiles the current draft and provides a scrollable folder/file tree, read-only Dart with syntax highlighting, and copy/download controls. Source issues and runtime integration notes belong to their file; healthy files remain accessible. Source issues open the relevant editor and Explorer selection. The viewer does not edit sources or override production variant rules. `npm run test:studio:flutter-code-browser` checks these actions, actual folder scrolling and responsive page layout.
