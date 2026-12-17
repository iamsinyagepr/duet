package web

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"github.com/iamsinyagepr/duet/cdsl"
	"hash"
	"sort"
	"sync"
)

// The emitter's output for each document, kept between compiles: duet dev
// compiles the whole site on every edit, and an edit to one page leaves the
// others as they were. A document's output depends on its own source and on
// what every document shares (the components, lib.duet, the theme, the
// pages' paths and data, the build's options), so that's its key: an edit
// to a component, the theme or lib.duet compiles everything again.

type emittedWarning struct {
	message  string
	from, to int
}

type emitted struct {
	source   string
	failed   bool
	failure  emittedWarning
	warnings []emittedWarning
	// deps are the documents it places, by document id.
	deps []string
}

var emitCache = struct {
	sync.Mutex
	byKey map[[32]byte]emitted
}{byKey: map[[32]byte]emitted{}}

// sharedKey fingerprints what every document's output can depend on: the
// whole input but the pages' own sources (each page's is its own key's).
func sharedKey(in *Input) hash.Hash {
	h := sha256.New()
	write := func(label string, value any) {
		raw, _ := json.Marshal(value)
		fmt.Fprintf(h, "%s:%d:%s\n", label, len(raw), raw)
	}
	write("version", Version)
	write("name", in.Name)
	write("description", in.Description)
	write("entry", in.EntryPageID)
	write("config", in.Config)
	write("lib", in.LibSource)
	write("types", cdsl.ProjectTypesSnapshot())
	write("messages", in.Messages)
	write("language", in.Language)
	write("api", in.APIURL)
	write("packageSettings", in.PackageSettings)
	write("store", in.StoreID)
	write("site", in.Site)
	write("auth", in.Auth)
	write("marks", in.Marks)
	write("overlay", in.OverlayURL)
	write("packages", in.Packages)
	customs := make([]string, 0, len(in.Custom))
	for name, code := range in.Custom {
		customs = append(customs, name+"\x00"+code)
	}
	sort.Strings(customs)
	write("custom", customs)
	if in.ComponentSources != nil {
		for _, name := range in.ComponentSources.Keys() {
			source, _ := in.ComponentSources.Get(name)
			write("component "+name, source)
		}
	}
	for _, page := range in.Pages {
		meta := page
		meta.Source = ""
		write("page", meta)
	}
	return h
}

// emitKey is one document's key: what's shared, and its own name, file and source.
func emitKey(shared []byte, d *definition, source string) [32]byte {
	h := sha256.New()
	h.Write(shared)
	fmt.Fprintf(h, "%s\x00%s\x00%s\x00%d:%s", d.documentID, d.name, d.file, len(source), source)
	var key [32]byte
	copy(key[:], h.Sum(nil))
	return key
}

// emitCached is a document's output, from the cache or emitted (and kept).
func emitCached(key [32]byte, emit func() emitted) emitted {
	emitCache.Lock()
	known, ok := emitCache.byKey[key]
	emitCache.Unlock()
	if ok {
		return known
	}
	result := emit()
	emitCache.Lock()
	if len(emitCache.byKey) > 2000 {
		emitCache.byKey = map[[32]byte]emitted{}
	}
	emitCache.byKey[key] = result
	emitCache.Unlock()
	return result
}
