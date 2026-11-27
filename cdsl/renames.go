package cdsl

import (
	"regexp"
	"strings"
)

// Names Duet has replaced, and the source rewrite that moves a project to
// the new ones (upskaleapp's renames.ts): duet migrate runs it on a folder,
// Studio as a project opens. The old names keep working, with a warning.

// Renamed are old names and the ones they are now.
var Renamed = map[string]string{
	"SavePreviewAddress":     "SaveAddress",
	"ResetPreviewPassword":   "ResetPassword",
	"SignOutPreviewCustomer": "SignOut",
}

// Superseded are old names still accepted with a warning, but not rewritten
// (their arguments differ).
var Superseded = map[string]string{
	"SubmitExampleOrder": "PlaceOrder",
}

var (
	wordStart = regexp.MustCompile(`^[A-Za-z_]`)
	wordPart  = regexp.MustCompile(`^[A-Za-z0-9_]`)
	callNext  = regexp.MustCompile(`^\s*\(`)
)

// RenameSource is a source with each old name called (Name followed by "(")
// renamed, outside strings and comments; the same source when there's none.
func RenameSource(source string) string {
	var out strings.Builder
	for i := 0; i < len(source); {
		c := source[i]
		switch {
		case c == '"':
			j, depth := i+1, 0
			for j < len(source) {
				if source[j] == '\\' {
					j += 2
				} else if depth == 0 && source[j] == '"' {
					break
				} else {
					if strings.HasPrefix(source[j:], "${") {
						depth++
						j++
					} else if depth > 0 && source[j] == '}' {
						depth--
					}
					j++
				}
			}
			end := min(j+1, len(source))
			out.WriteString(source[i:end])
			i = end
		case strings.HasPrefix(source[i:], "//"):
			stop := strings.IndexByte(source[i:], '\n')
			if stop < 0 {
				stop = len(source) - i
			}
			out.WriteString(source[i : i+stop])
			i += stop
		case strings.HasPrefix(source[i:], "/*"):
			stop := strings.Index(source[i+2:], "*/")
			end := len(source)
			if stop >= 0 {
				end = i + 2 + stop + 2
			}
			out.WriteString(source[i:end])
			i = end
		case wordStart.MatchString(source[i:]) && (i == 0 || !wordPart.MatchString(source[i-1:i]) && source[i-1] != '.'):
			j := i
			for j < len(source) && wordPart.MatchString(source[j:j+1]) {
				j++
			}
			word := source[i:j]
			if to, ok := Renamed[word]; ok && callNext.MatchString(source[j:]) {
				word = to
			}
			out.WriteString(word)
			i = j
		default:
			out.WriteByte(c)
			i++
		}
	}
	return out.String()
}
