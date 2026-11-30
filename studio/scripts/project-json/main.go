// project-json prints the project the Duet CLI reads from each folder given
// (project.Load), as JSON: what Duet Studio's projectFolder.ts must read the
// same folder as (scripts/project-folder.test.mjs).
package main

import (
	"encoding/json"
	"fmt"
	"os"

	"github.com/iamsinyagepr/duet/project"
)

func main() {
	out := map[string]any{}
	for _, dir := range os.Args[1:] {
		loaded, err := project.Load(dir)
		if err != nil {
			fmt.Fprintln(os.Stderr, dir+":", err)
			os.Exit(1)
		}
		out[dir] = loaded.Project
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
}
