package main

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/iamsinyagepr/duet/pagedata"
)

// createFile is the data modal's: a new data file (data/menu.json) or the
// project's types.duet, written only when there's no such file yet.
func (e *editor) createFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path    string `json:"path"`
		Content string `json:"content"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, pagedata.MaxDataFileBytes+4096)).Decode(&body); err != nil {
		problem(w, http.StatusBadRequest, "That isn't a file to write.")
		return
	}
	switch {
	case body.Path == "types.duet":
		if len(body.Content) > 64*1024 {
			problem(w, http.StatusUnprocessableEntity, "types.duet is at most 64 KB.")
			return
		}
	case pagedata.DataFilePath.MatchString(body.Path):
		if len(body.Content) > pagedata.MaxDataFileBytes {
			problem(w, http.StatusUnprocessableEntity, "A data file is at most 1 MB.")
			return
		}
		if !json.Valid([]byte(body.Content)) {
			problem(w, http.StatusUnprocessableEntity, "That isn't valid JSON.")
			return
		}
	case strings.HasPrefix(body.Path, "custom/") && customName.MatchString(strings.TrimPrefix(body.Path, "custom/")):
		// A custom widget's code, started from the editor.
		if len(body.Content) > 256<<10 {
			problem(w, http.StatusUnprocessableEntity, "A custom widget's file is at most 256 KB.")
			return
		}
	default:
		problem(w, http.StatusBadRequest, "Only a data file (data/….json), types.duet or a custom widget's code (custom/Name.tsx, .dart) is made here.")
		return
	}
	target := filepath.Join(e.root, filepath.FromSlash(body.Path))
	if _, err := os.Stat(target); err == nil {
		problem(w, http.StatusConflict, body.Path+" is there already.")
		return
	} else if !errors.Is(err, fs.ErrNotExist) {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := os.WriteFile(target, []byte(body.Content), 0o644); err != nil {
		problem(w, http.StatusInternalServerError, err.Error())
		return
	}
	e.nudge()
	reply(w, http.StatusOK, map[string]string{"path": body.Path})
}

// dataFiles are the project's data files (data/….json), by path.
func dataFiles(root string) []string {
	found := []string{}
	filepath.WalkDir(filepath.Join(root, "data"), func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err == nil && pagedata.DataFilePath.MatchString(filepath.ToSlash(rel)) {
			found = append(found, filepath.ToSlash(rel))
		}
		return nil
	})
	sort.Strings(found)
	return found
}
