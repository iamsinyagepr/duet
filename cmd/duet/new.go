package main

import (
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

//go:embed all:templates
var templates embed.FS

var templateNames = []string{"site", "app", "store"}

var projectName = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,99}$`)
var storefrontTemplateName = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*$`)

type storefrontTemplate struct {
	ID string `json:"id"`
}

func embeddedStorefrontTemplates() (map[string]struct{}, error) {
	raw, err := templates.ReadFile("templates/catalog.json")
	if err != nil {
		return nil, fmt.Errorf("read storefront template catalog: %w", err)
	}
	var catalog []storefrontTemplate
	if err := json.Unmarshal(raw, &catalog); err != nil {
		return nil, fmt.Errorf("decode storefront template catalog: %w", err)
	}
	ids := make(map[string]struct{}, len(catalog))
	for _, item := range catalog {
		if !storefrontTemplateName.MatchString(item.ID) {
			return nil, fmt.Errorf("invalid storefront template ID %q", item.ID)
		}
		if _, exists := ids[item.ID]; exists {
			return nil, fmt.Errorf("duplicate storefront template ID %q", item.ID)
		}
		ids[item.ID] = struct{}{}
	}
	return ids, nil
}

// title is a project's name as a person reads it: "my-shop" → "My Shop".
func title(name string) string {
	words := strings.FieldsFunc(name, func(r rune) bool { return r == '-' || r == '_' || r == '.' })
	for i, w := range words {
		words[i] = strings.ToUpper(w[:1]) + w[1:]
	}
	return strings.Join(words, " ")
}

func runNew(args []string) error {
	flags := flag.NewFlagSet("new", flag.ExitOnError)
	template := flags.String("template", "site", "site, app, store or a storefront template slug")
	flags.Parse(flagsAnywhere(args))
	if flags.NArg() != 1 {
		return errors.New("usage: duet new <name> [--template site|app|store|<storefront-template>]")
	}
	dir := flags.Arg(0)
	name := strings.ToLower(filepath.Base(dir))
	if dir == "." {
		wd, _ := os.Getwd()
		name = strings.ToLower(filepath.Base(wd))
	}
	if !projectName.MatchString(name) {
		return fmt.Errorf("%q isn't a usable project name: lowercase letters, digits, dots, dashes and underscores", name)
	}
	storefrontTemplates, err := embeddedStorefrontTemplates()
	if err != nil {
		return err
	}
	known := false
	for _, t := range templateNames {
		known = known || t == *template
	}
	_, storefront := storefrontTemplates[*template]
	known = known || storefront
	if !known {
		names := append([]string{}, templateNames...)
		for name := range storefrontTemplates {
			names = append(names, name)
		}
		sort.Strings(names[len(templateNames):])
		return fmt.Errorf("unknown template %q: %s", *template, strings.Join(names, ", "))
	}
	if entries, err := os.ReadDir(dir); err == nil && len(entries) > 0 {
		return fmt.Errorf("%s isn't empty", dir)
	}
	root := path.Join("templates", *template)
	replace := strings.NewReplacer("{{name}}", name, "{{title}}", title(name))
	err = fs.WalkDir(templates, root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		raw, err := templates.ReadFile(p)
		if err != nil {
			return err
		}
		target := filepath.Join(dir, filepath.FromSlash(strings.TrimPrefix(p, root+"/")))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		return os.WriteFile(target, []byte(replace.Replace(string(raw))), 0o644)
	})
	if err != nil {
		return err
	}
	if err := ensureIgnored(dir); err != nil {
		return err
	}
	fmt.Printf("Made %s (%s).\n", dir, *template)
	// npm create @upskale/duet says what's next itself: its project runs
	// duet through npm, not from the PATH.
	if os.Getenv("DUET_CREATE") != "" {
		return nil
	}
	fmt.Println()
	switch *template {
	case "app":
		fmt.Printf("  cd %s\n  duet build --target flutter\n  cd dist/flutter && flutter run\n", dir)
	case "store":
		fmt.Printf("  cd %s\n  duet dev\n\nIts Tenant data comes from the sandbox (a sample business's stores and menu).\nPut your business's API address in duet.json (providers.upskale.api) for its real stores.\n", dir)
	default:
		if storefront {
			fmt.Printf("  cd %s\n  duet dev\n\nIts Tenant data comes from the sandbox (a sample business's stores and menu).\nPut your business's API address in duet.json (providers.upskale.api) for its real stores.\n", dir)
		} else {
			fmt.Printf("  cd %s\n  duet dev\n", dir)
		}
	}
	return nil
}
