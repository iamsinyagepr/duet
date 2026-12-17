package dart

import (
	"strconv"
	"strings"

	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/pagedata"
)

// StudioImport is one import as the Flutter runtime's StudioImport: a
// page's (StudioPageData around it in main.dart) or a component's own
// (around its build). The tenant's by API path, an external one by address,
// one sent with a secret through the website's server (dartImports.ts).
func StudioImport(item pagedata.Import) string {
	dartString := js.DartString
	fields := []string{"name: " + dartString(item.Name)}
	if item.Source == "client" {
		return "StudioImport(" + fields[0] + ", client: " + dartString(item.Resource) + ")"
	}
	switch {
	case item.Source == "tenant":
		resource := pagedata.Resources[item.Resource]
		fields = append(fields, "path: "+dartString(resource.Path))
		var query []string
		for _, param := range resource.Params {
			if !strings.Contains(resource.Path, "{"+param.Name+"}") {
				query = append(query, dartString(param.Name))
			}
		}
		if len(query) > 0 {
			fields = append(fields, "query: ["+strings.Join(query, ", ")+"]")
		}
	case item.Source == "file":
		// A data file's JSON, built into the app.
		value := string(item.Value)
		if value == "" {
			value = "null"
		}
		fields = append(fields, "value: "+dartString(value))
	case item.Secret != "":
		fields = append(fields, "viaSite: true")
	default:
		fields = append(fields, "url: "+dartString(item.URL))
	}
	if item.Select != "" && !(item.Source == "external" && item.Secret != "") {
		fields = append(fields, "select: "+dartString(item.Select))
	}
	// The signed-in customer's: asked with their session.
	if item.Source == "tenant" && pagedata.Resources[item.Resource].Auth || item.Auth {
		fields = append(fields, "auth: true")
	}
	if item.Poll > 0 {
		fields = append(fields, "poll: "+strconv.Itoa(item.Poll))
	}
	if item.Live && item.Source == "tenant" {
		fields = append(fields, "live: "+dartString(pagedata.LiveStreams[item.Resource]))
	}
	if p := item.Pages; p != nil {
		pages := []string{dartString(p.Param)}
		if p.Start != nil {
			pages = append(pages, "start: "+strconv.Itoa(*p.Start))
		}
		if p.Size != nil {
			pages = append(pages, "size: "+strconv.Itoa(*p.Size))
		}
		if p.Next != "" {
			pages = append(pages, "next: "+dartString(p.Next))
		}
		fields = append(fields, "pages: StudioPages("+strings.Join(pages, ", ")+")")
	}
	if len(item.Params) > 0 {
		params := make([]string, len(item.Params))
		for j, param := range item.Params {
			args := []string{dartString(param.Name), dartString(param.From)}
			if param.Value != "" || param.Fallback != nil {
				args = append(args, dartString(param.Value))
			}
			if param.Fallback != nil {
				args = append(args, dartString(*param.Fallback))
			}
			params[j] = "StudioImportParam(" + strings.Join(args, ", ") + ")"
		}
		fields = append(fields, "params: ["+strings.Join(params, ", ")+"]")
	}
	return "StudioImport(" + strings.Join(fields, ", ") + ")"
}
