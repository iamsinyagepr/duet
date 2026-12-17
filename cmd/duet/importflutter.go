package main

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	"github.com/iamsinyagepr/duet/project"
)

// duet import flutter: a Flutter app written in the project's flutter/
// folder (by a person, or by Claude for a big build) turned into the
// project's pages and components. The conversion is Duet Studio's own
// (studio/src/lib/studio/flutterImport.ts), bundled by
// studio/scripts/export-flutter-import.mjs and run on Node, so the CLI and
// Studio convert alike. All or nothing: when anything can't be converted, or
// the result doesn't check, nothing is written.
//
//go:embed importflutter/import.mjs
var flutterImportScript []byte

// FlutterFolder is where the app to import is, in the project.
const FlutterFolder = "flutter"

// maxImportAttempts is how many times in a row duet dev's hook hands
// Claude the import's problems before it lets Claude stop (a turn that can't
// fix them shouldn't loop).
const maxImportAttempts = 3

type importedFile struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

type importResult struct {
	Files  []importedFile `json:"files"`
	OK     bool           `json:"ok"`
	Report string         `json:"report"`
	// Config is the project's theme grown by the import (its own tokens,
	// ThemeData's colours), or nil when it adds nothing.
	Config json.RawMessage `json:"config"`
}

type importedPage struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Path  string `json:"path"`
	Entry bool   `json:"entry"`
}

func runImport(args []string) error {
	if len(args) == 0 || args[0] != "flutter" {
		return errors.New("usage: duet import flutter [dir] [--replace] [--hook]")
	}
	flags := flag.NewFlagSet("import flutter", flag.ExitOnError)
	replace := flags.Bool("replace", false, "make the Flutter app's pages the project's only pages (default: add them)")
	hook := flags.Bool("hook", false, "run as Claude Code's Stop hook in duet dev: quiet without a flutter/ folder; problems on stderr, exit 2")
	flags.Parse(args[1:])
	dir := "."
	if flags.NArg() > 0 {
		dir = flags.Arg(0)
	}
	if *hook {
		var input struct {
			Cwd string `json:"cwd"`
		}
		_ = json.NewDecoder(io.LimitReader(os.Stdin, 1<<20)).Decode(&input)
		if input.Cwd != "" {
			dir = input.Cwd
		}
		if _, err := os.Stat(filepath.Join(dir, FlutterFolder)); err != nil {
			return nil
		}
		summary, err := importFlutter(dir, *replace)
		attempts := filepath.Join(dir, ".duet", "flutter-import-attempts")
		if err == nil {
			os.Remove(attempts)
			fmt.Println(summary)
			return nil
		}
		n := 1
		if raw, readErr := os.ReadFile(attempts); readErr == nil {
			fmt.Sscanf(string(raw), "%d", &n)
			n++
		}
		if n > maxImportAttempts {
			os.Remove(attempts)
			fmt.Println("duet import flutter: still failing after " + fmt.Sprint(maxImportAttempts) + " tries; flutter/ is left for the person.\n" + err.Error())
			return nil
		}
		os.MkdirAll(filepath.Dir(attempts), 0o755)
		os.WriteFile(attempts, []byte(fmt.Sprint(n)), 0o644)
		fmt.Fprintln(os.Stderr, err.Error())
		os.Exit(2)
	}
	summary, err := importFlutter(dir, *replace)
	if err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return checkFailed{1}
	}
	fmt.Println(summary)
	return nil
}

// importFlutter converts dir's flutter/ app into its pages and components:
// what it did, or why it wrote nothing.
func importFlutter(dir string, replace bool) (string, error) {
	files, err := flutterSources(filepath.Join(dir, FlutterFolder))
	if err != nil {
		return "", err
	}
	if len(files) == 0 {
		return "", fmt.Errorf("there's no Dart in %s/: write the app as %s/lib/main.dart, its pages and widgets", FlutterFolder, FlutterFolder)
	}
	configPath := project.ConfigIn(dir)
	configRaw, _ := os.ReadFile(configPath)
	theme := themeOf(configRaw)
	result, err := runFlutterImporter(files, theme)
	if err != nil {
		return "", err
	}
	notes := prefixReport(result.Report)
	if !result.OK {
		return "", fmt.Errorf("nothing was written. Fix these in %s/ and try again:\n%s", FlutterFolder, notes)
	}

	var pages []importedPage
	writes := map[string]string{}
	for _, file := range result.Files {
		if file.Path == "pages.json" {
			if err := json.Unmarshal([]byte(file.Content), &pages); err != nil {
				return "", err
			}
			continue
		}
		writes[file.Path] = file.Content
	}
	before, err := project.Load(dir)
	if err != nil {
		return "", err
	}
	// Pages the import replaces: all of them, or (adding) those at a path it takes.
	removes := map[string]bool{}
	for _, page := range before.Project.Pages {
		path := "pages/" + page.ID + project.Ext
		if _, rewritten := writes[path]; rewritten {
			continue
		}
		taken := replace
		for _, next := range pages {
			if next.Path == page.Path {
				taken = true
			}
		}
		if taken {
			if file := sourceFileOf(before, page.ID); file != "" {
				removes[file] = true
			}
		}
	}

	// Apply, keeping what was there to put back if the project doesn't check.
	saved := map[string]*string{}
	keep := func(rel string) {
		if _, done := saved[rel]; done {
			return
		}
		if raw, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(rel))); err == nil {
			content := string(raw)
			saved[rel] = &content
		} else {
			saved[rel] = nil
		}
	}
	restore := func() {
		for rel, content := range saved {
			path := filepath.Join(dir, filepath.FromSlash(rel))
			if content == nil {
				os.Remove(path)
			} else {
				os.WriteFile(path, []byte(*content), 0o644)
			}
		}
	}
	// The app's colours and sizes, as duet.json's theme.
	if len(result.Config) > 0 && string(result.Config) != "null" {
		next, err := withJSONKey(configRaw, "theme", result.Config)
		if err != nil {
			return "", fmt.Errorf("%s: %v", filepath.Base(configPath), err)
		}
		rel, _ := filepath.Rel(dir, configPath)
		writes[filepath.ToSlash(rel)] = string(next)
	}
	for rel, content := range writes {
		keep(rel)
		path := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			restore()
			return "", err
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			restore()
			return "", err
		}
	}
	for rel := range removes {
		keep(rel)
		os.Remove(filepath.Join(dir, filepath.FromSlash(rel)))
	}
	loaded, err := load(dir)
	if err != nil {
		restore()
		return "", err
	}
	var out strings.Builder
	if errs := report(&out, loaded, diagnose(loaded)); errs > 0 {
		restore()
		return "", fmt.Errorf("nothing was written: the converted project has %d %s duet check found. Change the Flutter around %s, or write those parts in Duet after importing the rest:\n%s",
			errs, plural(errs, "error", "errors"), plural(errs, "it", "them"), out.String())
	}
	if err := os.RemoveAll(filepath.Join(dir, FlutterFolder)); err != nil {
		return "", err
	}

	written := make([]string, 0, len(writes))
	for rel := range writes {
		written = append(written, rel)
	}
	sort.Strings(written)
	summary := fmt.Sprintf("Imported %s; %s/ is removed.", strings.Join(written, ", "), FlutterFolder)
	if len(removes) > 0 {
		gone := make([]string, 0, len(removes))
		for rel := range removes {
			gone = append(gone, rel)
		}
		sort.Strings(gone)
		summary += " Replaced " + strings.Join(gone, ", ") + "."
	}
	if notes != "" {
		summary += "\nApproximated:\n" + notes
	}
	return summary, nil
}

// sourceFileOf is a page's source file, relative to the project, or "".
func sourceFileOf(loaded *project.Loaded, id string) string {
	for _, file := range loaded.Files {
		if strings.TrimSuffix(strings.TrimSuffix(file.Path, project.Ext), project.LegacyExt) == "pages/"+id {
			return file.Path
		}
	}
	return ""
}

// flutterSources are the .dart files under root, by their path from it.
func flutterSources(root string) ([]importedFile, error) {
	var files []importedFile
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return fs.SkipAll
			}
			return err
		}
		name := entry.Name()
		if entry.IsDir() {
			if path != root && (strings.HasPrefix(name, ".") || name == "build") {
				return fs.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(name, ".dart") {
			return nil
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		files = append(files, importedFile{Path: filepath.ToSlash(rel), Content: string(raw)})
		return nil
	})
	return files, err
}

// runFlutterImporter runs Studio's importer on Node.
func runFlutterImporter(files []importedFile, theme json.RawMessage) (*importResult, error) {
	node, err := exec.LookPath("node")
	if err != nil {
		return nil, errors.New("duet import flutter runs Duet Studio's importer on Node.js, which isn't on this computer's PATH: install Node 18 or later")
	}
	script, err := os.CreateTemp("", "duet-flutter-import-*.mjs")
	if err != nil {
		return nil, err
	}
	defer os.Remove(script.Name())
	if _, err := script.Write(flutterImportScript); err != nil {
		script.Close()
		return nil, err
	}
	script.Close()
	in := map[string]any{"files": files}
	if theme != nil {
		in["config"] = theme
	}
	input, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(node, script.Name())
	cmd.Stdin = bytes.NewReader(input)
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("the importer failed: %v\n%s", err, stderr.String())
	}
	var result importResult
	if err := json.Unmarshal(stdout.Bytes(), &result); err != nil {
		return nil, fmt.Errorf("the importer answered with something unreadable: %v", err)
	}
	return &result, nil
}

// prefixReport puts flutter/ before each note's path, so it names the file in the project.
func prefixReport(report string) string {
	if report == "" {
		return ""
	}
	lines := strings.Split(report, "\n")
	for i, line := range lines {
		lines[i] = FlutterFolder + "/" + line
	}
	return strings.Join(lines, "\n")
}

// themeOf is duet.json's "theme", or nil.
func themeOf(config []byte) json.RawMessage {
	var fields map[string]json.RawMessage
	if json.Unmarshal(config, &fields) != nil {
		return nil
	}
	return fields["theme"]
}

// withoutJSONKey is a JSON object without key, as withJSONKey keeps it.
func withoutJSONKey(raw []byte, key string) ([]byte, error) { return withJSONKey(raw, key, nil) }

// withJSONKey is a JSON object with key set to value, its other keys kept
// in their order, indented as duet.json is.
func withJSONKey(raw []byte, key string, value json.RawMessage) ([]byte, error) {
	type field struct {
		key   string
		value json.RawMessage
	}
	var fields []field
	if len(bytes.TrimSpace(raw)) > 0 {
		dec := json.NewDecoder(bytes.NewReader(raw))
		if token, err := dec.Token(); err != nil || token != json.Delim('{') {
			return nil, errors.New("isn't a JSON object")
		}
		for dec.More() {
			token, err := dec.Token()
			if err != nil {
				return nil, err
			}
			var v json.RawMessage
			if err := dec.Decode(&v); err != nil {
				return nil, err
			}
			fields = append(fields, field{token.(string), v})
		}
	}
	found := false
	kept := fields[:0]
	for _, f := range fields {
		if f.key == key {
			found = true
			if value == nil {
				continue // withoutJSONKey
			}
			f.value = value
		}
		kept = append(kept, f)
	}
	fields = kept
	if !found && value != nil {
		fields = append(fields, field{key, value})
	}
	var out bytes.Buffer
	out.WriteByte('{')
	for i, f := range fields {
		if i > 0 {
			out.WriteByte(',')
		}
		name, _ := json.Marshal(f.key)
		out.Write(name)
		out.WriteByte(':')
		out.Write(f.value)
	}
	out.WriteByte('}')
	var pretty bytes.Buffer
	if err := json.Indent(&pretty, out.Bytes(), "", "  "); err != nil {
		return nil, err
	}
	pretty.WriteByte('\n')
	return pretty.Bytes(), nil
}
