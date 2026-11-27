package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// pushHot hands the site's changed source files straight to its dev server
// (the duet-hot plugin in its vite.config, web/hot.go), which swaps them in
// at once, before they're written to disk: the page updates without waiting
// for the file watcher. The files are written just after, as they always
// are; the plugin knows them when they land and doesn't update twice.
// Nothing pushed (an error, a server not ready) is only slower.
func pushHot(port int, token string, out string, files []outFile) {
	changed := map[string]string{}
	for _, f := range files {
		if !strings.HasPrefix(f.Path, "src/") || !(strings.HasSuffix(f.Path, ".tsx") || strings.HasSuffix(f.Path, ".ts") || strings.HasSuffix(f.Path, ".css")) {
			continue
		}
		// A file that's new (a new page's) is only written: the dev server
		// finds it as it lands, and its routes with it.
		old, err := os.ReadFile(filepath.Join(out, filepath.FromSlash(f.Path)))
		if err != nil || bytes.Equal(old, []byte(f.Content)) {
			continue
		}
		changed[f.Path] = f.Content
	}
	if len(changed) == 0 {
		return
	}
	body, _ := json.Marshal(changed)
	request, err := http.NewRequest(http.MethodPost, fmt.Sprintf("http://localhost:%d/__duet_hot", port), bytes.NewReader(body))
	if err != nil {
		return
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Duet-Token", token)
	client := http.Client{Timeout: 3 * time.Second}
	if response, err := client.Do(request); err == nil {
		response.Body.Close()
	}
}
