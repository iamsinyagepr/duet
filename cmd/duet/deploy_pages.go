package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/iamsinyagepr/duet/project"
)

// deployPages puts the built site on GitHub Pages with the person's gh:
// the repo is the project's own on GitHub (its origin), or else one named
// after the project in their account, made public the first time. The site
// is rendered into files (deploykit/github/pages.mjs), pushed to the repo's
// gh-pages branch, and Pages is switched on for that branch.
func (e *editor) deployPages(ctx context.Context, j *deployJob, gh string, loaded *project.Loaded, name, dir string, files []outFile) error {
	// Pages serves files: nothing of the site's own server runs there. Its
	// page data is fetched in the browser instead, when it can be.
	browserData, err := pagesData(files)
	if err != nil {
		return err
	}

	login, err := ghOut(ctx, gh, "", "api", "user", "--jq", ".login")
	if err != nil || login == "" {
		return errors.New("gh isn't signed in: sign in first")
	}
	owner, repo := login, name
	if o, r, ok := githubOrigin(e.root); ok {
		owner, repo = o, r
		j.say("The project's repo on GitHub: " + owner + "/" + repo)
	} else {
		j.say("The repo on GitHub: " + owner + "/" + repo)
	}
	slug := owner + "/" + repo

	// Where the site is served: <owner>.github.io/<repo>/, at the root for
	// the <owner>.github.io repo or one with its own domain.
	base := "/" + repo + "/"
	if strings.EqualFold(repo, owner+".github.io") {
		base = "/"
	} else if cname, err := ghOut(ctx, gh, "", "api", "repos/"+slug+"/pages", "--jq", ".cname // empty"); err == nil && cname != "" {
		base = "/"
	}
	if err := pagesConfig(dir, base); err != nil {
		return err
	}
	for path, content := range browserData {
		if err := os.WriteFile(filepath.Join(dir, filepath.FromSlash(path)), []byte(content), 0o644); err != nil {
			return err
		}
	}
	if len(browserData) > 0 {
		j.say("Page data: fetched in the browser (GitHub Pages has no server).")
		checkTenantCORS(ctx, j, loaded.Config.API(), "https://"+strings.ToLower(owner)+".github.io")
	}

	j.say("npm install…")
	if err := runLogged(ctx, j, dir, "npm", "install", "--no-audit", "--no-fund"); err != nil {
		return err
	}
	j.say("npm run build…")
	if err := runLogged(ctx, j, dir, "npm", "run", "build"); err != nil {
		return err
	}
	if err := writeKit(dir, "deploykit/github/pages.mjs", "pages.mjs", name); err != nil {
		return err
	}
	paths, _ := json.Marshal(staticPaths(loaded))
	j.say("The pages, as files…")
	if err := runLogged(ctx, j, dir, "node", "pages.mjs", base, string(paths)); err != nil {
		return err
	}

	// The repo, made the first time.
	if _, err := ghOut(ctx, gh, "", "repo", "view", slug, "--json", "name"); err != nil {
		j.say("gh repo create " + slug + " --public (GitHub Pages is free for public repos)")
		if err := runLogged(ctx, j, "", gh, "repo", "create", slug, "--public", "--description", "The "+loaded.Config.Name+" website, made with Duet."); err != nil {
			return err
		}
	}

	// The files, as the gh-pages branch's one commit (pushed over the last).
	site := filepath.Join(dir, "dist", "client")
	os.RemoveAll(filepath.Join(site, ".git"))
	helper := "!\"" + filepath.ToSlash(gh) + "\" auth git-credential"
	git := func(args ...string) error {
		full := append([]string{"-c", "credential.helper=", "-c", "credential.helper=" + helper,
			"-c", "user.name=" + login, "-c", "user.email=" + login + "@users.noreply.github.com", "-c", "core.autocrlf=false"}, args...)
		return runLogged(ctx, j, site, "git", full...)
	}
	j.say("git push → " + slug + " gh-pages…")
	for _, step := range [][]string{
		{"init", "-q", "-b", "gh-pages"},
		{"add", "-A"},
		{"commit", "-q", "-m", "Deploy from Duet"},
		{"push", "--force", "https://github.com/" + slug + ".git", "gh-pages:gh-pages"},
	} {
		if err := git(step...); err != nil {
			return err
		}
	}
	os.RemoveAll(filepath.Join(site, ".git"))

	// Pages, served from that branch.
	address, err := ghOut(ctx, gh, "", "api", "repos/"+slug+"/pages", "--jq", ".html_url")
	if err != nil {
		j.say("Switching GitHub Pages on, from the gh-pages branch…")
		if err := runLogged(ctx, j, "", gh, "api", "-X", "POST", "repos/"+slug+"/pages", "-f", "source[branch]=gh-pages", "-f", "source[path]=/", "--silent"); err != nil {
			return err
		}
		address, _ = ghOut(ctx, gh, "", "api", "repos/"+slug+"/pages", "--jq", ".html_url")
	}
	if address == "" {
		address = "https://" + strings.ToLower(owner) + ".github.io" + base
	}
	j.mu.Lock()
	j.url = address
	j.mu.Unlock()
	j.say("Deployed. GitHub takes a minute or so to put a new version live.")
	return nil
}

// pagesData is what a site's page data becomes on GitHub Pages, with no
// server: data.ts, the pages' server function, calls the same fetching in
// the browser (and while pages.mjs renders the pages), through copies of
// data.server.ts and studio/fetch.server.ts that the browser may import.
// A site whose server does more can't go there: an import sent with a
// secret or the visitor's sign-in, a request (Request), its own sign-in.
func pagesData(files []outFile) (map[string]string, error) {
	byPath := map[string]string{}
	for _, f := range files {
		byPath[f.Path] = f.Content
	}
	for path := range byPath {
		if strings.HasSuffix(path, ".server.ts") && path != "src/data.server.ts" && path != "src/studio/fetch.server.ts" {
			why := "its own server"
			switch path {
			case "src/requests.server.ts":
				why = "requests (Request) its server sends"
			case "src/auth.server.ts":
				why = "its own sign-in"
			}
			return nil, errors.New("this site uses " + why + ", which GitHub Pages can't run: deploy it to Vercel or Cloudflare instead")
		}
	}
	server, ok := byPath["src/data.server.ts"]
	if !ok {
		return nil, nil
	}
	if secretUse.MatchString(server) {
		return nil, errors.New("a page's data is fetched with a secret (Http(secret: …)), which can't be in a browser: deploy this site to Vercel or Cloudflare instead")
	}
	if regexp.MustCompile(`"auth":\s*true`).MatchString(server) {
		return nil, errors.New("a page's data is fetched as the signed-in visitor, which needs the site's server: deploy this site to Vercel or Cloudflare instead")
	}
	fetcher, ok := byPath["src/studio/fetch.server.ts"]
	if !ok {
		return nil, errors.New("the site's build has no studio/fetch.server.ts")
	}
	note := "// GitHub Pages (Duet's Deploy): no server, so this runs in the browser.\n"
	browser := strings.Replace(server, "./studio/fetch.server", "./studio/fetch.browser", 1)
	browser = strings.Replace(browser, "process.env.TENANT_API || TENANT_API", "TENANT_API", 1)
	if strings.Contains(browser, "process.env") || strings.Contains(browser, "@tanstack/react-start/server") {
		return nil, errors.New("the site's page data needs its server: deploy it to Vercel or Cloudflare instead")
	}
	return map[string]string{
		"src/data.browser.ts":         note + browser,
		"src/studio/fetch.browser.ts": note + fetcher,
		"src/data.ts": `// Generated by Duet Studio for GitHub Pages: the pages' imports, fetched in
// the browser (and while the pages are rendered into files), as there's no server.
import { fetchPageImport } from "./data.browser";

type Input = { page: string; name: string; params: Record<string, string> };

export const fetchImport = ({ data }: { data: Input }) => fetchPageImport(data.page, data.name, data.params, true, null);
`,
	}, nil
}

// checkTenantCORS asks the tenant API whether it answers a browser on the
// site's address (the business's allowed sites, in its console), and says
// in the log when it doesn't: the pages would load without their data.
func checkTenantCORS(ctx context.Context, j *deployJob, api, origin string) {
	if api == "" {
		return
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodOptions, strings.TrimRight(api, "/")+"/api/v1/stores", nil)
	if err != nil {
		return
	}
	request.Header.Set("Origin", origin)
	request.Header.Set("Access-Control-Request-Method", "GET")
	client := http.Client{Timeout: 10 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		j.say("Couldn't reach the tenant API to check it answers " + origin + ".")
		return
	}
	response.Body.Close()
	allowed := response.Header.Get("Access-Control-Allow-Origin")
	if allowed == "*" || strings.EqualFold(allowed, origin) {
		j.say("The tenant API answers browsers on " + origin + ".")
		return
	}
	j.say("Heads up: the tenant API doesn't answer browsers on " + origin + " yet, so pages would show no data. Add " + origin + " to the business's allowed sites (its console's CORS setting).")
}

// pagesConfig has the build served under base, in TanStack Start's SPA mode
// (whose app, started in the shell, goes on to load the address's page).
// pages.mjs renders the pages and the shell itself.
func pagesConfig(dir, base string) error {
	file := filepath.Join(dir, "vite.config.ts")
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	text := string(raw)
	const define, start, router = "defineConfig(({ command }) => ({", "tanstackStart({", "router: {"
	if !strings.Contains(text, define) || !strings.Contains(text, start) || !strings.Contains(text, router) {
		return errors.New("the site's vite.config.ts isn't as Duet writes it")
	}
	text = strings.Replace(text, define, define+"\n  base: "+jsString(base)+",", 1)
	text = strings.Replace(text, start, start+"\n      spa: { enabled: true },\n      prerender: { autoStaticPathsDiscovery: false, crawlLinks: false },", 1)
	if base != "/" {
		text = strings.Replace(text, router, router+"\n        basepath: "+jsString(strings.TrimSuffix(base, "/"))+",", 1)
	}
	return os.WriteFile(file, []byte(text), 0o644)
}

func jsString(s string) string {
	raw, _ := json.Marshal(s)
	return string(raw)
}

// staticPaths is the pages with an address of their own (not one with a
// parameter, such as /orders/$id: the shell serves those): "/" first.
func staticPaths(loaded *project.Loaded) []string {
	paths := []string{"/"}
	for _, page := range loaded.Project.Pages {
		if page.Path != "" && page.Path != "/" && !strings.Contains(page.Path, "$") {
			paths = append(paths, page.Path)
		}
	}
	return paths
}

var githubRemote = regexp.MustCompile(`github\.com[:/]([A-Za-z0-9-]+)/([A-Za-z0-9._-]+?)(\.git)?/?$`)

// githubOrigin is the project's origin, if that's a repo on GitHub.
func githubOrigin(root string) (owner, repo string, ok bool) {
	out, err := exec.Command("git", "-C", root, "remote", "get-url", "origin").Output()
	if err != nil {
		return "", "", false
	}
	m := githubRemote.FindStringSubmatch(strings.TrimSpace(string(out)))
	if m == nil {
		return "", "", false
	}
	return m[1], m[2], true
}

// ghOut runs gh and gives its output, trimmed.
func ghOut(ctx context.Context, gh, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, gh, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "NO_COLOR=1", "GH_PROMPT_DISABLED=1")
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("gh %s: %w", strings.Join(args[:min(len(args), 2)], " "), err)
	}
	return strings.TrimSpace(string(out)), nil
}
