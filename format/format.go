// Package format is duet fmt: a .duet file laid out one way.
//
// It works on tokens, not on the parsed tree, so comments stay where they
// were written. Each bracket group (a call, a list, a record) is written on
// one line when it fits in Width columns and has no line comment in it;
// otherwise each of its entries goes on a line of its own, indented two
// spaces, with a trailing comma. Top-level blocks are a blank line apart, and
// a top-level block with more than one entry always has a line per entry.
// Between other tokens, a space stays where the source had whitespace and
// none is added where it had none, except after commas and around a group's
// brackets.
//
// Source returns the formatted file, or an error when the file doesn't parse
// or formatting would change what it means (a bug guard: Source checks the
// two parse the same).
package format

import (
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/iamsinyagepr/duet/cdsl"
	"github.com/iamsinyagepr/duet/js"
)

// Width is the line length a group is kept on one line within.
const Width = 100

type kind uint8

const (
	word kind = iota // a name, a number, a string or an operator
	open
	close
	comma
	lineComment
	blockComment
)

type token struct {
	kind kind
	text string
	// space is whether the source had whitespace before it; newline whether
	// that whitespace had a line break in it.
	space, newline bool
}

// scan splits a source into tokens, keeping comments.
func scan(src string) ([]token, error) {
	var out []token
	space, newline := false, false
	push := func(k kind, text string) {
		out = append(out, token{k, text, space, newline})
		space, newline = false, false
	}
	for i := 0; i < len(src); {
		c := src[i]
		switch {
		case c == ' ' || c == '\t' || c == '\r':
			space = true
			i++
		case c == '\n':
			space, newline = true, true
			i++
		case strings.HasPrefix(src[i:], "//"):
			end := strings.IndexByte(src[i:], '\n')
			if end < 0 {
				end = len(src) - i
			}
			push(lineComment, strings.TrimRight(src[i:i+end], " \t\r"))
			i += end
		case strings.HasPrefix(src[i:], "/*"):
			end := strings.Index(src[i+2:], "*/")
			if end < 0 {
				return nil, errors.New("a /* comment isn't closed")
			}
			push(blockComment, src[i:i+2+end+2])
			i += 2 + end + 2
		case c == '"':
			end, err := stringEnd(src, i)
			if err != nil {
				return nil, err
			}
			push(word, src[i:end])
			i = end
		case c == '(' || c == '[' || c == '{':
			push(open, string(c))
			i++
		case c == ')' || c == ']' || c == '}':
			push(close, string(c))
			i++
		case c == ',':
			push(comma, ",")
			i++
		default:
			// A run of name, number or operator characters, as one word.
			j := i
			for j < len(src) && !strings.ContainsRune(" \t\r\n\"()[]{},", rune(src[j])) && !strings.HasPrefix(src[j:], "//") && !strings.HasPrefix(src[j:], "/*") {
				_, size := utf8.DecodeRuneInString(src[j:])
				j += size
			}
			push(word, src[i:j])
			i = j
		}
	}
	return out, nil
}

// stringEnd is where the string starting at src[i] ends: its closing quote,
// past any ${…} inside it (which may hold strings of their own).
func stringEnd(src string, i int) (int, error) {
	for j := i + 1; j < len(src); j++ {
		switch src[j] {
		case '\\':
			j++
		case '"':
			return j + 1, nil
		case '$':
			if j+1 < len(src) && src[j+1] == '{' {
				depth := 1
				k := j + 2
				for k < len(src) && depth > 0 {
					switch src[k] {
					case '"':
						end, err := stringEnd(src, k)
						if err != nil {
							return 0, err
						}
						k = end
						continue
					case '{':
						depth++
					case '}':
						depth--
					}
					k++
				}
				j = k - 1
			}
		}
	}
	return 0, errors.New("a string isn't closed")
}

// node is a token, or a group: an open bracket, its entries (split at its
// own commas) and its close.
type node struct {
	tok     token
	group   bool
	open    token
	entries [][]node
	close   token
}

func parse(tokens []token, i int, closing string) ([]node, int, error) {
	var out []node
	for i < len(tokens) {
		t := tokens[i]
		switch t.kind {
		case close:
			if closing == "" || t.text != closing {
				return nil, 0, errors.New("a bracket doesn't match")
			}
			return out, i, nil
		case open:
			want := map[string]string{"(": ")", "[": "]", "{": "}"}[t.text]
			inner, end, err := parse(tokens, i+1, want)
			if err != nil {
				return nil, 0, err
			}
			g := node{group: true, open: t, close: tokens[end]}
			var entry []node
			for _, n := range inner {
				if !n.group && n.tok.kind == comma {
					g.entries = append(g.entries, entry)
					entry = nil
					continue
				}
				entry = append(entry, n)
			}
			if len(entry) > 0 {
				g.entries = append(g.entries, entry)
			}
			out = append(out, g)
			i = end + 1
		default:
			out = append(out, node{tok: t})
			i++
		}
	}
	if closing != "" {
		return nil, 0, errors.New("a bracket isn't closed")
	}
	return out, i, nil
}

func hasLineComment(nodes []node) bool {
	for _, n := range nodes {
		if n.group {
			for _, e := range n.entries {
				if hasLineComment(e) {
					return true
				}
			}
		} else if n.tok.kind == lineComment {
			return true
		}
	}
	return false
}

// flat is nodes on one line.
func flat(nodes []node) string {
	var b strings.Builder
	for i, n := range nodes {
		if i > 0 && spaceBefore(nodes[i-1], n) {
			b.WriteByte(' ')
		}
		if n.group {
			b.WriteString(flatGroup(n))
		} else {
			b.WriteString(n.tok.text)
		}
	}
	return b.String()
}

func flatGroup(g node) string {
	parts := make([]string, 0, len(g.entries))
	for _, e := range g.entries {
		parts = append(parts, flat(e))
	}
	inner := strings.Join(parts, ", ")
	if g.open.text == "{" && inner != "" {
		return "{ " + inner + " }"
	}
	return g.open.text + inner + g.close.text
}

// spaceBefore is whether n follows prev with a space: where the source had
// one, never before a call's or an index's bracket.
func spaceBefore(prev, n node) bool {
	if n.group && (n.open.text == "(" || n.open.text == "[") && !prev.group && prev.tok.kind == word && !n.open.space {
		return false
	}
	if n.group {
		return n.open.space
	}
	return n.tok.space
}

func width(s string) int { return utf8.RuneCountInString(s) }

// write lays nodes out from column at, at an indent of indent spaces.
func write(b *strings.Builder, nodes []node, indent, at int) int {
	for i, n := range nodes {
		if i > 0 && spaceBefore(nodes[i-1], n) {
			b.WriteByte(' ')
			at++
		}
		if !n.group {
			b.WriteString(n.tok.text)
			at += width(n.tok.text)
			// A line comment ends its line, whatever follows.
			if n.tok.kind == lineComment && i+1 < len(nodes) {
				b.WriteString("\n" + strings.Repeat(" ", indent))
				at = indent
			}
			continue
		}
		// The rest of the line after this group, as it would be flat.
		rest := flat(nodes[i+1:])
		one := flatGroup(n)
		// A parenthesised expression ((a || b) ? …), not a call: always one
		// line (a trailing comma would make it a call's arguments).
		call := i > 0 && !nodes[i-1].group && nodes[i-1].tok.kind == word && nameEnd.MatchString(nodes[i-1].tok.text)
		if n.open.text == "(" && !call && !hasLineComment([]node{n}) {
			b.WriteString(one)
			at += width(one)
			continue
		}
		if !hasLineComment([]node{n}) && at+width(one)+width(rest) <= Width {
			b.WriteString(one)
			at += width(one)
			continue
		}
		at = broken(b, n, indent)
	}
	return at
}

// broken is a group with a line per entry; it returns the column after it.
func broken(b *strings.Builder, g node, indent int) int {
	pad := strings.Repeat(" ", indent+2)
	b.WriteString(g.open.text)
	for _, entry := range g.entries {
		// Comments before an entry: on its line if the source had them there,
		// else after the comma before it.
		k := 0
		for k < len(entry) && !entry[k].group && (entry[k].tok.kind == lineComment || entry[k].tok.kind == blockComment) {
			c := entry[k].tok
			if !c.newline {
				b.WriteString(" " + c.text)
			} else {
				b.WriteString("\n" + pad + c.text)
			}
			k++
		}
		if k == len(entry) {
			continue
		}
		// Comments ending the entry go after its comma.
		end := len(entry)
		for end > k && !entry[end-1].group && (entry[end-1].tok.kind == lineComment || entry[end-1].tok.kind == blockComment) {
			end--
		}
		b.WriteString("\n" + pad)
		if end > k {
			write(b, entry[k:end], indent+2, indent+2)
			b.WriteByte(',')
		}
		for _, c := range entry[end:] {
			b.WriteString(" " + c.tok.text)
		}
	}
	b.WriteString("\n" + strings.Repeat(" ", indent) + g.close.text)
	return indent + 1
}

// Source formats a .duet file.
func Source(src string) (string, error) {
	before := parseFile(src)
	if len(before.Diagnostics) > 0 {
		return "", errors.New(before.Diagnostics[0].Message)
	}
	out, err := layout(src)
	if err != nil {
		return "", err
	}
	after := parseFile(out)
	if len(after.Diagnostics) > 0 || !same(before.Root, after.Root) {
		return "", errors.New("formatting would change what this file means: left as it is")
	}
	return out, nil
}

// layout is a source laid out, unchecked.
func layout(src string) (string, error) {
	tokens, err := scan(src)
	if err != nil {
		return "", err
	}
	nodes, _, err := parse(tokens, 0, "")
	if err != nil {
		return "", err
	}
	var b strings.Builder
	seenHeader := false
	// Top level: comments, and blocks (a name and its group), a blank line apart.
	for i := 0; i < len(nodes); i++ {
		n := nodes[i]
		if i > 0 {
			prev := nodes[i-1]
			afterComment := !prev.group && (prev.tok.kind == lineComment || prev.tok.kind == blockComment)
			switch {
			case afterComment && !n.group:
				// A comment stays on the line above what it's about.
				b.WriteString("\n")
			case n.group || n.tok.kind == lineComment || n.tok.kind == blockComment || n.tok.newline:
				b.WriteString("\n\n")
			default:
				b.WriteByte(' ')
			}
		}
		if !n.group && n.tok.kind == word && i+1 < len(nodes) && nodes[i+1].group {
			g := nodes[i+1]
			b.WriteString(n.tok.text)
			// The header stays one line when it fits; a block of entries gets a line each.
			header := !seenHeader && n.tok.text != "Let"
			seenHeader = true
			if (header || len(g.entries) <= 1) && !hasLineComment([]node{g}) && width(n.tok.text)+width(flatGroup(g)) <= Width {
				b.WriteString(flatGroup(g))
			} else {
				broken(&b, g, 0)
			}
			i++
			continue
		}
		if n.group {
			write(&b, []node{n}, 0, 0)
			continue
		}
		b.WriteString(n.tok.text)
	}
	return strings.TrimSpace(b.String()) + "\n", nil
}

// same reports whether two parsed trees are the same, positions aside.
func same(a, b *cdsl.Expr) bool {
	if a == nil || b == nil {
		return a == b
	}
	if a.Kind != b.Kind || a.Name != b.Name || a.Op != b.Op || !js.StrictEquals(a.Value, b.Value) && !(a.Value.IsUndefined() && b.Value.IsUndefined()) {
		return false
	}
	if len(a.Segments) != len(b.Segments) || len(a.Items) != len(b.Items) || len(a.Positional) != len(b.Positional) {
		return false
	}
	for i := range a.Segments {
		if a.Segments[i].Text != b.Segments[i].Text || !same(a.Segments[i].Expr, b.Segments[i].Expr) {
			return false
		}
	}
	for i := range a.Items {
		if !same(a.Items[i], b.Items[i]) {
			return false
		}
	}
	for i := range a.Positional {
		if !same(a.Positional[i], b.Positional[i]) {
			return false
		}
	}
	keys, other := a.Args.Keys(), b.Args.Keys()
	if len(keys) != len(other) {
		return false
	}
	for i, key := range keys {
		if key != other[i] || !same(a.Args.Get(key), b.Args.Get(key)) {
			return false
		}
	}
	return same(a.Child, b.Child) && same(a.Left, b.Left) && same(a.Right, b.Right) &&
		same(a.Condition, b.Condition) && same(a.Yes, b.Yes) && same(a.No, b.No) &&
		same(a.Target, b.Target) && same(a.IndexExpr, b.IndexExpr)
}

// libHeader lets lib.duet (a Let block with no Page or Component before it)
// parse as the compilers read it (cdsl.AnalyzeLib).
const libHeader = "Page(name: \"lib\")\n"

func parseFile(src string) cdsl.Parsed {
	if strings.HasPrefix(strings.TrimLeft(src, " \t\r\n"), "Let") {
		return cdsl.ParseSource(libHeader + src + "\nBuild(Empty())")
	}
	return cdsl.ParseSource(src)
}

// nameEnd matches a word a call's bracket can follow: a name.
var nameEnd = regexp.MustCompile(`[A-Za-z0-9_]$`)
