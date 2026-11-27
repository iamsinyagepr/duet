package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/eval"
	"github.com/iamsinyagepr/duet/project"
)

// runTest is duet test: each tests/*.duet file is a Tests(...) of named
// Expect(value:, equals:, given:) checks, worked out with the project's
// lib.duet in scope (given: a record of more names, such as state or data).
// It fails when any check does.
func runTest(args []string) error {
	flags := flag.NewFlagSet("test", flag.ContinueOnError)
	if err := flags.Parse(args); err != nil {
		return err
	}
	cwd, _ := os.Getwd()
	root, err := project.Find(cwd)
	if err != nil {
		return err
	}
	// The project's components, for what Expect(draws:) draws.
	loaded, err := project.Load(root)
	if err != nil {
		return err
	}
	var sources []cdsl.Source
	if c := loaded.Project.ComponentSources; c != nil {
		for _, name := range c.Keys() {
			source, _ := c.Get(name)
			sources = append(sources, cdsl.Source{Name: name, Source: source})
		}
	}
	analyses, _ := cdsl.AnalyzeComponents(sources, nil, cdsl.AnalyzeLib(loaded.Project.LibSource))
	components := eval.Components(analyses)
	// lib.duet's lets, worked out in order.
	scope := eval.Scope{}
	libFile := project.SourceIn(root, "lib")
	if raw, err := os.ReadFile(libFile); err == nil {
		lib := cdsl.AnalyzeLib(string(raw))
		if lib != nil {
			for _, issue := range lib.Diagnostics {
				if issue.Severity == "error" {
					return fmt.Errorf("%s: %s", filepath.Base(libFile), issue.Message)
				}
			}
			for _, name := range lib.Lets.Keys() {
				scope[name] = eval.Eval(lib.Lets.Get(name), scope)
			}
		}
	}
	var files []string
	_ = filepath.WalkDir(filepath.Join(root, "tests"), func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && project.IsSource(path) {
			files = append(files, path)
		}
		return nil
	})
	sort.Strings(files)
	if len(files) == 0 {
		fmt.Println("no tests: write tests/<name>.duet, Tests(name: Expect(value: …, equals: …))")
		return nil
	}
	passed, failed := 0, 0
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		source := strings.ReplaceAll(string(raw), "\r\n", "\n")
		name, _ := filepath.Rel(root, file)
		tests, problem := cdsl.ParseExpression(stripComments(source))
		if problem != nil {
			fmt.Printf("%s:%s: %s\n", name, lineColumn(source, problem.From), problem.Message)
			failed++
			continue
		}
		if !tests.IsCall("Tests") {
			fmt.Printf("%s: a test file is Tests(name: Expect(value: …, equals: …), …)\n", name)
			failed++
			continue
		}
		for _, key := range tests.Args.Keys() {
			check := tests.Args.Get(key)
			at := name + ":" + lineColumn(source, check.From)
			if !check.IsCall("Expect") || (check.Arg("value") == nil || check.Arg("equals") == nil) && check.Arg("draws") == nil {
				fmt.Printf("✗ %s %s: each test is Expect(value: …, equals: …) or Expect(draws: …, shows: …)\n", at, key)
				failed++
				continue
			}
			inner := eval.Scope{}
			for k, v := range scope {
				inner[k] = v
			}
			if given, ok := eval.Eval(check.Arg("given"), scope).(map[string]any); ok {
				for k, v := range given {
					inner[k] = v
				}
			}
			if draws := check.Arg("draws"); draws != nil {
				// What a widget or component draws: the words it shows.
				words := strings.Join(eval.Render(draws, inner, components), "\n")
				var missing, present []string
				for _, want := range wordsOf(eval.Eval(check.Arg("shows"), inner)) {
					if !strings.Contains(words, want) {
						missing = append(missing, want)
					}
				}
				for _, not := range wordsOf(eval.Eval(check.Arg("hides"), inner)) {
					if strings.Contains(words, not) {
						present = append(present, not)
					}
				}
				if len(missing) == 0 && len(present) == 0 {
					fmt.Printf("✓ %s\n", key)
					passed++
					continue
				}
				fmt.Printf("✗ %s %s: it shows %q", at, key, strings.ReplaceAll(words, "\n", " | "))
				if len(missing) > 0 {
					fmt.Printf(", not %q", strings.Join(missing, "\", \""))
				}
				if len(present) > 0 {
					fmt.Printf(", and shouldn't show %q", strings.Join(present, "\", \""))
				}
				fmt.Println()
				failed++
				continue
			}
			got, want := eval.Eval(check.Arg("value"), inner), eval.Eval(check.Arg("equals"), inner)
			if reflect.DeepEqual(normal(got), normal(want)) {
				fmt.Printf("✓ %s\n", key)
				passed++
				continue
			}
			fmt.Printf("✗ %s %s: got %s, want %s\n", at, key, show(got), show(want))
			failed++
		}
	}
	fmt.Printf("%d passed, %d failed\n", passed, failed)
	if failed > 0 {
		return checkFailed{failed}
	}
	return nil
}

// stripComments is a source without its // and /* */ comments (outside
// strings), for ParseExpression.
func stripComments(src string) string {
	var b strings.Builder
	inString := false
	for i := 0; i < len(src); i++ {
		c := src[i]
		switch {
		case inString:
			b.WriteByte(c)
			if c == '\\' && i+1 < len(src) {
				i++
				b.WriteByte(src[i])
			} else if c == '"' {
				inString = false
			}
		case c == '"':
			inString = true
			b.WriteByte(c)
		case strings.HasPrefix(src[i:], "//"):
			for i < len(src) && src[i] != '\n' {
				b.WriteByte(' ')
				i++
			}
			if i < len(src) {
				b.WriteByte('\n')
			}
		case strings.HasPrefix(src[i:], "/*"):
			end := strings.Index(src[i+2:], "*/")
			if end < 0 {
				end = len(src) - i - 2
			}
			for _, r := range src[i : i+2+end+2] {
				if r == '\n' {
					b.WriteByte('\n')
				} else {
					b.WriteByte(' ')
				}
			}
			i += 2 + end + 1
		default:
			b.WriteByte(c)
		}
	}
	return b.String()
}

// lineColumn is a UTF-16 offset as line:column.
func lineColumn(src string, offset int) string {
	line, column, units := 1, 1, 0
	for _, r := range src {
		if units >= offset {
			break
		}
		if r == '\n' {
			line, column = line+1, 1
		} else {
			column++
		}
		units++
		if r > 0xFFFF {
			units++
		}
	}
	return fmt.Sprintf("%d:%d", line, column)
}

func normal(v any) any {
	raw, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprint(v)
	}
	var out any
	_ = json.Unmarshal(raw, &out)
	return out
}

func show(v any) string {
	if _, fn := v.(eval.Func); fn {
		return "a function"
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprint(v)
	}
	return string(raw)
}

// wordsOf is shows:/hides:'s words: a text, or a list of them.
func wordsOf(v any) []string {
	switch x := v.(type) {
	case string:
		return []string{x}
	case []any:
		var out []string
		for _, item := range x {
			out = append(out, eval.String(item))
		}
		return out
	}
	return nil
}
