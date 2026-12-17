// Package docs is Duet's documentation: the guides, one Markdown file a
// page, read by the website (site/), Duet Studio's Docs panel and duet
// code's (served by duet dev at /__duet/docs). This file is the one source;
// README.md says how a page is written.
package docs

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

//go:embed *.md
var files embed.FS

// Page is one guide: its front matter, and its Markdown after it.
type Page struct {
	Path        string `json:"path"`
	Nav         string `json:"nav"`
	Group       string `json:"group"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Order       int    `json:"order"`
	// File is its name in docs/: index.md.
	File string `json:"file"`
	Body string `json:"body"`
}

// Pages are every guide, in their order.
func Pages() ([]Page, error) {
	names, err := fs.Glob(files, "*.md")
	if err != nil {
		return nil, err
	}
	var pages []Page
	for _, name := range names {
		if name == "README.md" {
			continue
		}
		raw, err := files.ReadFile(name)
		if err != nil {
			return nil, err
		}
		page, err := Parse(name, string(raw))
		if err != nil {
			return nil, err
		}
		pages = append(pages, page)
	}
	sort.SliceStable(pages, func(i, j int) bool { return pages[i].Order < pages[j].Order })
	return pages, nil
}

// Parse reads a page: its front matter (between --- lines, key: value, a
// value plain or a JSON string) and its body.
func Parse(name, text string) (Page, error) {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	page := Page{File: name}
	if !strings.HasPrefix(text, "---\n") {
		return page, fmt.Errorf("%s: no front matter (it starts with a --- line)", name)
	}
	end := strings.Index(text[4:], "\n---\n")
	if end < 0 {
		return page, fmt.Errorf("%s: its front matter has no closing --- line", name)
	}
	for _, line := range strings.Split(text[4:4+end], "\n") {
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		value = strings.TrimSpace(value)
		if strings.HasPrefix(value, `"`) {
			if err := json.Unmarshal([]byte(value), &value); err != nil {
				return page, fmt.Errorf("%s: %s: %v", name, key, err)
			}
		}
		switch strings.TrimSpace(key) {
		case "path":
			page.Path = value
		case "nav":
			page.Nav = value
		case "group":
			page.Group = value
		case "title":
			page.Title = value
		case "description":
			page.Description = value
		case "order":
			page.Order, _ = strconv.Atoi(value)
		}
	}
	if page.Path == "" || page.Nav == "" || page.Title == "" {
		return page, fmt.Errorf("%s: its front matter needs path, nav and title", name)
	}
	page.Body = strings.TrimLeft(text[4+end+5:], "\n")
	return page, nil
}

// Block is a fenced code block: ```duet title="pages/home.duet".
type Block struct {
	Lang  string
	Title string
	Code  string
	// Line is the fence's line in the body, from 1.
	Line int
}

var fence = regexp.MustCompile("^```([a-z]*)(?:\\s+title=\"([^\"]*)\")?\\s*$")

// Blocks are a body's fenced code blocks, in order.
func Blocks(body string) []Block {
	var blocks []Block
	lines := strings.Split(body, "\n")
	for i := 0; i < len(lines); i++ {
		m := fence.FindStringSubmatch(lines[i])
		if m == nil {
			continue
		}
		block := Block{Lang: m[1], Title: m[2], Line: i + 1}
		var code []string
		for i++; i < len(lines) && lines[i] != "```"; i++ {
			code = append(code, lines[i])
		}
		block.Code = strings.Join(code, "\n")
		blocks = append(blocks, block)
	}
	return blocks
}
