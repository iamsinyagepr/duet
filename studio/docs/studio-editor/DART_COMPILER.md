# Duet to Dart compiler and file browser

`src/lib/studio/dartCompiler.ts` exposes a pure `compileDartProject(project)` function.
It does not change the editor, preview or saved project. The workspace's **Review
Flutter code** button opens a dedicated read-only page showing the current draft's generated
Dart files. On phones, find it in **Actions**. A scrollable folder tree contains
every page, reusable component, shared header, runtime and export file. Each file
has copy/download controls. Issues are attached to the relevant file and link back
to its Duet source. A bad document does not hide code from unrelated documents.

```ts
import { compileDartProject } from "../../lib/studio/dartCompiler";

const result = compileDartProject(project);
if (result.success) {
  // result.files includes lib/pages/*.dart, lib/components/*.dart,
  // lib/studio_runtime.dart and the lib/studio_generated.dart export barrel.
  // result.documents maps page/component document IDs to generated class names.
  // result.entryClass identifies the project's entry widget.
} else {
  // result.diagnostics contains document IDs, source ranges and messages.
  // result.files still contains independently compilable files.
}
```

The compiler parses current Duet sources using the existing parser and validation,
including reusable-component cycle checks. It translates all pages, reusable
definitions and variants into a Flutter widget library. Output is deterministic;
there are no timestamps, network requests or changes to the project. Every document
is analyzed and generated independently. Syntax and reference errors block the
affected file and files that depend on it, while other files remain available.
Invalid project metadata/configuration still prevents a project compilation.
All current starter sources and editable storefront definitions generate Dart.

Supported foundation:

- Column, Row, Flex, Wrap, Grid, SizedBox, Expanded, Flexible, flexible Spacer, Divider,
  Stack, Positioned, Box, Scaffold and ScrollView.
- Text, Material icons and primary/secondary/ghost buttons.
- Literal values, interpolation, data bindings, indexing, arithmetic, comparisons,
  conditions and short-circuit operators. Data is supplied through a widget's
  `bindings` map; the compiler does not fetch or embed preview fixtures.
- If, bounded ForEach in literal children lists, loop aliases and reusable Parts.
- Global and variant-local value options, local string/number/boolean state,
  SetState, Toggle, ordered Actions, ActionOption forwarding and RunAction values.
- Basic text/search inputs, including optional state, controlled values, input events
  and callbacks to parent-owned state.
- All authored variants, per-placement overrides, defaultVariant, Responsive and
  isMobile/isTablet/isDesktop. Breakpoints are 768 and 1024 logical pixels.
- Theme spacing, radius, font/icon sizes, color tokens, project overrides, Insets and
  borders. Material icons use Flutter's built-in library.

`Scaffold` places a custom Duet app bar above an expanded body inside SafeArea;
bottom navigation uses Flutter's native bottomNavigationBar. An outer Stack can
place overlays above the entire scaffold. Widget state belongs to each generated
instance. Callback closures capture the caller's state and loop scope, so children
can update parents without duplicate state stores.

Preview variant focus, device/theme overrides and preview option values are not
compiler inputs. Production code retains authored rules and evaluates screen size
in Flutter using MediaQuery. No application state is serialized into generated files.

Each generated widget expression has a source mapping containing its document ID,
Duet offsets and generated offsets. These offsets refer to the returned Dart string;
running a formatter afterward changes offsets and requires remapping before an
editor uses them for linked selection.

## Runtime integrations

This generates a Flutter widget library, not a complete deployable application.
Registered Duet constructs that do not yet have a native emitter generate explicit
`StudioPlatformWidget` or `StudioPlatform.runAction` calls. They produce warning
notes per file rather than blocking code generation. This currently includes
storefront services, advanced forms/inputs, some styles and interaction controls,
assets/component resolvers and additional icon libraries. These are integration
contracts, not completed implementations. Missing host implementations throw a
descriptive UnsupportedError when invoked; they never render a blank placeholder
or perform preview-only writes as if they were production operations.

Supply an implementation of the generated abstract `StudioPlatform` through
`bindings['_studio']`. It receives widget names, argument maps, production data
bindings and captured action callbacks. Widget arguments are lazy `WidgetBuilder`
functions; widget lists are `BuildContext -> List<Widget>`. Invoke them beneath a
`StudioScope` when a control supplies additional bindings such as form values.
The host must implement the actual widgets, validation, SDK calls and icon resolution.
Core named navigation emits Navigator.pushNamed; the host registers application routes.
`Asset` and parameterized route values are represented by `StudioValue` descriptors.

The standard expression functions have Dart helpers. Money formatting uses an ISO
currency prefix by default; supply `bindings['_formatMoney']` for locale-specific
formatting. Search currently lowercases text; full accent normalization remains a
runtime parity task. Compiler success means every valid document was translated;
integration warnings remain relevant before running or publishing the app.

The host Flutter application imports `studio_generated.dart`, provides MaterialApp,
theme, routes and bindings, and instantiates the entry widget. Runtime helpers ship
with the generated source; there are no additional third-party runtime packages.

Run `npm run test:studio` for compiler and existing Studio unit checks.
Run `npm run studio:check-dart` for an actual Flutter check: it generates a temporary
project, resolves dependencies from the local cache using `pub get --offline`, formats
and analyzes all generated starter/expanded-component files (72 corpus files), then
runs widget tests for callbacks, ordered state updates,
responsive variants, local option defaults, search fields and layouts. Flutter must be
initialized and on PATH, or set `STUDIO_FLUTTER_ROOT`. The script prints the temporary
project directory for inspection and retains it. It does not install an SDK or publish
anything.

The read-only code viewer consumes this API without applying preview overrides.
Compiler success means the supported translation completed; releases still need the
Flutter analyzer, tests, a complete application wrapper and target build checks.

The review page lives at `/app/studio/projects/$projectId/flutter`. Back to editor preserves the draft, selection and undo history. Download lib folder exports every generated file in `lib.zip`, keeping the `lib/pages`, `lib/components`, runtime and barrel paths. Source errors disable the complete-library download until fixed; healthy files can still be reviewed and downloaded individually. This is the generated library, not a full Flutter application package.
