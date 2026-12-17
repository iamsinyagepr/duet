package web

import (
	"strconv"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/dart"
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/pagedata"
)

// ownData is what a component fetches itself: its usingClient's Tenant and
// Http reads (the customer's own, Client.…, is read live, never fetched).
func ownData(root *cdsl.Expr) []pagedata.Import {
	data, _ := pagedata.ReadComponentData(root)
	var out []pagedata.Import
	for _, imp := range data {
		if imp.Source != "client" {
			out = append(out, imp)
		}
	}
	return out
}

// spreads is whether a component's Fragment spreads into a parent's
// children list (cdsl.FragmentBuild): not one that fetches its own data,
// kept together as the apps keep it (their data is a widget around it).
func spreads(a *cdsl.Analysis) bool {
	return cdsl.FragmentBuild(a) && len(ownData(a.Root)) == 0
}

// componentData is each component's own data as a page of it
// ("component:<Name>"), for the site's import table (data.server.ts) and
// the apps' /studio-data: never routed.
func componentData(sources *js.Object[string]) []dart.Page {
	if sources == nil {
		return nil
	}
	var out []dart.Page
	for _, name := range sources.Keys() {
		source, _ := sources.Get(name)
		if own := ownDataOf(source); len(own) > 0 {
			out = append(out, dart.Page{ID: "component:" + name, Data: own})
		}
	}
	return out
}

// ownDataCache is each component source's own data, read once per text
// (duet dev compiles on every edit; most components are as they were).
var ownDataCache = struct {
	sync.Mutex
	bySource map[string][]pagedata.Import
}{bySource: map[string][]pagedata.Import{}}

func ownDataOf(source string) []pagedata.Import {
	ownDataCache.Lock()
	known, ok := ownDataCache.bySource[source]
	ownDataCache.Unlock()
	if ok {
		return known
	}
	own := ownData(cdsl.ParseSource(source).Root)
	ownDataCache.Lock()
	if len(ownDataCache.bySource) > 1000 {
		ownDataCache.bySource = map[string][]pagedata.Import{}
	}
	ownDataCache.bySource[source] = own
	ownDataCache.Unlock()
	return own
}

// ownDataLines are a component's lines asking for its own data where it's
// drawn, each through the site's server function, its params from its
// options (o), and the bindings it reads (b): its data over the page's.
func (e *emitter) ownDataLines(own []pagedata.Import) []string {
	owner := q(e.def.documentID)
	var lines, fields, statuses []string
	for _, imp := range own {
		v := jsName(imp.Name)
		p := v + "Params"
		var params []string
		for _, param := range imp.Params {
			value := q(param.Value)
			switch param.From {
			case "option":
				value = "o[" + q(param.Value) + "]"
			case "store":
				value = "rt.siteStore()"
			case "import":
				name, path, _ := strings.Cut(param.Value, ".")
				value = jsName(name)
				if path != "" {
					value = "rt.read(" + value + ", " + pathList(strings.Split(path, ".")) + ")"
				}
			}
			params = append(params, q(param.Name)+": "+value)
		}
		lines = append(lines, "const "+p+" = rt.params({ "+strings.Join(params, ", ")+" });")
		var checks []string
		for _, name := range pagedata.RequiredParams(imp) {
			checks = append(checks, p+"["+q(name)+"]")
		}
		enabled := ""
		if len(checks) > 0 {
			enabled = ", enabled: Boolean(" + strings.Join(checks, " && ") + ")"
		}
		poll := ""
		if imp.Poll > 0 {
			poll = ", refetchInterval: " + strconv.Itoa(imp.Poll*1000)
		}
		ask := "fetchImport({ data: { page: " + owner + ", name: " + q(imp.Name) + ", params: " + p + " } })"
		if pages := imp.Pages; pages != nil {
			// A page at a time, as a page's paged import is.
			first, next := "1", ""
			if pages.Start != nil {
				first = strconv.Itoa(*pages.Start)
			}
			if pages.Size != nil {
				next = "size: " + strconv.Itoa(*pages.Size)
			}
			if pages.Next != "" {
				first, next = "null", "cursor: true"
			}
			ask = "fetchImport({ data: { page: " + owner + ", name: " + q(imp.Name) + ", params: pageParam == null ? " + p + " : { ..." + p + ", " + q(pages.Param) + ": String(pageParam) } } })"
			lines = append(lines,
				"const "+v+"Query = useInfiniteQuery({ queryKey: ["+owner+", "+q(imp.Name)+", "+p+"], queryFn: ({ pageParam }): Promise<rt.ImportPage> => "+ask+", initialPageParam: "+first+" as string | number | null, getNextPageParam: rt.nextPage({ "+next+" }), staleTime: 60_000"+enabled+poll+" });",
				"rt.usePager("+owner+", "+q(imp.Name)+", "+v+"Query);",
				"const "+v+" = rt.pagedItems("+v+"Query.data);")
			lines = append(lines, live(imp, v)...)
			statuses = append(statuses, q(imp.Name)+": rt.pagedStatus("+v+"Query)")
		} else {
			lines = append(lines,
				"const "+v+"Query = useQuery({ queryKey: ["+owner+", "+q(imp.Name)+", "+p+"], queryFn: () => "+ask+", staleTime: 60_000"+enabled+poll+" });",
				"const "+v+" = "+v+"Query.data ?? null;")
			lines = append(lines, live(imp, v)...)
			statuses = append(statuses, q(imp.Name)+": rt.queryStatus("+v+"Query)")
		}
		fields = append(fields, q(imp.Name)+": "+v)
	}
	lines = append(lines, "const b = { ...s.bindings, "+strings.Join(fields, ", ")+", imports: { ...(s.bindings.imports as Record<string, unknown>), "+strings.Join(statuses, ", ")+" } };")
	return lines
}

// live is the line following an import's event stream (live: true), asking
// for it again as it changes; none for one that isn't live.
func live(imp pagedata.Import, v string) []string {
	if !imp.Live {
		return nil
	}
	return []string{"rt.useLive(" + q(imp.Resource) + ", " + v + "Params, " + v + "Query);"}
}
