package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/iamsinyagepr/duet"
	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/dart"
	"github.com/iamsinyagepr/duet/js"
	"github.com/iamsinyagepr/duet/project"
)

// diagnostic is a problem in one source.
type diagnostic struct {
	File     string // "pages/home.duet", or "" for the project
	Severity string // "error", "warning" or "info"
	Code     string
	Message  string
	From, To int // UTF-16 offsets
}

// diagnose is every problem in the project: its limits, each page's route,
// data and SEO, and what the compilers find, once each.
func diagnose(loaded *project.Loaded) []diagnostic {
	found := newFindings(loaded)
	result := duet.Compile(loaded.Project, loaded.Config.API())
	for _, d := range result.Diagnostics {
		found.compiler(d.DocumentID, d.Severity, d.Code, d.Message, d.From, d.To)
	}
	if len(loaded.Project.Pages) > 0 {
		if web, ok := duet.CompileWeb(loaded.Project, loaded.Config.API(), siteSettings(loaded)); ok {
			for _, d := range web.Diagnostics {
				found.compiler(d.DocumentID, d.Severity, d.Code, d.Message, d.From, d.To)
			}
		}
	}
	return found.sorted()
}

// diagnoseWeb is diagnose for one of duet dev's rebuilds: the project's
// limits, its pages', and what the website compile that writes the site
// found (web). The Flutter app's compile, the slow part of the full check,
// isn't on the way to the page: duet dev reports the full check after.
func diagnoseWeb(loaded *project.Loaded, web []dart.Diagnostic) []diagnostic {
	found := newFindings(loaded)
	for _, d := range web {
		found.compiler(d.DocumentID, d.Severity, d.Code, d.Message, d.From, d.To)
	}
	return found.sorted()
}

// findings gathers a check's diagnostics, each once, starting with the
// project's own (its limits, each page's route, data and SEO).
type findings struct {
	loaded *project.Loaded
	out    []diagnostic
	seen   map[string]bool
}

func newFindings(loaded *project.Loaded) *findings {
	f := &findings{loaded: loaded, seen: map[string]bool{}}
	if field, message, ok := duet.Validate(loaded.Project); !ok {
		f.add(diagnostic{Severity: "error", Code: "project", Message: field + " " + message})
	}
	for documentID, problems := range loaded.Problems {
		for _, p := range problems {
			code := "page"
			if f.loaded.IsClash(documentID, p.Message) {
				code = "package" // a name a package gives too (onlyClashes)
			}
			f.add(diagnostic{File: f.fileOf(documentID), Severity: "error", Code: code, Message: p.Message, From: p.From, To: p.To})
		}
	}
	f.messages()
	f.provider()
	f.account()
	f.hints()
	return f
}

// hints are the best-practice hints (cdsl/hints.go) in the project's own
// sources, not its packages': warnings, each with the guide that explains it.
func (f *findings) hints() {
	for _, file := range f.loaded.Files {
		if strings.HasPrefix(file.Path, project.PackagesDir+"/") {
			continue
		}
		for _, d := range cdsl.BestPracticeHints(parsedRoot(file.Source)) {
			f.add(diagnostic{File: file.Path, Severity: d.Severity, Code: d.Code, Message: d.Message, From: d.From, To: d.To})
		}
	}
}

// shopNames are what the upskale provider brings: a business's stores,
// menus, carts and orders (Tenant.… and Client.… data are its too).
var shopNames = map[string]bool{
	"AddConfiguredProduct": true, "SubmitExampleOrder": true, "PlaceOrder": true, "ConfirmDeliveryPoint": true,
	"SetCheckout": true, "SetTip": true, "CancelOrder": true, "SubmitReview": true, "SaveAddress": true,
	"ResetPassword": true, "SavePreviewAddress": true, "ResetPreviewPassword": true, "SignOutPreviewCustomer": true,
	"PayOrder": true, "SignIn": true, "SignUp": true, "SignOut": true, "SearchPlaces": true, "ChoosePlace": true,
	"UseMyLocation": true, "ChooseCity": true, "SearchStores": true, "ChooseStore": true, "ToggleOption": true,
	"ChangeCartLine": true, "RemoveCartLine": true, "OpenOrder": true, "RemoveAddress": true, "OpenProduct": true,
	"AddToCart": true, "Route.order": true, "Route.product": true, "Route.category": true,
	"formatMoney": true, "discountPercent": true, "Schema.product": true, "Schema.restaurant": true,
}

// provider reports the shop's features in a project whose duet.json doesn't
// name the upskale provider (providers.upskale): they need it. Tenant.…
// queries don't: with no API address they read the sandbox.
func (f *findings) provider() {
	if f.loaded.Config.Providers.Upskale != nil {
		return
	}
	// The project's own sign-in answers for these instead.
	own := f.loaded.Config.Providers.Auth != nil
	ownAuth := map[string]bool{"SignIn": true, "SignUp": true, "SignOut": true, "Client.session": true}
	for _, file := range f.loaded.Files {
		root := parsedRoot(file.Source)
		var walk func(e *cdsl.Expr)
		walk = func(e *cdsl.Expr) {
			if e == nil {
				return
			}
			name := ""
			switch {
			case e.Kind == cdsl.Call && own && ownAuth[e.Name]:
			// Tenant.… queries need no provider: without one they read the sandbox (Config.API).
			case e.Kind == cdsl.Call && (shopNames[e.Name] || strings.HasPrefix(e.Name, "Client.")):
				name = e.Name
			case e.Kind == cdsl.Ref && (strings.HasPrefix(e.Name, "Route.product") || strings.HasPrefix(e.Name, "Route.order") || strings.HasPrefix(e.Name, "Route.category")):
				name = e.Name
			}
			if name != "" {
				f.add(diagnostic{File: file.Path, Severity: "error", Code: "provider", From: e.From, To: e.To,
					Message: name + " is the upskale provider's: name it in duet.json (\"providers\": { \"upskale\": { \"api\": \"…\" } })."})
			}
			for _, child := range cdsl.Children(e) {
				walk(child)
			}
		}
		walk(root)
	}
}

// account checks duet.json's providers.auth: where it signs in, and who a
// token is for, are web addresses (http only to localhost); and Http(auth:
// true) needs it.
func (f *findings) account() {
	auth := f.loaded.Config.Providers.Auth
	if auth != nil {
		for _, field := range []struct {
			name, value string
			required    bool
		}{{"signIn", auth.SignIn, true}, {"me", auth.Me, true}, {"signUp", auth.SignUp, false}, {"signOut", auth.SignOut, false}} {
			switch {
			case field.value == "" && field.required:
				f.add(diagnostic{File: "duet.json", Severity: "error", Code: "auth", Message: "providers.auth." + field.name + " is needed: the address " + map[string]string{"signIn": "an email and password are posted to", "me": "that says who a token is for"}[field.name] + "."})
			case field.value != "" && !webAddress(field.value):
				f.add(diagnostic{File: "duet.json", Severity: "error", Code: "auth", Message: "providers.auth." + field.name + " is an https address (http only to localhost while developing)."})
			}
		}
		return
	}
	for _, file := range f.loaded.Files {
		root := parsedRoot(file.Source)
		var walk func(e *cdsl.Expr)
		walk = func(e *cdsl.Expr) {
			if e == nil {
				return
			}
			if e.IsCall("Http") && cdsl.LiteralValue(e.Arg("auth")).Truthy() {
				f.add(diagnostic{File: file.Path, Severity: "error", Code: "auth", From: e.From, To: e.To,
					Message: "auth: true sends the signed-in visitor's token: name where they sign in, in duet.json (\"providers\": { \"auth\": { \"signIn\": \"…\", \"me\": \"…\" } })."})
			}
			for _, child := range cdsl.Children(e) {
				walk(child)
			}
		}
		walk(root)
	}
}

// webAddress is an https address, or http to this machine.
func webAddress(value string) bool {
	u, err := url.Parse(value)
	if err != nil || u.Host == "" {
		return false
	}
	host := u.Hostname()
	return u.Scheme == "https" || u.Scheme == "http" && (host == "localhost" || host == "127.0.0.1" || host == "::1")
}

// messages checks each t("key") against messages/: a warning without one in
// the project's own language, a note for each other language without it.
func (f *findings) messages() {
	var tables map[string]map[string]json.RawMessage
	if len(f.loaded.Project.Messages) == 0 || json.Unmarshal(f.loaded.Project.Messages, &tables) != nil {
		return
	}
	own := f.loaded.Project.DefaultLanguage
	if own == "" {
		own = "en"
	}
	languages := make([]string, 0, len(tables))
	for language := range tables {
		languages = append(languages, language)
	}
	sort.Strings(languages)
	for _, file := range f.loaded.Files {
		root := parsedRoot(file.Source)
		if root == nil {
			continue
		}
		var walk func(e *cdsl.Expr)
		walk = func(e *cdsl.Expr) {
			if e == nil {
				return
			}
			if e.IsCall("t") && len(e.Positional) > 0 {
				if key := cdsl.LiteralValue(e.Positional[0]); key.Kind() == js.String {
					if _, ok := tables[own][key.Str()]; !ok {
						f.add(diagnostic{File: file.Path, Severity: "warning", Code: "messages", From: e.From, To: e.To,
							Message: "t(\"" + key.Str() + "\") has no message in messages/" + own + ".json: it shows the key."})
					}
					for _, language := range languages {
						if _, ok := tables[language][key.Str()]; !ok && language != own {
							f.add(diagnostic{File: file.Path, Severity: "info", Code: "messages", From: e.From, To: e.To,
								Message: "t(\"" + key.Str() + "\") has no message in messages/" + language + ".json: it shows " + own + "'s."})
						}
					}
				}
			}
			for _, child := range cdsl.Children(e) {
				walk(child)
			}
		}
		walk(root)
	}
}

func (f *findings) add(d diagnostic) {
	key := fmt.Sprintf("%s|%d|%d|%s", d.File, d.From, d.To, d.Message)
	if !f.seen[key] {
		f.seen[key] = true
		f.out = append(f.out, d)
	}
}

// compiler adds what a compiler found in a document.
func (f *findings) compiler(documentID, severity, code, message string, from, to int) {
	f.add(diagnostic{File: f.fileOf(documentID), Severity: severity, Code: code, Message: message, From: from, To: to})
}

func (f *findings) fileOf(documentID string) string {
	if file := f.loaded.FileFor(documentID); file != nil {
		return file.Path
	}
	if path, _, ok := f.loaded.PackageSource(documentID); ok {
		return path
	}
	return ""
}

func (f *findings) sorted() []diagnostic {
	sort.SliceStable(f.out, func(i, j int) bool {
		if f.out[i].File != f.out[j].File {
			return f.out[i].File < f.out[j].File
		}
		return f.out[i].From < f.out[j].From
	})
	return f.out
}

// report prints diagnostics as file:line:col: severity: message, and how
// many errors there were.
func report(w io.Writer, loaded *project.Loaded, diagnostics []diagnostic) int {
	errors := 0
	for _, d := range diagnostics {
		if d.Severity == "error" {
			errors++
		}
		where := project.ConfigFile
		if d.File != "" {
			line, col := 1, 1
			for _, f := range loaded.Files {
				if f.Path == d.File {
					line, col = project.Position(f.Source, d.From)
				}
			}
			if strings.HasPrefix(d.File, project.PackagesDir+"/") {
				name := strings.TrimSuffix(d.File[strings.LastIndex(d.File, "/")+1:], project.Ext)
				if _, source, ok := loaded.PackageSource("component:" + name); ok {
					line, col = project.Position(source, d.From)
				}
			}
			where = fmt.Sprintf("%s:%d:%d", d.File, line, col)
		}
		fmt.Fprintf(w, "%s: %s: %s\n", where, d.Severity, d.Message)
		if page, ok := cdsl.HintDocs[d.Code]; ok {
			fmt.Fprintf(w, "    see %s%s\n", docsSite, page)
		}
	}
	return errors
}

func load(dir string) (*project.Loaded, error) {
	root, err := project.Find(dir)
	if err != nil {
		return nil, err
	}
	return project.Load(root)
}

func runCheck(args []string) error {
	flags := flag.NewFlagSet("check", flag.ExitOnError)
	hook := flags.Bool("hook", false, "run as Claude Code's PostToolUse hook: read the edit from stdin, report errors on stderr, exit 2 when there are any")
	flags.Parse(args)
	if *hook {
		return checkHook()
	}
	dir := "."
	if flags.NArg() > 0 {
		dir = flags.Arg(0)
	}
	loaded, err := load(dir)
	if err != nil {
		return err
	}
	diagnostics := diagnose(loaded)
	errors := report(os.Stdout, loaded, diagnostics)
	files := len(loaded.Files)
	if errors > 0 {
		fmt.Printf("%d %s in %d %s\n", errors, plural(errors, "error", "errors"), files, plural(files, "file", "files"))
		return checkFailed{errors}
	}
	warnings := len(diagnostics) - errors
	summary := fmt.Sprintf("%d %s checked", files, plural(files, "file", "files"))
	if warnings > 0 {
		summary += fmt.Sprintf(", %d %s", warnings, plural(warnings, "warning", "warnings"))
	}
	fmt.Println(summary + ": no errors")
	return nil
}

// checkHook is duet check after each of Claude's edits in duet dev's editor
// (claude.go's settings): the project checked, and its errors handed back
// to Claude (stderr, exit 2) to fix before it moves on. An edit to anything
// but the project's sources says nothing.
func checkHook() error {
	var input struct {
		Cwd       string `json:"cwd"`
		ToolInput struct {
			FilePath string `json:"file_path"`
		} `json:"tool_input"`
	}
	_ = json.NewDecoder(io.LimitReader(os.Stdin, 1<<20)).Decode(&input)
	path := filepath.ToSlash(input.ToolInput.FilePath)
	if path != "" && !project.IsSource(path) && !strings.HasSuffix(path, ".json") {
		return nil
	}
	dir := input.Cwd
	if dir == "" {
		dir = "."
	}
	loaded, err := load(dir)
	if err != nil {
		fmt.Fprintln(os.Stderr, "duet check: "+err.Error())
		os.Exit(2)
	}
	var out strings.Builder
	if errors := report(&out, loaded, diagnose(loaded)); errors > 0 {
		fmt.Fprintf(os.Stderr, "duet check found %d %s. Fix %s before moving on:\n%s", errors, plural(errors, "error", "errors"), plural(errors, "it", "them"), out.String())
		os.Exit(2)
	}
	return nil
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

// flagsAnywhere lets flags follow positional arguments (duet new shop --template store).
func flagsAnywhere(args []string) []string {
	var flags, rest []string
	for i := 0; i < len(args); i++ {
		if strings.HasPrefix(args[i], "-") {
			flags = append(flags, args[i])
			if !strings.Contains(args[i], "=") && i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				flags = append(flags, args[i+1])
				i++
			}
			continue
		}
		rest = append(rest, args[i])
	}
	return append(flags, rest...)
}

// parsed is each source's tree, kept: the checks above only read them, and
// duet dev runs them on every rebuild, with most sources as they were.
var parsed = struct {
	sync.Mutex
	bySource map[string]*cdsl.Expr
}{bySource: map[string]*cdsl.Expr{}}

// docsSite is where the guides are published (studio's docsMarkdown.ts, DOCS_SITE).
const docsSite = "https://iamsinyagepr.github.io/duet"

// parsedRoot is a source's tree, parsed once per text. Read it, never change it.
func parsedRoot(source string) *cdsl.Expr {
	parsed.Lock()
	defer parsed.Unlock()
	if root, ok := parsed.bySource[source]; ok {
		return root
	}
	if len(parsed.bySource) > 2000 {
		parsed.bySource = map[string]*cdsl.Expr{}
	}
	root := cdsl.ParseSource(source).Root
	parsed.bySource[source] = root
	return root
}
