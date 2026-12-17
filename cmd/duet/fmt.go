package main

import (
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/iamsinyagepr/duet/format"
	"github.com/iamsinyagepr/duet/project"
)

// runFmt is duet fmt: every .duet in the project (or the files named) laid
// out one way. --check only says which would change, and fails if any would.
func runFmt(args []string) error {
	flags := flag.NewFlagSet("fmt", flag.ContinueOnError)
	check := flags.Bool("check", false, "list the files that aren't formatted, and fail if there are any")
	if err := flags.Parse(args); err != nil {
		return err
	}
	files := flags.Args()
	if len(files) == 0 {
		cwd, _ := os.Getwd()
		root, err := project.Find(cwd)
		if err != nil {
			return err
		}
		_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if d.IsDir() {
				switch d.Name() {
				case ".duet", ".flux", "dist", "node_modules", ".git": // .flux: a Flux project's, before duet migrate
					return filepath.SkipDir
				case project.PackagesDir: // its packages': formatted where they're made
					if filepath.Dir(path) == root {
						return filepath.SkipDir
					}
				}
				return nil
			}
			if project.IsSource(path) {
				files = append(files, path)
			}
			return nil
		})
	}
	changed, problems := 0, 0
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		source := strings.ReplaceAll(string(raw), "\r\n", "\n")
		out, err := format.Source(source)
		if err != nil {
			fmt.Fprintf(os.Stderr, "%s: %v\n", file, err)
			problems++
			continue
		}
		if out == source {
			continue
		}
		changed++
		if *check {
			fmt.Println(file)
			continue
		}
		if err := os.WriteFile(file, []byte(out), 0o644); err != nil {
			return err
		}
		fmt.Println("formatted", file)
	}
	if problems > 0 {
		return checkFailed{problems}
	}
	if *check && changed > 0 {
		return errors.New(fmt.Sprint(changed, " files aren't formatted (duet fmt formats them)"))
	}
	return nil
}
