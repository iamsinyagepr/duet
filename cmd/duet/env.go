package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/iamsinyagepr/duet/project"
)

// The project's .env (project/env.go), in duet dev: the site's server gets
// each value as SECRET_<NAME> (what Http(secret: "NAME") sends), and the
// editor's Environment lists and changes it.

// siteSecrets is the project's .env as the site's server reads it.
func siteSecrets(root string) map[string]string {
	env, _ := project.ReadEnv(root)
	secrets := map[string]string{}
	for name, value := range env {
		secrets["SECRET_"+name] = value
	}
	return secrets
}

// pushSecrets gives the running dev server the .env as it is now (the
// duet-hot plugin's /__duet_env), and returns it.
func pushSecrets(port int, token, root string, before map[string]string) map[string]string {
	now := siteSecrets(root)
	changes := map[string]any{}
	for name, value := range now {
		if before[name] != value {
			changes[name] = value
		}
	}
	for name := range before {
		if _, kept := now[name]; !kept {
			changes[name] = nil
		}
	}
	if len(changes) == 0 {
		return now
	}
	body, _ := json.Marshal(changes)
	request, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://localhost:%d/__duet_env", port), bytes.NewReader(body))
	if err != nil {
		return before
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Duet-Token", token)
	client := http.Client{Timeout: 3 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		return before
	}
	response.Body.Close()
	fmt.Println("duet: .env changed: the site's server has it")
	return now
}

type envVar struct {
	Name  string `json:"name"`
	Value string `json:"value"`
	// Package and Setting: the package setting it is, if it's one.
	Package string `json:"package,omitempty"`
	Setting string `json:"setting,omitempty"`
}

// serveEnv is the editor's Environment:
//
//	GET  /__duet/env   the .env's variables, and whether git ignores it
//	POST /__duet/env   {"set": {NAME: value, …}}: an empty value removes it
func (e *editor) serveEnv(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		env, err := project.ReadEnv(e.root)
		if err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
		// Which are package settings, named so.
		settings := map[string][2]string{}
		if loaded, err := load(e.root); err == nil {
			for _, pkg := range loaded.Packages {
				if pkg.Config.Package == nil {
					continue
				}
				for key := range pkg.Config.Package.Settings {
					settings[project.PackageEnvName(pkg.Name, key)] = [2]string{pkg.Name, key}
				}
			}
		}
		vars := []envVar{}
		for name, value := range env {
			v := envVar{Name: name, Value: value}
			if s, ok := settings[name]; ok {
				v.Package, v.Setting = s[0], s[1]
			}
			vars = append(vars, v)
		}
		sort.Slice(vars, func(i, j int) bool { return vars[i].Name < vars[j].Name })
		reply(w, http.StatusOK, map[string]any{"vars": vars, "ignored": envIgnored(e.root)})
	case http.MethodPost:
		var body struct {
			Set map[string]string `json:"set"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil || len(body.Set) == 0 {
			problem(w, http.StatusBadRequest, "bad request")
			return
		}
		for name, value := range body.Set {
			if strings.ContainsAny(value, "\r\n") {
				problem(w, http.StatusBadRequest, name+": a value is one line")
				return
			}
		}
		if err := project.SetEnv(e.root, body.Set); err != nil {
			problem(w, http.StatusBadRequest, err.Error())
			return
		}
		if err := ensureIgnored(e.root); err != nil {
			problem(w, http.StatusInternalServerError, err.Error())
			return
		}
		reply(w, http.StatusOK, map[string]any{"ok": true})
	default:
		problem(w, http.StatusMethodNotAllowed, "GET or POST")
	}
}

// envIgnored says whether the project's git leaves .env out.
func envIgnored(root string) bool {
	_, err := gitOutput(root, "check-ignore", "-q", ".env")
	return err == nil
}
