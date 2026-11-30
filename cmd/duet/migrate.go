package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/project"
)

// runMigrate brings older sources to Duet: a folder's .cdsl files (CDSL) and .flx files (Flux, the
// name before Duet) renamed to .duet, a Flux project's flux.json to duet.json and its .flux/ folder to
// .duet/; or a project exported from Duet Studio (<name>.upskale.json) laid out as a Duet project.
func runMigrate(args []string) error {
	flags := flag.NewFlagSet("migrate", flag.ExitOnError)
	out := flags.String("out", "", "for a Studio project file: the folder to write (default: its name)")
	flags.Parse(flagsAnywhere(args))
	target := "."
	if flags.NArg() > 0 {
		target = flags.Arg(0)
	}
	if strings.HasSuffix(target, ".json") {
		return importStudio(target, *out)
	}
	renamed := 0
	move := func(from, to string) error {
		if _, err := os.Stat(to); err == nil {
			return fmt.Errorf("%s and %s both exist: keep one", from, to)
		}
		if err := os.Rename(from, to); err != nil {
			return err
		}
		fmt.Printf("%s → %s\n", from, to)
		renamed++
		return nil
	}
	var projects []string // folders whose flux.json became duet.json
	err := filepath.WalkDir(target, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			switch d.Name() {
			case "node_modules", ".git", ".duet", "dist":
				return filepath.SkipDir
			case ".flux":
				// A Flux project's working folder (its dev build, Claude's
				// workspace, the editor's token): Duet's is .duet/.
				if err := move(path, filepath.Join(filepath.Dir(path), ".duet")); err != nil {
					return err
				}
				return filepath.SkipDir
			}
			return nil
		}
		switch {
		case strings.HasSuffix(path, ".cdsl"):
			return move(path, strings.TrimSuffix(path, ".cdsl")+project.Ext)
		case strings.HasSuffix(path, project.LegacyExt):
			return move(path, strings.TrimSuffix(path, project.LegacyExt)+project.Ext)
		case d.Name() == project.LegacyConfigFile:
			projects = append(projects, filepath.Dir(path))
			return move(path, filepath.Join(filepath.Dir(path), project.ConfigFile))
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, dir := range projects {
		if err := ensureIgnored(dir); err != nil {
			return err
		}
	}
	// Names Duet has replaced (cdsl.Renamed), in every .duet.
	updated := 0
	err = filepath.WalkDir(target, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			switch d.Name() {
			case "node_modules", ".git", ".duet", "dist":
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, project.Ext) {
			return nil
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		next := cdsl.RenameSource(string(raw))
		if next == string(raw) {
			return nil
		}
		if err := os.WriteFile(path, []byte(next), 0o644); err != nil {
			return err
		}
		fmt.Printf("%s: renamed what Duet has renamed\n", path)
		updated++
		return nil
	})
	if err != nil {
		return err
	}
	if renamed == 0 && updated == 0 {
		fmt.Println("nothing to migrate: no .cdsl or .flx files, no flux.json, and no names Duet has replaced")
	}
	return nil
}

// studioFile is Studio's project export (projectFile.ts).
type studioFile struct {
	Format  string `json:"format"`
	Project struct {
		Name             string            `json:"name"`
		Description      string            `json:"description"`
		Source           string            `json:"source"`
		ShellSource      string            `json:"shellSource"`
		EntryPageID      string            `json:"entryPageId"`
		ComponentSources map[string]string `json:"componentSources"`
		Config           json.RawMessage   `json:"config"`
		Language         string            `json:"language"`
		StoreID          string            `json:"storeId"`
		Pages            []struct {
			ID         string `json:"id"`
			Source     string `json:"source"`
			Transition string `json:"transition"`
		} `json:"pages"`
	} `json:"project"`
}

func importStudio(file, out string) error {
	raw, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	var studio studioFile
	if err := json.Unmarshal(raw, &studio); err != nil || studio.Format != "upskale-studio-project" {
		return errors.New(file + " isn't a project exported from Duet Studio (or Upskale Studio, its former name)")
	}
	p := studio.Project
	if p.Language == "dart" {
		return errors.New("this project was converted to Dart in Studio: it has no Duet sources left to move")
	}
	if out == "" {
		out = strings.TrimSuffix(strings.TrimSuffix(filepath.Base(file), ".json"), ".upskale")
	}
	if entries, err := os.ReadDir(out); err == nil && len(entries) > 0 {
		return fmt.Errorf("%s isn't empty: choose another --out", out)
	}
	config := project.Config{Name: strings.ToLower(filepath.Base(out)), Description: p.Description, Theme: p.Config}
	if p.EntryPageID != "" && p.EntryPageID != "home" {
		config.Entry = p.EntryPageID
	}
	if p.StoreID != "" {
		config.Providers.Upskale = &project.Upskale{Store: p.StoreID}
	}
	write := func(rel, content string) error {
		path := filepath.Join(out, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return err
		}
		fmt.Println("  " + rel)
		return os.WriteFile(path, []byte(content), 0o644)
	}
	fmt.Printf("%s → %s/\n", file, out)
	for _, page := range p.Pages {
		if page.Transition != "" {
			if config.Transitions == nil {
				config.Transitions = map[string]string{}
			}
			config.Transitions[page.ID] = page.Transition
		}
		if err := write("pages/"+page.ID+project.Ext, page.Source); err != nil {
			return err
		}
	}
	names := make([]string, 0, len(p.ComponentSources))
	for name := range p.ComponentSources {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		if err := write("components/"+name+project.Ext, p.ComponentSources[name]); err != nil {
			return err
		}
	}
	if strings.TrimSpace(p.ShellSource) != "" {
		if err := write("shell"+project.Ext, p.ShellSource); err != nil {
			return err
		}
	}
	if len(p.Pages) == 0 {
		if err := write("main"+project.Ext, p.Source); err != nil {
			return err
		}
	}
	settings, _ := json.MarshalIndent(config, "", "  ")
	if err := write(project.ConfigFile, string(settings)+"\n"); err != nil {
		return err
	}
	if err := ensureIgnored(out); err != nil {
		return err
	}
	fmt.Printf("\n  cd %s\n  duet check\n", out)
	return nil
}
