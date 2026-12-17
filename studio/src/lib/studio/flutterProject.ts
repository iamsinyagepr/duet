/**
 * Everything around the generated lib/ that makes a download a Flutter
 * project you can build: pubspec.yaml, the app entry point with a router for
 * every page, a README and a .gitignore.
 *
 * Platform folders (android/, ios/, web/…) are deliberately not generated —
 * they are Flutter's own templates, versioned with the SDK. `flutter create .`
 * adds them in place and leaves these files alone.
 */
import { drawsGoogleMap, GOOGLE_MAPS_README, nativeSettings, usedDartLibrary } from "./dartLibrary";
import { type PageDataImport, withDataFiles } from "./pageData";
import type { DartCompilation } from "./dartCompiler";
import { zipArchive } from "./dartArchive";
import { studioImport } from "./dartImports";
import { dartHexColor, validHexColor, paletteColors, usesDarkTheme, type StudioConfig, type NoticeStyle, type SystemBarsStyle } from "./projectConfig";
import { pageBars, type PageTransition } from "./pageTransitions";

export interface FlutterProjectInput {
  name: string;
  description?: string;
  /** source: the page's Duet, read for its app bar and bottom navigation. */
  pages?: { id: string; name: string; path: string; source?: string; transition?: PageTransition; data?: PageDataImport[] }[];
  /** data/*.json, by path: the data files pages read, built into the app. */
  dataFiles?: Record<string, string>;
  entryPageId?: string;
  config?: StudioConfig;
  /** What t("key") says in each language, and the project's own language. */
  messages?: Record<string, unknown>;
  defaultLanguage?: string;
  /** The tenant API the app talks to: the chosen instance's URL. Without one
   * the app runs on its pages' sample data. */
  apiUrl?: string;
  /** A single-store app's store (id or slug): its menu loads at start-up. */
  storeId?: string;
  /** The business's website: pages' imports sent with a secret are fetched through its server. */
  siteUrl?: string;
  /** The project's own sign-in (duet.json's providers.auth), in place of the shop's. */
  auth?: AccountSettings;
}

/** Where a project's own sign-in goes (duet.json's providers.auth). */
export interface AccountSettings {
  signIn: string;
  signUp?: string;
  me: string;
  signOut?: string;
  /** Where the sign-in answer keeps the token ("token"), and the user (else me is asked). */
  token?: string;
  user?: string;
}

/** main.dart's StudioAccount for a project's own sign-in. */
function accountSetup(auth: AccountSettings): string {
  const named = [`signInUrl: ${dart(auth.signIn)}`];
  if (auth.signUp) named.push(`signUpUrl: ${dart(auth.signUp)}`);
  named.push(`meUrl: ${dart(auth.me)}`);
  if (auth.signOut) named.push(`signOutUrl: ${dart(auth.signOut)}`);
  if (auth.token) named.push(`tokenPath: ${dart(auth.token)}`);
  if (auth.user) named.push(`userPath: ${dart(auth.user)}`);
  return `  // The project's own sign-in (duet.json's providers.auth): its token kept on the device.
  WidgetsFlutterBinding.ensureInitialized();
  studioAccount = StudioAccount(${named.join(", ")})..restore();
`;
}

/** package:upskale_storefront — the API client, location, stores, menu and
 * cart every generated app installs instead of carrying them itself. */
export const storefrontSdk = {
  git: "https://github.com/iamsinyagepr/storefront-sdk-flutter.git",
  ref: "v0.7.0",
};

export interface ProjectFile {
  path: string;
  source: string;
}

const reserved = new Set(
  "abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory false final finally for function get hide if implements import in interface is late library mixin new null of on operator part required rethrow return set show static super switch sync this throw true try typedef var void while with yield flutter test".split(
    " ",
  ),
);

/** A valid Dart package name (lowercase_with_underscores) from a project name. */
/** The app's scopes inside StudioSystemBars, as Config's systemBars sets the phone's bars (flutter/project.go's systemBars). */
function withSystemBars(bars: SystemBarsStyle | undefined, inner: string): string {
  const parts: string[] = [];
  for (const side of ["status", "navigation"] as const)
    for (const key of ["color", "icons"] as const) {
      const value = bars?.[side]?.[key];
      if (value !== undefined) parts.push(`${side}${key[0].toUpperCase()}${key.slice(1)}: ${dart(value)}`);
    }
  return parts.length ? `StudioSystemBars(style: const StudioSystemBarsStyle(${parts.join(", ")}), child: ${inner})` : inner;
}

/** main.dart's line setting Config's notice style ("" when it has none). */
function noticeStyle(notice: NoticeStyle | undefined): string {
  if (!notice) return "";
  const parts = [
    notice.background !== undefined && `background: ${dart(notice.background)}`,
    notice.color !== undefined && `color: ${dart(notice.color)}`,
    notice.position === "top" && "top: true",
    notice.seconds !== undefined && `seconds: ${notice.seconds}`,
  ].filter(Boolean);
  return `  // How the messages actions show look (Config's notice).
  studioNotice = const StudioNoticeStyle(${parts.join(", ")});
`;
}

/** A compiled app that runs ToggleDarkMode (its action's name, quoted, in the Dart). */
const TOGGLES_DARK_MODE = /'ToggleDarkMode'/;

export function packageName(name: string): string {
  let id = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  if (!/^[a-z]/.test(id)) id = "studio_" + id;
  id = id.replace(/_+$/g, "");
  if (!id || id === "studio") id = "studio_app";
  return reserved.has(id) ? id + "_app" : id;
}

/** A Dart string literal (double-quoted, `$` escaped). */
const separators = new RegExp("[" + String.fromCharCode(0x2028, 0x2029) + "]", "g");
const dart = (value: string) =>
  JSON.stringify(value)
    .replace(/\$/g, "\\$")
    // Line and paragraph separators are legal in JSON but not in a Dart string.
    .replace(separators, (c) => "\\u" + c.charCodeAt(0).toString(16));

function mainSource(
  compilation: DartCompilation,
  project: FlutterProjectInput,
): string {
  const pages = project.pages?.length
    ? project.pages
    : [{ id: "", name: project.name, path: "/" }];
  const className = (id: string) =>
    compilation.documents.find((document) => document.documentId === id)
      ?.className;
  const entry =
    pages.find((page) => page.id === project.entryPageId) ?? pages[0];
  const routes = pages.filter((page) => className(page.id));
  // A storefront opens on choosing a location, whatever page is marked as
  // the entry; other apps open on their entry page. A single-store app
  // (storeId) has no location to choose and opens on its entry page, and so
  // does one whose entry is the store list (a business's own app, where the
  // customer's location doesn't matter).
  const start =
    project.storeId || entry.id === "stores"
      ? entry
      : (routes.find((page) => page.id === "location") ??
        routes.find((page) => /^\/(select-)?location$/.test(page.path)) ??
        entry);
  // Where it opens. A single-store app's entry route names its store
  // ($storeId): the store's own id there, or the page would ask for a store
  // called "$storeId" (flutter/project.go's startPath).
  const startPath = project.storeId ? start.path.replace(/\/\$(?:storeId|store)\b/g, () => "/" + project.storeId) : start.path;
  // Each page's app bar and bottom navigation (the components its Scaffold
  // places): going between pages that share one has no transition, so the
  // bar stays put.
  const bars = routes
    .map((page) => [page.id, ...pageBars(page.source)])
    .filter(([, appBar, bottom]) => appBar || bottom);
  // How each page is entered where it isn't the platform's way (Config's
  // pageTransition, or the page's own), and the pages that set their own:
  // those keep it even from a page sharing their bar.
  const transitions = routes
    .map((page) => [page.id, page.transition ?? project.config?.pageTransition ?? "platform"])
    .filter(([, transition]) => transition !== "platform");
  const own = routes.filter((page) => page.transition).map((page) => page.id);
  // The preview pads page content by 16px unless the page lays out its own
  // Scaffold, directly or in a component it uses (then it runs edge to edge).
  const sources = new Map(compilation.files.map((file) => [file.path, file.source]));
  const scaffolded = (path: string, seen = new Set<string>()): boolean => {
    const source = sources.get(path);
    if (!source || seen.has(path)) return false;
    seen.add(path);
    return (
      /\bScaffold\(/.test(source) ||
      [...source.matchAll(/^import '\.\.\/(.+?)';$/gm)].some(([, dependency]) =>
        scaffolded("lib/" + dependency, seen),
      )
    );
  };
  const padded = routes.filter(
    (page) =>
      !compilation.files.some(
        (file) => file.documentId === page.id && scaffolded(file.path),
      ),
  );
  // Buttons use Radius.md (6px in the preview until Config sets it).
  const radius = project.config?.radii?.md;
  // Text without a size uses FontSize.md (16px); buttons use it too when Config
  // sets it, 14px otherwise.
  const fontSize = project.config?.fontSizes?.md;
  const theme = [
    typeof radius === "number" && radius >= 0 && `buttonRadius: ${radius}`,
    typeof fontSize === "number" && fontSize > 0 && `fontSize: ${fontSize}, buttonFontSize: ${fontSize}`,
  ]
    .filter(Boolean)
    .map((argument) => ", " + argument)
    .join("");
  // Config colour overrides (built-in roles and the project's own), applied
  // over the preview palette the runtime ships.
  const colors = Object.entries(project.config?.colors ?? {}).filter(([, value]) =>
    validHexColor(value),
  );
  // ToggleDarkMode switches the app between light and dark: it has a dark
  // theme then whatever Config says, and follows the mode switched to.
  const toggles = compilation.files.some((file) => TOGGLES_DARK_MODE.test(file.source));
  // A dark theme too when Config asks for one (dark, or following the
  // device), or the app switches: the dark palette over the runtime's dark defaults.
  const dark = usesDarkTheme(project.config) || toggles
    ? `      // The dark palette, used when the app is dark.
      darkTheme: studioTheme(const {
${Object.entries(paletteColors(project.config, "dark"))
  .filter(([, value]) => validHexColor(value))
  .map(([name, value]) => `        ${dart(name)}: Color(${dartHexColor(value)}),`)
  .join("\n")}
      }${theme}, brightness: Brightness.dark),
      themeMode: ${toggles ? "mode ?? " : ""}ThemeMode.${project.config?.themeMode ?? "light"},
`
    : "";
  const messages = project.messages && Object.keys(project.messages).length ? project.messages : undefined;
  return `// Generated by Duet Studio. The app entry point: one route per page.
${messages ? "import 'dart:convert';\n\n" : ""}import 'package:flutter/material.dart';
${project.apiUrl ? "import 'package:upskale_storefront/upskale_storefront.dart';\n" : ""}
import 'studio_generated.dart';

void main() {
${
  project.apiUrl
    ? `  // The tenant API this app's stores, menus and orders come from.
  // The customer's session is kept securely on the device (StudioTokenStore),
  // so they stay signed in, with their orders, from one start to the next.
  ${start.id === "stores" ? "final storefront = " : ""}Storefront.configure(apiBaseUrl: ${dart(project.apiUrl)}${project.storeId ? `, storeId: ${dart(project.storeId)}` : ""}, tokens: const StudioTokenStore()${pagesImportMenu(routes) ? ", menu: false" : ""});
${start.id === "stores" ? "  // It opens on the store list: the stores load at once.\n  storefront.searchStores().ignore();\n" : ""}`
    : ""
}${
  routes.some((page) => page.data?.length)
    ? `  // Where pages' imported data comes from: the tenant API, and the website
  // (whose server holds any key an import is sent with).
  studioApiUrl = ${dart(project.apiUrl ?? "")};
  studioSiteUrl = ${dart(project.siteUrl ?? "")};
`
    : ""
}  // Route tokens (Route.cart …) open this project's own page paths.
  studioRoutePaths.addAll(const {
${routes.map((page) => `    ${dart(page.id)}: ${dart(page.path)},`).join("\n")}
  });
${
  messages
    ? `  // The project's messages (t("key")), and the language it starts in.
  WidgetsFlutterBinding.ensureInitialized();
  studioMessages = jsonDecode(${dart(JSON.stringify(messages))}) as Map<String, dynamic>;
  studioDefaultLanguage = ${dart(project.defaultLanguage || "en")};
  studioStartLanguage();
`
    : ""
}${project.auth ? accountSetup(project.auth) : ""}${noticeStyle(project.config?.notice)}${
  project.config?.font
    ? `  // The typeface everything is set in (Config's font).
  studioFontFamily = ${dart(project.config.font)};
`
    : ""
}  runApp(const StudioApp());
}

class StudioApp extends StatelessWidget {
  const StudioApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ${toggles ? `ValueListenableBuilder<ThemeMode?>(
      // ToggleDarkMode: the mode it switched to, over Config's.
      valueListenable: studioThemeMode,
      builder: (context, mode, _) => ` : ""}MaterialApp(
      title: ${dart(project.name)},
      debugShowCheckedModeBanner: false,
      // The Studio preview's palette, with this project's Config colours.
      theme: studioTheme(const {
${colors.map(([name, value]) => `        ${dart(name)}: Color(${dartHexColor(value)}),`).join("\n")}
      }${theme}),
${dark}      // The storefront (location, stores, menu, cart) above every page.
      builder: (context, child) => ${(project.auth ? (inner: string) => `StudioAccountScope(notifier: studioAccount, child: ${inner})` : (inner: string) => inner)(withSystemBars(project.config?.systemBars, messages ? "StudioLanguageScope(child: StudioStorefrontScope(child: child!))" : "StudioStorefrontScope(child: child!)"))},
      initialRoute: ${dart(startPath)},
      // Only the first page: not the pages its path is nested under.
      onGenerateInitialRoutes: (initial) => [_route(RouteSettings(name: initial))],
      onGenerateRoute: _route,
      navigatorObservers: [_shown],
    )${toggles ? ",\n    )" : ""};
  }
}

/// Each page's app bar and bottom navigation components.
const _bars = <String, List<String>>{
${bars.map(([id, appBar, bottom]) => `  ${dart(id)}: [${dart(appBar)}, ${dart(bottom)}],`).join("\n")}
};

/// Whether two pages share their app bar or bottom navigation.
bool _sharesBar(String? from, String? to) {
  final a = _bars[from], b = _bars[to];
  if (a == null || b == null) return false;
  return (a[0].isNotEmpty && a[0] == b[0]) || (a[1].isNotEmpty && a[1] == b[1]);
}

/// The page on screen, as the navigator changes it.
class _ShownPage extends NavigatorObserver {
  String? pageId;
  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      pageId = _pageIdOf(route.settings.name);
  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      pageId = _pageIdOf(previousRoute?.settings.name);
  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) =>
      pageId = _pageIdOf(newRoute?.settings.name);
}

final _shown = _ShownPage();

${
  transitions.length
    ? `/// How each page is entered, where it isn't the platform's way.
const _transitions = <String, String>{
${transitions.map(([id, transition]) => `  ${dart(id)}: ${dart(transition)},`).join("\n")}
};

/// Pages with a transition of their own: kept even from a page sharing a bar.
const _ownTransition = <String>{${own.map(dart).join(", ")}};

`
    : ""
}/// A page's route: without a transition from a page sharing its app bar or
/// bottom navigation (the bar stays still), and with the platform's own
/// otherwise.
Route<dynamic> _route(RouteSettings settings) {
  Widget build(BuildContext context) => _page(
        settings.name ?? ${dart(startPath)},
        settings.arguments is Map<String, dynamic>
            ? settings.arguments as Map<String, dynamic>
            : const {},
      );
${
  transitions.length
    ? `  final pageId = _pageIdOf(settings.name);
  final transition = _transitions[pageId];
  if (transition == "none" ||
      (!_ownTransition.contains(pageId) && _sharesBar(_shown.pageId, pageId))) {`
    : "  if (_sharesBar(_shown.pageId, _pageIdOf(settings.name))) {"
}
    return PageRouteBuilder<void>(
      settings: settings,
      transitionDuration: Duration.zero,
      reverseTransitionDuration: Duration.zero,
      pageBuilder: (context, animation, secondaryAnimation) => build(context),
    );
  }
${transitions.length ? "  if (transition != null) return _transitionRoute(settings, build, transition);\n" : ""}  return MaterialPageRoute<void>(settings: settings, builder: build);
}
${
  transitions.length
    ? `
/// A page entering by [transition] (fade, slideUp or slideLeft); still where
/// the device asks for reduced motion.
PageRouteBuilder<void> _transitionRoute(
  RouteSettings settings,
  WidgetBuilder build,
  String transition,
) {
  return PageRouteBuilder<void>(
    settings: settings,
    transitionDuration: const Duration(milliseconds: 300),
    reverseTransitionDuration: const Duration(milliseconds: 250),
    pageBuilder: (context, animation, secondaryAnimation) => build(context),
    transitionsBuilder: (context, animation, secondaryAnimation, child) {
      if (MediaQuery.disableAnimationsOf(context)) return child;
      final curved = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      );
      if (transition == "fade") {
        return FadeTransition(opacity: curved, child: child);
      }
      final slide = SlideTransition(
        position: Tween<Offset>(
          begin: transition == "slideUp" ? const Offset(0, 0.08) : const Offset(1, 0),
          end: Offset.zero,
        ).animate(curved),
        child: child,
      );
      return transition == "slideUp"
          ? FadeTransition(opacity: curved, child: slide)
          : slide;
    },
  );
}
`
    : ""
}
String? _pageIdOf(String? location) {
  if (location == null) return null;
  final segments = Uri.parse(location).pathSegments;
  for (final MapEntry(key: pattern, value: pageId) in _patterns.entries) {
    if (_match(pattern, segments) != null) return pageId;
  }
  return null;
}

/// Each page's path pattern. A \`$name\` segment matches any value and is
/// passed to the page as \`route.params.name\`.
const _patterns = <String, String>{
${routes.filter((page) => page.path !== "*").map((page) => `  ${dart(page.path)}: ${dart(page.id)},`).join("\n")}
};

/// Pages without their own Scaffold get the preview's 16px content padding
/// and scroll.
const _padded = <String>{${padded.map((page) => dart(page.id)).join(", ")}};

Widget _build(String pageId) {
  switch (pageId) {
${routes
  .map(
    (page) => `    case ${dart(page.id)}:
      return const ${pageWidget({ ...page, data: withDataFiles([page], project.dataFiles)?.[0]?.data }, className)};`,
  )
  .join("\n")}
    default:
      return const ${className(entry.id)}();
  }
}

/// Finds the page for [location] and hands it the route it was opened with.
Widget _page(String location, Map<String, dynamic> values) {
  final uri = Uri.parse(location);
  for (final MapEntry(key: pattern, value: pageId) in _patterns.entries) {
    final params = _match(pattern, uri.pathSegments);
    if (params == null) continue;
    return _scoped(pageId, pattern, uri.path, params, values);
  }
  ${(() => {
    // An address no page has: the not-found page (Route(path: "*")), else the entry page.
    const missing = routes.find((page) => page.path === "*");
    return missing
      ? `return _scoped(${dart(missing.id)}, '*', uri.path, const {}, values);`
      : `return _scoped(${dart(entry.id)}, ${dart(entry.path)}, uri.path, const {}, values);`;
  })()}
}

Map<String, String>? _match(String pattern, List<String> segments) {
  final parts = pattern.split('/').where((part) => part.isNotEmpty).toList();
  if (parts.length != segments.length) return null;
  final params = <String, String>{};
  for (var index = 0; index < parts.length; index++) {
    if (parts[index].startsWith(r'$')) {
      params[parts[index].substring(1)] = segments[index];
    } else if (parts[index] != segments[index]) {
      return null;
    }
  }
  return params;
}

Widget _scoped(
  String pageId,
  String pattern,
  String path,
  Map<String, String> params,
  Map<String, dynamic> values,
) {
  return StudioScope(
    values: {
      // What the navigation carried, e.g. the product OpenProduct opened.
      ...values,
      'route': {
        // Its $params, read as route.<param> as in its data.
        ...params,
        'pageId': pageId,
        'pattern': pattern,
        'path': path,
        'params': params,
      },
    },
    child: Scaffold(
      body: SafeArea(
        // Like the preview, a page without its own Scaffold scrolls as a whole.
        child: _padded.contains(pageId)
            ? SingleChildScrollView(padding: const EdgeInsets.all(16), child: _build(pageId))
            : _build(pageId),
      ),
    ),
  );
}
`;
}

function pubspec(
  project: FlutterProjectInput,
  name: string,
  compilation: DartCompilation,
): string {
  const uses = (pattern: RegExp) =>
    compilation.files.some((file) => pattern.test(file.source));
  const icons = [
    // Feather's glyphs, from its maintained fork (feather_icons no longer builds).
    uses(/\bLucideIcons\./) && "  lucide_icons_flutter: ^3.1.0",
    uses(/\bBootstrapIcons\./) && "  bootstrap_icons: ^1.13.2",
  ].filter(Boolean);
  // The Library's packages, for the components this app draws (dartLibrary.ts).
  const library = usedDartLibrary(compilation.files).map((item) => item.dependency);
  const description = (project.description || `${project.name}, built with Duet Studio.`)
    .replace(/\s+/g, " ")
    .slice(0, 180);
  return `name: ${name}
description: ${JSON.stringify(description)}
publish_to: none
version: 1.0.0+1

environment:
  sdk: ">=3.4.0 <4.0.0"

dependencies:
  flutter:
    sdk: flutter
  # Material's adaptive icons use this font on iOS-style platforms.
  cupertino_icons: ^1.0.8
  # The preview's typeface, Plus Jakarta Sans.
  google_fonts: ^8.1.0
  # The tenant API client, location, stores, menu and cart.
  upskale_storefront:
    git:
      url: ${storefrontSdk.git}
      ref: ${storefrontSdk.ref}
  # Opens where to pay for an online order, in the browser.
  url_launcher: ^6.3.1
  # Keeps the customer's session on the device, securely, between starts.
  flutter_secure_storage: ^11.2.0
  # Fetches what pages import (their Data settings).
  http: ^1.2.0
${icons.length ? "  # The icon library chosen in Config.\n" + icons.join("\n") + "\n" : ""}${library.length ? "  # Upskale's library, for the components this app draws.\n" + library.join("\n") + "\n" : ""}
dev_dependencies:
  flutter_test:
    sdk: flutter

flutter:
  uses-material-design: true
`;
}

/** upskale_native.json, when the build has something to give the platforms (dartLibrary.ts). */
function nativeFile(compilation: DartCompilation, project: FlutterProjectInput): ProjectFile[] {
  const source = nativeSettings(compilation.files, project.config?.googleMapsKey);
  return source ? [{ path: "upskale_native.json", source }] : [];
}

function readme(project: FlutterProjectInput, name: string, maps = false): string {
  return `# ${project.name}

Generated by Duet Studio from your Duet sources. Edit the project in
Studio and download it again rather than editing \`lib/\` by hand — the next
download replaces it.

## Run it

This download contains the app (\`lib/\`) and its \`pubspec.yaml\`. Flutter
creates the platform folders for you, once:

\`\`\`sh
flutter create . --project-name ${name} --platforms=android,ios,web
flutter pub get
flutter run
\`\`\`

\`flutter create .\` only adds what is missing (\`android/\`, \`ios/\`, \`web/\`…)
and leaves \`lib/\` and \`pubspec.yaml\` as they are. Choose the platforms you
need; \`--platforms=android\` alone is enough for an APK:

\`\`\`sh
flutter build apk
\`\`\`

The app loads images and its typeface (Plus Jakarta Sans, through
\`google_fonts\`) over the network. Debug builds can already do that; for a
release build on Android, add this line inside \`<manifest>\` in
\`android/app/src/main/AndroidManifest.xml\`:

\`\`\`xml
<uses-permission android:name="android.permission.INTERNET" />
\`\`\`

${maps ? GOOGLE_MAPS_README : ""}## What's inside

- \`lib/main.dart\` — the app and a route for each page.
- \`lib/pages/\` — one widget per page.
- \`lib/components/\` — your reusable components.
- \`lib/studio_runtime.dart\` — the small helper library the generated widgets use.
- \`lib/studio_generated.dart\` — exports everything above.

Stores, menus, location search and the cart come from
[\`upskale_storefront\`](${storefrontSdk.git.replace(/\.git$/, "")}), the tenant API
client every generated app installs. \`lib/main.dart\` points it at your
instance's API with \`Storefront.configure(apiBaseUrl: ...)\`. To replace a
control with your own, pass a \`StudioPlatform\` in a page's
\`bindings['_studio']\` (see \`lib/studio_runtime.dart\`).
`;
}

const gitignore = `# Flutter / Dart
.dart_tool/
.packages
.pub-cache/
.pub/
build/
.flutter-plugins
.flutter-plugins-dependencies

# IDEs
.idea/
*.iml
.vscode/

# OS
.DS_Store
`;

/** The project's own files, at paths relative to its root folder. */
export function flutterProjectFiles(
  compilation: DartCompilation,
  project: FlutterProjectInput,
): ProjectFile[] {
  const name = packageName(project.name);
  return [
    { path: "pubspec.yaml", source: pubspec(project, name, compilation) },
    { path: "README.md", source: readme(project, name, drawsGoogleMap(compilation.files)) },
    { path: ".gitignore", source: gitignore },
    ...nativeFile(compilation, project),
    { path: "lib/main.dart", source: mainSource(compilation, project) },
    ...compilation.files.map(({ path, source }) => ({ path, source })),
  ];
}

/**
 * The whole project as a ZIP, inside a folder named after the package so it
 * unzips into its own directory.
 */
export function flutterProjectArchive(
  compilation: DartCompilation,
  project: FlutterProjectInput,
): { fileName: string; bytes: Uint8Array; count: number } {
  if (!compilation.success)
    throw new Error("Fix source issues before downloading the Flutter project.");
  const name = packageName(project.name);
  const files = flutterProjectFiles(compilation, project);
  return {
    fileName: name + ".zip",
    count: files.length,
    bytes: zipArchive(
      files.map((file) => ({ ...file, path: name + "/" + file.path })),
    ),
  };
}

/**
 * Whether the pages fetch the menu themselves (a tenant menu import): then
 * choosing a store loads only the store, and each page its own data.
 */
function pagesImportMenu(pages: { data?: PageDataImport[] }[]): boolean {
  return pages.some((page) => page.data?.some((item) => item.source === "tenant" && item.resource === "menu"));
}

/**
 * A page's widget, inside what fetches its imports when it has Data
 * settings (the runtime's StudioPageData): each import as a constant, the
 * tenant's by API path, an external one by address, and one sent with a
 * secret through the website's server.
 */
function pageWidget(page: { id: string; data?: PageDataImport[] }, className: (id: string) => string | undefined): string {
  if (!page.data?.length) return `${className(page.id)}()`;
  const imports = page.data.map(studioImport);
  return `StudioPageData(page: ${dart(page.id)}, imports: [${imports.join(", ")}], child: ${className(page.id)}())`;
}
