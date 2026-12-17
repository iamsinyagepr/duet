package web

import (
	"bytes"
	"encoding/json"
	"github.com/iamsinyagepr/duet/config"
	"github.com/iamsinyagepr/duet/js"
	"regexp"
	"strconv"
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/dart"
	"github.com/iamsinyagepr/duet/pagedata"
)

// The website is a TanStack Start app: every page rendered on the server
// with the data its Data settings import (fetched by a server function, so
// an external API's key never reaches the browser), its <head> built from
// that data, then hydrated and run in the browser like any React app.

// Versions, exact and at least two weeks old when chosen: every business's
// site builds the same.
var (
	dependencies = map[string]string{
		"@tanstack/query-core":             "5.105.0",
		"@tanstack/react-query":            "5.105.0",
		"@tanstack/react-router":           "1.170.46",
		"@tanstack/react-router-ssr-query": "1.167.3",
		"@tanstack/react-start":            "1.169.4",
		"react":                            "19.2.0",
		"react-dom":                        "19.2.0",
		"react-icons":                      "5.7.0", // the editor's (editor/package.json): its icon picker offers what the site can draw
	}
	devDependencies = map[string]string{
		"@tanstack/virtual-file-routes": "1.162.0",
		"@types/node":                   "22.20.5",
		"@types/react":                  "19.2.2",
		"@types/react-dom":              "19.2.2",
		"@vitejs/plugin-react":          "6.1.2",
		"typescript":                    "5.9.3",
		"vite":                          "8.3.5",
	}
)

// libraryPackages are the Library's npm packages (pinned), by what in the
// runtime needs them: a site that doesn't play an animation doesn't install
// lottie-web.
var libraryPackages = map[string][2]string{
	"lottie-web/build/player/lottie_light": {"lottie-web", "5.13.0"},
}

// libraryDependencies is the Library's packages a site's files use.
func libraryDependencies(files []File) map[string]string {
	extra := map[string]string{}
	for marker, pkg := range libraryPackages {
		for _, f := range files {
			if strings.Contains(f.Content, marker) {
				extra[pkg[0]] = pkg[1]
				break
			}
		}
	}
	return extra
}

func packageJSON(name string, extra map[string]string) string {
	slug := strings.Trim(nonSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if slug == "" {
		slug = "storefront"
	}
	value := map[string]any{
		"name": slug, "private": true, "version": "1.0.0", "type": "module",
		"scripts": map[string]string{
			"dev": "vite dev",
			// Vite first: it writes the route tree the type check reads.
			"build":     "vite build && tsc --noEmit",
			"start":     "node server.mjs",
			"typecheck": "tsc --noEmit",
		},
		"dependencies":    withPackages(dependencies, extra),
		"devDependencies": devDependencies,
		// One copy of TanStack Query for the app and its SSR integration.
		"overrides": map[string]string{"@tanstack/query-core": dependencies["@tanstack/query-core"]},
	}
	raw, _ := json.MarshalIndent(value, "", "  ")
	return string(raw) + "\n"
}

// routeFile is a page's route module, in src/routes.
func routeFile(page dart.Page) string { return "page-" + strings.ToLower(page.ID) + ".tsx" }

// routerPath is a page's path as the router has it: the not-found page's
// "*" is its catch-all, "/$", which any address no other page has opens.
func routerPath(path string) string {
	if path == "*" {
		return "/$"
	}
	return path
}

// siteData is whether any page has data, and whether any of it is sent
// with a secret (the apps fetch that through the site's /studio-data).
func siteData(pages []dart.Page) (data, secrets bool) {
	for _, page := range pages {
		for _, imp := range page.Data {
			// The signed-in customer's is the browser's to fetch, not the server's.
			if signedInData(imp) {
				continue
			}
			data = true
			if imp.Secret != "" {
				secrets = true
			}
		}
	}
	return data, secrets
}

func viteConfig(pages []dart.Page, entry dart.Page, secrets, requests, auth, hot bool) string {
	var routes []string
	for _, page := range pages {
		routes = append(routes, "        route("+q(routerPath(page.Path))+", "+q(routeFile(page))+"),")
	}
	if entry.Path != "/" && !strings.Contains(entry.Path, "$") {
		routes = append(routes, "        route(\"/\", "+q(homeRouteFile)+"),")
	}
	if secrets {
		// The apps' way to a page import that needs this site's secrets.
		routes = append(routes, "        route(\"/studio-data/$page/$name\", \"studio-data.ts\"),")
	}
	if requests {
		// Where the pages' Request actions are sent from (requests.go).
		routes = append(routes, "        route(\"/studio-request/$id\", \"studio-request.ts\"),")
	}
	if auth {
		// The project's own sign-in (account.go).
		routes = append(routes, "        route(\"/studio-auth/$action\", \"studio-auth.ts\"),")
	}
	hotImport, hotPlugin := "", ""
	if hot {
		// duet dev's instant updates (hot.go): its token from the environment.
		hotImport = "import { duetHot } from \"./duet-hot.mjs\";\n"
		hotPlugin = "    duetHot(process.env.DUET_HOT_TOKEN ?? \"\"),\n"
	}
	return `// Generated by Duet Studio.
` + hotImport + `import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { rootRoute, route } from "@tanstack/virtual-file-routes";
import viteReact from "@vitejs/plugin-react";

export default defineConfig(({ command }) => ({
  // A build is one self-contained server bundle: the site runs on Node, no
  // node_modules. The dev server loads packages from node_modules instead
  // (its module runner can't evaluate CommonJS packages such as React).
  ssr: command === "build" ? { noExternal: true } : {},
  plugins: [
` + hotPlugin + `    tanstackStart({
      router: {
        // A route per page, each at its own path (never nested in another).
        virtualRouteConfig: rootRoute("__root.tsx", [
` + strings.Join(routes, "\n") + `
        ]),
      },
    }),
    viteReact(),
  ],
}));
`
}

func routerTSX(in Input, entry dart.Page) string {
	var paths []string
	imports := make([][]pagedata.Import, len(in.Pages))
	for i, page := range in.Pages {
		paths = append(paths, "      "+q(page.ID)+": "+q(page.Path)+",")
		imports[i] = page.Data
	}
	tablet, desktop := config.Breakpoints(in.Config)
	// What the pages fetch themselves: the runtime doesn't load it site-wide.
	var own []string
	for _, resource := range []string{"menu", "cities"} {
		if pagedata.ImportsResource(imports, resource) {
			own = append(own, q(resource))
		}
	}
	return `// Generated by Duet Studio. The router: made once in the browser, once
// per request on the server.
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { routeTree } from "./routeTree.gen";
import * as rt from "./studio/runtime";

export function getRouter() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: 1 } },
  });
  rt.configure(
    {
      // The tenant API this site's stores, menus and orders come from.
      apiBaseUrl: ` + q(in.APIURL) + `,
      // A single-store site opens on this store; empty offers a choice.
      storeId: ` + q(in.StoreID) + `,
      // Where a visitor with nothing chosen yet starts.
      entryPath: ` + q(entry.Path) + `,
      // Route tokens (Route.cart …) open this project's own page paths.
      routePaths: {
` + strings.Join(paths, "\n") + `
      },
      // Where tablet and desktop widths start (Config's breakpoints).
      breakpoints: { tablet: ` + js.NumberString(tablet) + `, desktop: ` + js.NumberString(desktop) + ` },
      // What the pages fetch themselves (their Data settings), so the site
      // doesn't load it for every page: a chosen store loads only the store.
      pageResources: [` + strings.Join(own, ", ") + `],` + packageSettingsJS(in) + messagesSetting(in) + accountSetting(in) + fontSettingJS(in) + `
    },
    queryClient,
  );
  const router = createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultNotFoundComponent: rt.NotFound,
    defaultErrorComponent: rt.PageError,
  });
  setupRouterSsrQueryIntegration({ router, queryClient });
  rt.adoptRouter(router);
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
`
}

const rootTSX = `// Generated by Duet Studio. The document every page is rendered in.
import type { ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from "@tanstack/react-router";
import * as rt from "../studio/runtime";
import site from "../site.json";
import studioCss from "../studio/studio.css?url";
import themeCss from "../theme.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => rt.siteHead(site, [studioCss, themeCss]),
  component: Root,
  notFoundComponent: rt.NotFound,
});

function Root() {
  return (
    <Document>
      <rt.AppRoot>
        <Outlet />
      </rt.AppRoot>
    </Document>
  );
}

function Document({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: themeScript may have set data-theme on it.
    <html lang={rt.siteLanguage(site)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: rt.themeScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
`

// pageQueries is a page's data as TanStack Query reads it: one
// queryOptions per Data, each fetched through the site's server function
// (data.ts), so where it comes from, and any key it's sent with, stay on
// the server. Empty for a page without data.
func pageQueries(page dart.Page) string {
	fetched := 0
	for _, imp := range page.Data {
		if imp.Source != "client" {
			fetched++
		}
	}
	if fetched == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("// Generated by Duet Studio. This page's data (its Data settings), as\n" +
		"// TanStack Query fetches it. Edit the page's data instead.\n")
	public, signedIn, paged := false, false, false
	for _, imp := range page.Data {
		if imp.Source == "client" {
			continue
		}
		if signedInData(imp) {
			signedIn = true
		} else {
			public = true
		}
		paged = paged || imp.Pages != nil
	}
	if paged {
		b.WriteString("import { infiniteQueryOptions, queryOptions } from \"@tanstack/react-query\";\n")
	} else {
		b.WriteString("import { queryOptions } from \"@tanstack/react-query\";\n")
	}
	if public {
		b.WriteString("import { fetchImport } from \"../data\";\n")
	}
	if signedIn || paged {
		b.WriteString("import * as rt from \"../studio/runtime\";\n")
	}
	for _, imp := range page.Data {
		if imp.Source == "client" {
			continue
		}
		if signedInData(imp) {
			resource := pagedata.Resources[imp.Resource]
			var query []string
			for _, p := range resource.Params {
				if !p.InPath {
					query = append(query, q(p.Name))
				}
			}
			b.WriteString("\n/** " + imp.Name + ": Tenant." + imp.Resource + ", the signed-in customer's: asked by the browser with\n" +
				" * their session (keyed by it, so signing in or out asks again), nothing without one. */\n")
			b.WriteString("export const " + queryName(imp.Name) + " = (params: Record<string, string>, session: string) =>\n" +
				"  queryOptions({\n" +
				"    queryKey: [" + q(page.ID) + ", " + q(imp.Name) + ", session, params],\n" +
				"    queryFn: () => rt.signedInRead(" + q(resource.Path) + ", [" + strings.Join(query, ", ") + "], params" + selectArg(imp) + "),\n" +
				"    staleTime: 30_000,\n" +
				"  });\n")
			continue
		}
		where := "on the server, rendered into the page"
		if imp.OnClient() {
			where = "in the browser, once the page is showing"
		}
		source := imp.URL
		if imp.Source == "tenant" {
			source = "Tenant." + imp.Resource
		}
		if p := imp.Pages; p != nil {
			// A page at a time: the first as it opens, LoadMore the next.
			first, size := "null as string | number | null", ""
			if p.Next == "" {
				start := 1
				if p.Start != nil {
					start = *p.Start
				}
				first = strconv.Itoa(start) + " as string | number | null"
			}
			if p.Size != nil {
				size = "size: " + strconv.Itoa(*p.Size)
			}
			if p.Next != "" {
				size = "cursor: true"
			}
			b.WriteString("\n/** " + imp.Name + ": " + source + ", fetched " + where + ", a page at a time (" + p.Param + "). */\n")
			b.WriteString("export const " + queryName(imp.Name) + " = (params: Record<string, string>) =>\n" +
				"  infiniteQueryOptions({\n" +
				"    queryKey: [" + q(page.ID) + ", " + q(imp.Name) + ", params],\n" +
				"    queryFn: ({ pageParam }): Promise<rt.ImportPage> =>\n" +
				"      fetchImport({ data: { page: " + q(page.ID) + ", name: " + q(imp.Name) + ", params: pageParam == null ? params : { ...params, " + q(p.Param) + ": String(pageParam) } } }),\n" +
				"    initialPageParam: " + first + ",\n" +
				"    getNextPageParam: rt.nextPage({ " + size + " }),\n" +
				"    staleTime: 60_000,\n" +
				"  });\n")
			continue
		}
		b.WriteString("\n/** " + imp.Name + ": " + source + ", fetched " + where + ". */\n")
		b.WriteString("export const " + queryName(imp.Name) + " = (params: Record<string, string>) =>\n" +
			"  queryOptions({\n" +
			"    queryKey: [" + q(page.ID) + ", " + q(imp.Name) + ", params],\n" +
			"    queryFn: () => fetchImport({ data: { page: " + q(page.ID) + ", name: " + q(imp.Name) + ", params } }),\n" +
			"    staleTime: 60_000,\n" +
			"  });\n")
	}
	return b.String()
}

// signedInData is whether a Data is the signed-in customer's (pagedata's Auth).
func signedInData(imp pagedata.Import) bool {
	return imp.Source == "tenant" && pagedata.Resources[imp.Resource].Auth
}

// selectArg is a signed-in read's selection, the part of the answer it keeps.
func selectArg(imp pagedata.Import) string {
	if imp.Select == "" {
		return ""
	}
	return ", " + q(imp.Select)
}

// jsName is a Data's name as a JavaScript variable (it's a Duet name, so
// one already, but never one of the route's own).
func jsName(name string) string {
	clean := regexp.MustCompile(`[^A-Za-z0-9_$]`).ReplaceAllString(name, "_")
	if clean == "" || (clean[0] >= '0' && clean[0] <= '9') {
		clean = "_" + clean
	}
	return "d_" + clean
}

func queryName(name string) string {
	return strings.TrimPrefix(jsName(name), "d_") + "Query"
}

// queriesFile is where a page's queries are: src/queries/<page>.ts.
func queriesFile(page dart.Page) string { return strings.ToLower(page.ID) }

// pageRoute is a page's route module: its loader (its server Data, in order,
// one able to read another), its head (SEO, from that data), and its
// component, which asks for its client Data with useQuery.
func (e *emitter) pageRoute(page dart.Page, padded bool) string {
	var server, client, own []pagedata.Import
	where := map[string]string{} // a Data's name → "server" or "client"
	for _, imp := range page.Data {
		if imp.Source == "client" {
			// The customer's own: never fetched, followed as it changes.
			own = append(own, imp)
			where[imp.Name] = "client"
			continue
		}
		if signedInData(imp) && !imp.OnClient() {
			e.fail(&cdsl.Expr{}, "Data "+imp.Name+" is the signed-in customer's (Tenant."+imp.Resource+"): only the browser has their session, so it goes in usingClient.")
		}
		if imp.OnClient() {
			client = append(client, imp)
			where[imp.Name] = "client"
		} else {
			server = append(server, imp)
			where[imp.Name] = "server"
		}
	}
	e.clientData = map[string]bool{}
	for _, imp := range client {
		e.clientData[imp.Name] = true
	}
	// A parameter's value, where it's computed: the loader (server) or the
	// component (client). An earlier server Data is the loader's variable in
	// one and the loader's answer in the other.
	value := func(imp pagedata.Import, p pagedata.Param, inComponent bool) string {
		switch p.From {
		case "route":
			return "params[" + q(p.Value) + "]"
		case "query":
			if p.Fallback != nil {
				// Its search param's default, when the address has none.
				return "(search[" + q(p.Value) + "] ?? " + q(*p.Fallback) + ")"
			}
			return "search[" + q(p.Value) + "]"
		case "store":
			return "rt.siteStore()"
		case "import":
			name, path, _ := strings.Cut(p.Value, ".")
			if where[name] == "client" && !imp.OnClient() {
				e.fail(&cdsl.Expr{}, "Data "+imp.Name+" is fetched on the server, but reads "+name+", fetched in the browser: fetch "+name+` on the server too (fetch: "server").`)
			}
			target := jsName(name)
			if inComponent && where[name] == "server" {
				// The loader's answer, by the Data's own name.
				target = "server[" + q(name) + "]"
			}
			if path == "" {
				return target
			}
			return "rt.read(" + target + ", " + pathList(strings.Split(path, ".")) + ")"
		}
		return q(p.Value)
	}
	paramsOf := func(imp pagedata.Import, inComponent bool) string {
		var fields []string
		for _, p := range imp.Params {
			fields = append(fields, q(p.Name)+": "+value(imp, p, inComponent))
		}
		return "rt.params({ " + strings.Join(fields, ", ") + " })"
	}
	ready := func(imp pagedata.Import, params string) string {
		var checks []string
		for _, name := range pagedata.RequiredParams(imp) {
			checks = append(checks, params+"["+q(name)+"]")
		}
		return strings.Join(checks, " && ")
	}
	reads := func(imps []pagedata.Import, from string) bool {
		for _, imp := range imps {
			for _, p := range imp.Params {
				if p.From == from {
					return true
				}
			}
		}
		return false
	}

	var b strings.Builder
	b.WriteString("// Generated by Duet Studio. Edit the page's Data and SEO settings instead.\n")
	b.WriteString("import { createFileRoute } from \"@tanstack/react-router\";\n")
	if len(client) > 0 {
		hooks := []string{}
		for _, imp := range client {
			if imp.Pages != nil {
				hooks = append(hooks, "useInfiniteQuery")
				break
			}
		}
		for _, imp := range client {
			if imp.Pages == nil {
				hooks = append(hooks, "useQuery")
				break
			}
		}
		b.WriteString("import { " + strings.Join(hooks, ", ") + " } from \"@tanstack/react-query\";\n")
	}
	if len(client)+len(own) > 0 {
		b.WriteString("import { useMemo } from \"react\";\n")
	}
	b.WriteString("import * as rt from \"../studio/runtime\";\n")
	if len(server)+len(client) > 0 {
		var names []string
		for _, imp := range page.Data {
			if imp.Source != "client" {
				names = append(names, queryName(imp.Name))
			}
		}
		b.WriteString("import { " + strings.Join(names, ", ") + " } from " + q("../queries/"+queriesFile(page)) + ";\n")
	}
	b.WriteString("import { " + e.def.name + " } from " + q("../pages/"+strings.TrimSuffix(e.def.file[len("src/pages/"):], ".tsx")) + ";\n\n")

	b.WriteString("export const Route = createFileRoute(" + q(routerPath(page.Path)) + ")({\n")
	if len(server) > 0 {
		// Server Data, in order: each awaited before the page renders, so
		// it's in the HTML (and its head); one without what it needs (no
		// store chosen yet) is left out, and drawn without.
		args := []string{"context: { queryClient }"}
		if reads(server, "route") {
			args = append(args, "params")
		}
		if reads(server, "query") {
			args = append(args, "location")
		}
		b.WriteString("  loader: async ({ " + strings.Join(args, ", ") + " }) => {\n")
		if reads(server, "query") {
			b.WriteString("    const search = location.search as Record<string, unknown>;\n")
		}
		// Each settled (rt.settled): a 404 is the page's not-found; any other
		// failure leaves it empty, with why in its status (imports.dish), and
		// the page draws without it.
		b.WriteString("    const imports: Record<string, rt.ImportStatus> = {};\n")
		var names []string
		for _, imp := range server {
			v := jsName(imp.Name)
			p := v + "Params"
			fetch := "queryClient.ensureQueryData(" + queryName(imp.Name) + "(" + p + "))"
			b.WriteString("    const " + p + " = " + paramsOf(imp, false) + ";\n")
			if check := ready(imp, p); check != "" {
				fetch = check + " ? " + fetch + " : null"
			}
			b.WriteString("    const " + v + " = await rt.settled(" + fetch + ", imports, " + q(imp.Name) + ");\n")
			names = append(names, q(imp.Name)+": "+v)
		}
		names = append(names, "imports")
		b.WriteString("    return { " + strings.Join(names, ", ") + " };\n  },\n")
		b.WriteString("  head: ({ loaderData, match }) => rt.pageHead(match.pathname, " + e.seoFields(page.SEO) + ", loaderData),\n")
	} else {
		b.WriteString("  head: ({ match }) => rt.pageHead(match.pathname, " + e.seoFields(page.SEO) + ", undefined),\n")
	}
	b.WriteString("  component: Page,\n});\n\n")

	b.WriteString("function Page() {\n")
	data := ""
	if len(server) > 0 {
		b.WriteString("  const server = Route.useLoaderData();\n")
		data = "server"
	}
	if len(client)+len(own) > 0 {
		if reads(client, "route") {
			b.WriteString("  const params = Route.useParams() as Record<string, string>;\n")
		}
		if reads(client, "query") {
			b.WriteString("  const search = Route.useSearch() as Record<string, unknown>;\n")
		}
		// Client Data: asked for in the browser, shown when it comes (empty
		// until then, as on the server's render).
		var fields, deps, statuses []string
		if len(server) > 0 {
			fields = append(fields, "...server")
			deps = append(deps, "server")
			statuses = append(statuses, "...server.imports")
		}
		for _, imp := range own {
			v := jsName(imp.Name)
			b.WriteString("  const " + v + " = rt.useClient(" + q(imp.Resource) + ");\n")
			fields = append(fields, q(imp.Name)+": "+v)
			deps = append(deps, v)
			statuses = append(statuses, q(imp.Name)+": rt.ownStatus("+v+")")
		}
		signedIn := false
		for _, imp := range client {
			signedIn = signedIn || signedInData(imp)
		}
		if signedIn {
			// Who's signed in: their data is asked for again when it changes.
			b.WriteString("  const session = rt.useSession();\n")
		}
		for _, imp := range client {
			v := jsName(imp.Name)
			p := v + "Params"
			b.WriteString("  const " + p + " = " + paramsOf(imp, true) + ";\n")
			options := queryName(imp.Name) + "(" + p + ")"
			if signedInData(imp) {
				options = queryName(imp.Name) + "(" + p + ", session)"
			}
			if check := ready(imp, p); check != "" {
				options = "{ ..." + options + ", enabled: Boolean(" + check + ") }"
			}
			if imp.Poll > 0 {
				// poll: asked for again that often while the page is open.
				options = "{ ..." + options + ", refetchInterval: " + strconv.Itoa(imp.Poll*1000) + " }"
			}
			if imp.Pages != nil {
				// A page at a time: its pages so far as one list, LoadMore the next.
				b.WriteString("  const " + v + "Query = useInfiniteQuery(" + options + ");\n")
				if imp.Live {
					b.WriteString("  rt.useLive(" + q(imp.Resource) + ", " + p + ", " + v + "Query);\n")
				}
				b.WriteString("  rt.usePager(" + q(page.ID) + ", " + q(imp.Name) + ", " + v + "Query);\n")
				b.WriteString("  const " + v + " = useMemo(() => rt.pagedItems(" + v + "Query.data), [" + v + "Query.data]);\n")
				fields = append(fields, q(imp.Name)+": "+v)
				deps = append(deps, v, v+"Query.isFetching", v+"Query.isFetchingNextPage", v+"Query.hasNextPage", v+"Query.error")
				statuses = append(statuses, q(imp.Name)+": rt.pagedStatus("+v+"Query)")
				continue
			}
			// Its query too, for where it is (imports.dish: fetching, failed).
			b.WriteString("  const " + v + "Query = useQuery(" + options + ");\n")
			if imp.Live {
				// live: its event stream followed, asked for again as it changes.
				b.WriteString("  rt.useLive(" + q(imp.Resource) + ", " + p + ", " + v + "Query);\n")
			}
			b.WriteString("  const " + v + " = " + v + "Query.data ?? null;\n")
			fields = append(fields, q(imp.Name)+": "+v)
			deps = append(deps, v, v+"Query.isFetching", v+"Query.error")
			statuses = append(statuses, q(imp.Name)+": rt.queryStatus("+v+"Query)")
		}
		fields = append(fields, "imports: { "+strings.Join(statuses, ", ")+" }")
		b.WriteString("  const data = useMemo(() => ({ " + strings.Join(fields, ", ") + " }), [" + strings.Join(deps, ", ") + "]);\n")
		data = "data"
	}
	dataProp := ""
	if data != "" {
		dataProp = " data={" + data + "}"
	}
	b.WriteString("  return (\n" +
		"    <rt.Page id=" + q(page.ID) + " pattern=" + q(page.Path) + " padded={" + boolString(padded) + "}" + dataProp + ">\n" +
		"      <" + e.def.name + " />\n    </rt.Page>\n  );\n}\n")
	return b.String()
}

func boolString(v bool) string {
	if v {
		return "true"
	}
	return "false"
}

// seoFields is a page's SEO as a function of its data (b): each field a
// Duet expression compiled like the page's own.
func (e *emitter) seoFields(seo *pagedata.SEO) string {
	if seo == nil {
		return "() => ({})"
	}
	var fields []string
	field := func(name, source string) {
		source = strings.TrimSpace(source)
		if source == "" {
			return
		}
		node, problem := cdsl.ParseExpression(source)
		if problem != nil {
			e.fail(&cdsl.Expr{}, "SEO "+name+": "+problem.Message)
		}
		var outside func(n *cdsl.Expr)
		outside = func(n *cdsl.Expr) {
			if n == nil {
				return
			}
			if n.Kind == cdsl.Ref {
				head := strings.Split(n.Name, ".")[0]
				switch head {
				case "state", "options", "event", "input":
					e.fail(n, "SEO "+name+" reads "+n.Name+": only the page's data and the store are known when it's rendered.")
				}
				if e.clientData[head] {
					e.fail(n, "SEO "+name+" reads "+head+", fetched in the browser: the page's head is made on the server, so fetch "+head+` there (fetch: "server").`)
				}
			}
			for _, child := range cdsl.Children(n) {
				outside(child)
			}
		}
		outside(node)
		code := e.expr(node, scope{options: "{}", aliases: map[string]string{}})
		if name == "schemaValues" {
			// A record, as it is: the head writes it as JSON-LD.
			fields = append(fields, name+": "+code)
			return
		}
		fields = append(fields, name+": rt.text("+code+")")
	}
	field("title", seo.Title)
	field("description", seo.Description)
	field("image", seo.Image)
	if seo.Schema != "" && seo.Values != "" {
		// Any schema.org type: its values worked out on the server, as the head is.
		field("schemaValues", seo.Values)
		fields = append(fields, "schema: "+q(seo.Schema))
	} else if seo.Schema != "" {
		fields = append(fields, "schema: "+q(seo.Schema), "subject: "+q(seo.Subject))
	}
	if seo.Index != nil && !*seo.Index {
		// Not for search engines: <meta name="robots" content="noindex">.
		fields = append(fields, "noindex: true")
	}
	if len(fields) == 0 {
		return "() => ({})"
	}
	return "(b) => ({ " + strings.Join(fields, ", ") + " })"
}

// dataServerTS is where every page import comes from, server only: never
// in the browser's bundle.
func dataServerTS(in Input, fields map[string]map[string]any) string {
	type spec struct {
		Source       string   `json:"source"`
		Path         string   `json:"path,omitempty"`
		Query        []string `json:"query,omitempty"`
		URL          string   `json:"url,omitempty"`
		Select       string   `json:"select,omitempty"`
		Secret       string   `json:"secret,omitempty"`
		SecretHeader string   `json:"secretHeader,omitempty"`
		Fields       any      `json:"fields,omitempty"`
		Pages        any      `json:"pages,omitempty"`
		Auth         bool     `json:"auth,omitempty"`
		// A data file's JSON, built in.
		Value json.RawMessage `json:"value,omitempty"`
	}
	table := map[string]map[string]spec{}
	for _, page := range in.Pages {
		if len(page.Data) == 0 {
			continue
		}
		table[page.ID] = map[string]spec{}
		for _, imp := range page.Data {
			if signedInData(imp) || imp.Source == "client" {
				// The browser asks for it, with the visitor's session; or it's
				// the visitor's own, never fetched.
				continue
			}
			s := spec{Source: imp.Source, Select: imp.Select}
			if imp.Source == "file" {
				s.Value = imp.Value
				if len(s.Value) == 0 {
					s.Value = json.RawMessage("null")
				}
			} else if imp.Source == "tenant" {
				resource := pagedata.Resources[imp.Resource]
				s.Path = resource.Path
				for _, p := range resource.Params {
					if !p.InPath {
						s.Query = append(s.Query, p.Name)
					}
				}
			} else {
				s.URL, s.Secret, s.SecretHeader, s.Auth = imp.URL, imp.Secret, imp.SecretHeader, imp.Auth
				if imp.Pages != nil {
					// Sent a page at a time, as { items, next }.
					pages := map[string]string{}
					if imp.Pages.Next != "" {
						pages["next"] = imp.Pages.Next
					}
					s.Pages = pages
				}
			}
			if f, ok := fields[page.ID][imp.Name]; ok {
				s.Fields = f
			}
			table[page.ID][imp.Name] = s
		}
	}
	raw, _ := json.MarshalIndent(table, "", "  ")
	// The visitor's token, for imports sent with it (auth: true): from the
	// project's own sign-in's cookie, when it has one.
	session := "\n/** The visitor's token, for an import sent with it: none without the project's own sign-in. */\nexport function sessionToken(): string | null {\n  return null;\n}\n"
	cookieImport := ""
	if in.Auth != nil {
		cookieImport = "import { getCookie } from \"@tanstack/react-start/server\";\nimport { SESSION_COOKIE } from \"./auth.server\";\n"
		session = "\n/** The visitor's token, for an import sent with it: the project's own sign-in's cookie. */\nexport function sessionToken(): string | null {\n  return getCookie(SESSION_COOKIE) ?? null;\n}\n"
	}
	return `// Generated by Duet Studio. Every page import is fetched here, on the
// server: where it comes from, and any key it's sent with, stay out of the
// browser. Secrets are the website's environment variables (SECRET_<NAME>).
// Used by the pages' server function (data.ts) and by /studio-data, where
// the apps fetch the imports that need a secret (routes/studio-data.ts).
` + cookieImport + `import { fetchSpec, project, type FetchSpec } from "./studio/fetch.server";

// The tenant API: the deployment's own (TENANT_API), or the one built against.
const TENANT_API = ` + q(in.APIURL) + `;

const IMPORTS: Record<string, Record<string, FetchSpec>> = ` + string(raw) + `;

/** One page import, or null when the page imports nothing by that name. */
export function importSpec(page: string, name: string): FetchSpec | null {
  return Object.hasOwn(IMPORTS, page) && Object.hasOwn(IMPORTS[page], name) ? IMPORTS[page][name] : null;
}

/**
 * One page import, fetched. For the page (trim): only the fields its code
 * reads (fields), the rest of each record never leaves the server. The apps
 * (/studio-data) get it whole: they're built from the page, not limited to it.
 */
export async function fetchPageImport(page: string, name: string, params: Record<string, string>, trim = false, token: string | null = null) {
  const spec = importSpec(page, name);
  if (!spec) throw new Error("404: no such import: " + page + "/" + name);
  const value = await fetchSpec(spec, params, process.env.TENANT_API || TENANT_API, token);
  if (!trim) return value;
  // A page of a paged list: its items trimmed, its next as it is.
  return spec.pages ? { ...value, items: project(value.items, spec.fields) } : project(value, spec.fields);
}
` + session
}

// dataTS is the pages' server function: every import is fetched through
// it, on the server, in rendering and in the browser alike.
const dataTS = `// Generated by Duet Studio. The pages' imports, fetched on the server.
import { createServerFn } from "@tanstack/react-start";
import { fetchPageImport, sessionToken } from "./data.server";

export const fetchImport = createServerFn({ method: "GET" })
  .validator((input: { page: string; name: string; params: Record<string, string> }) => input)
  .handler(({ data }) => fetchPageImport(data.page, data.name, data.params, true, sessionToken()));
`

// studioDataRoute is GET /studio-data/<page>/<name>?<params>: a page's import
// as JSON, for the apps, which can't hold the secret one is sent with.
const studioDataRoute = `// Generated by Duet Studio. A page's import, fetched by this website's
// server with any secret it needs, for the apps (StudioPageData).
import { createFileRoute } from "@tanstack/react-router";
import { fetchPageImport, importSpec } from "../data.server";

export const Route = createFileRoute("/studio-data/$page/$name")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        if (!importSpec(params.page, params.name)) return Response.json({ error: "not_found" }, { status: 404 });
        const query = Object.fromEntries(new URL(request.url).searchParams);
        // The app's own sign-in's token, for an import sent with it.
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "") || null;
        try {
          const data = await fetchPageImport(params.page, params.name, query, false, token);
          return Response.json(data, { headers: { "Cache-Control": "public, max-age=60" } });
        } catch (failure) {
          const missing = /\b404\b/.test(String((failure as Error)?.message ?? ""));
          return Response.json({ error: missing ? "not_found" : "unavailable" }, { status: missing ? 404 : 502 });
        }
      },
    },
  },
});
`

// accountSetting tells the runtime the project has its own sign-in: its
// addresses stay on the server (auth.server.ts).
// fontSettingJS is the site's typeface (Config's font), for its font link.
func fontSettingJS(in Input) string {
	font := in.Config.Field("font")
	if font == nil || font.Kind != js.JSONString || !config.FontFamily.MatchString(font.String) {
		return ""
	}
	return "\n      // The typeface everything is set in (Config's font).\n      font: " + q(font.String) + ","
}

func accountSetting(in Input) string {
	if in.Auth == nil {
		return ""
	}
	return "\n      // The project's own sign-in, through this site's server (/studio-auth).\n      auth: true,"
}

// siteJSON is the business's website settings (Studio's Release, SEO) and
// what the site knows of itself, for every page's head.
func siteJSON(in Input, name string) string {
	site := map[string]any{}
	if len(in.Site) > 0 {
		_ = json.Unmarshal(in.Site, &site)
	}
	site["app_name"] = name
	if _, ok := site["description"]; !ok && strings.TrimSpace(in.Description) != "" {
		site["description"] = in.Description
	}
	site["theme_color"] = palette(in.Config, false)["primary"]
	raw, _ := json.MarshalIndent(site, "", "  ")
	return string(raw) + "\n"
}

// robots.txt and a sitemap of the pages without parameters. Pages with them
// (a product's) are found by following the site's own links.
func robotsAndSitemap(in Input) (robots, sitemap string) {
	var meta struct {
		SiteURL   string `json:"site_url"`
		Indexable *bool  `json:"indexable"`
	}
	_ = json.Unmarshal(in.Site, &meta)
	site := strings.TrimRight(meta.SiteURL, "/")
	if !strings.HasPrefix(site, "https://") {
		site = ""
	}
	indexable := meta.Indexable == nil || *meta.Indexable
	robots = "User-agent: *\n"
	if indexable {
		robots += "Allow: /\n"
	} else {
		robots += "Disallow: /\n"
	}
	if site == "" || !indexable {
		return robots, ""
	}
	robots += "\nSitemap: " + site + "/sitemap.xml\n"
	var urls []string
	for _, page := range in.Pages {
		if strings.Contains(page.Path, "$") || page.Path == "*" {
			continue
		}
		// Left out: its SEO says so (sitemap: false), or it's not to be indexed.
		if page.SEO != nil && ((page.SEO.Sitemap != nil && !*page.SEO.Sitemap) || (page.SEO.Index != nil && !*page.SEO.Index)) {
			continue
		}
		urls = append(urls, "  <url><loc>"+htmlEscape(site+page.Path)+"</loc></url>")
	}
	sitemap = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n" +
		strings.Join(urls, "\n") + "\n</urlset>\n"
	return robots, sitemap
}

// homeRouteFile is the start page's route at the site's root.
const homeRouteFile = "page-home.tsx"

// rootedPages are the pages with the start page's at the root: the page
// that had "/" moves to "/<its id>" (or "/<its id>-page" if that's taken),
// so links to it still lead somewhere, and the start page answers at "/"
// as well (homeRoute). A start page with $params, or one already at "/",
// changes nothing.
func rootedPages(pages []dart.Page, entry dart.Page) ([]dart.Page, dart.Page) {
	if entry.Path == "/" || strings.Contains(entry.Path, "$") {
		return pages, entry
	}
	taken := map[string]bool{}
	for _, page := range pages {
		taken[page.Path] = true
	}
	out := make([]dart.Page, len(pages))
	for i, page := range pages {
		if page.Path == "/" {
			moved := "/" + page.ID
			if taken[moved] {
				moved += "-page"
			}
			page.Path = moved
		}
		out[i] = page
	}
	return out, entry
}

// withPackages is the site's dependencies and the Library's it uses.
func withPackages(base, extra map[string]string) map[string]string {
	if len(extra) == 0 {
		return base
	}
	all := make(map[string]string, len(base)+len(extra))
	for name, version := range base {
		all[name] = version
	}
	for name, version := range extra {
		all[name] = version
	}
	return all
}

// messagesSetting is the router's settings line for the project's messages
// (t("key")) and its language, or "" without any.
func messagesSetting(in Input) string {
	var probe map[string]json.RawMessage
	if len(in.Messages) == 0 || json.Unmarshal(in.Messages, &probe) != nil || len(probe) == 0 {
		return ""
	}
	var compact bytes.Buffer
	if json.Compact(&compact, in.Messages) != nil {
		return ""
	}
	language := in.Language
	if language == "" {
		language = "en"
	}
	return "\n      // What t(\"key\") says in each language, and the project's own.\n      messages: " + compact.String() + ",\n      language: " + q(language) + ","
}

// packageSettingsJS is the site's packages' settings (duet.json's
// packageSettings), for their code's context.settings.
func packageSettingsJS(in Input) string {
	if len(in.PackageSettings) == 0 {
		return ""
	}
	raw, _ := json.Marshal(in.PackageSettings)
	return "\n      // Its packages' settings (the editor's Packages), for their code.\n      packageSettings: " + string(raw) + ","
}
