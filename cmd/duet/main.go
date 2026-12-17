// Command duet checks, builds and serves Duet projects.
//
//	duet new <name> [--template site|app|store|<storefront-template>]
//	duet check
//	duet fmt [--check] [files]
//	duet test
//	duet build [--target web|flutter] [--out dir]
//	duet dev [--port 5173]
//	duet migrate [dir | project.upskale.json]
//	duet import flutter [dir] [--replace]
//	duet lsp
//	duet code [--terminal] [file]
//	duet studio [dir] [--yes] [--web]
//	duet add <folder | git address[@version]>
//	duet install [--update]
//	duet remove <package>
//	duet version
package main

import (
	"fmt"
	"os"

	"github.com/iamsinyagepr/duet"
	"github.com/iamsinyagepr/duet/dart"
)

// version is set by the release build (-ldflags "-X main.version=…").
var version = "dev"

const usage = `Duet: one source, compiled to a website and a Flutter app.

Usage:
  duet new <name> [--template site|app|store|<slug>] start a project
  duet check                                    check every .duet in the project
  duet test                                     run tests/*.duet: Tests(name: Expect(value:, equals:))
  duet fmt [--check] [files]                    lay every .duet out one way (--check: only say which aren't)
  duet build [--target web|flutter] [--out dir] compile the project
  duet dev [--port 5173]                        build the website and serve it, rebuilding as you edit
  duet migrate [dir | file.upskale.json]        .flx, .cdsl and flux.json → Duet's names, or a Studio project into a folder
  duet import flutter [dir] [--replace]         the Flutter app in flutter/ as the project's pages and components
  duet lsp                                      the language server, over stdio (for editors)
  duet code [file] [--terminal]                 the project in the browser: Studio's code editor and Claude beside the page
  duet studio [dir] [--yes] [--web]             open the project in Duet Studio (installs it if asked)
  duet add <folder | github.com/o/r[@version]>  use a Duet package: its components, lib, types and custom widgets
  duet install [--update]                       put back the packages duet.lock pins (--update: fetch them again)
  duet remove <package>                         stop using a package
  duet version                                  the CLI's and the compiler's versions

Docs: https://duet.upskalelabs.dev
Storefront templates: https://duet.upskalelabs.dev/templates
`

func main() {
	if len(os.Args) < 2 {
		fmt.Print(usage)
		os.Exit(2)
	}
	args := os.Args[2:]
	var err error
	switch os.Args[1] {
	case "new", "init":
		err = runNew(args)
	case "check":
		err = runCheck(args)
	case "fmt":
		err = runFmt(args)
	case "test":
		err = runTest(args)
	case "build":
		err = runBuild(args)
	case "dev":
		err = runDev(args)
	case "migrate":
		err = runMigrate(args)
	case "import":
		err = runImport(args)
	case "lsp":
		err = runLSP(args)
	case "code":
		err = runCode(args)
	case "studio":
		err = runStudio(args)
	case "add":
		err = runAdd(args)
	case "install":
		err = runInstall(args)
	case "remove":
		err = runRemove(args)
	case "version", "--version", "-v":
		fmt.Printf("duet %s (compiler %s)\n", version, dart.Version)
	case "help", "--help", "-h":
		fmt.Print(usage)
	default:
		fmt.Fprintf(os.Stderr, "duet: unknown command %q\n\n%s", os.Args[1], usage)
		os.Exit(2)
	}
	if err != nil {
		if _, failed := err.(checkFailed); !failed {
			fmt.Fprintln(os.Stderr, "duet:", err)
		}
		os.Exit(1)
	}
}

// checkFailed is a check or build with errors, already printed.
type checkFailed struct{ errors int }

func (c checkFailed) Error() string { return fmt.Sprintf("%d errors", c.errors) }

var _ = duet.Compile
