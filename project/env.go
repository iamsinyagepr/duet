package project

import (
	"bufio"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// A project's .env holds what it's set up with that stays off GitHub (it's
// in .gitignore): its packages' settings, and the secrets its website's
// server sends (Http(secret: "NAME"), Request(secret: "NAME")). One NAME=value
// a line, # for a comment, a value in quotes when it has spaces.

// EnvFile is the .env file of a project.
func EnvFile(dir string) string { return filepath.Join(dir, ".env") }

var envName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// ValidEnvName says whether name can be a .env variable's name.
func ValidEnvName(name string) bool { return envName.MatchString(name) }

// ReadEnv reads a project's .env: none is an empty one.
func ReadEnv(dir string) (map[string]string, error) {
	values := map[string]string{}
	file, err := os.Open(EnvFile(dir))
	if errors.Is(err, os.ErrNotExist) {
		return values, nil
	}
	if err != nil {
		return nil, err
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)
	for scanner.Scan() {
		if name, value, ok := envLine(scanner.Text()); ok {
			values[name] = value
		}
	}
	return values, scanner.Err()
}

// envLine reads one line: NAME=value (export NAME=value too).
func envLine(line string) (name, value string, ok bool) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "#") {
		return "", "", false
	}
	line = strings.TrimPrefix(line, "export ")
	name, value, found := strings.Cut(line, "=")
	name = strings.TrimSpace(name)
	if !found || !ValidEnvName(name) {
		return "", "", false
	}
	value = strings.TrimSpace(value)
	switch {
	case strings.HasPrefix(value, `"`):
		if unquoted, err := strconv.Unquote(value); err == nil {
			value = unquoted
		} else {
			value = strings.Trim(value, `"`)
		}
	case strings.HasPrefix(value, "'"):
		value = strings.Trim(value, "'")
	default:
		// An unquoted value's comment: " # …".
		if at := strings.Index(value, " #"); at >= 0 {
			value = strings.TrimSpace(value[:at])
		}
	}
	return name, value, true
}

// SetEnv changes a project's .env: each name to its value, or (an empty
// value) away. The file's other lines, comments and order stay as they are;
// a new name goes at the end.
func SetEnv(dir string, changes map[string]string) error {
	for name := range changes {
		if !ValidEnvName(name) {
			return errors.New(name + " can't be a .env name: letters, digits and _, not starting with a digit")
		}
	}
	raw, err := os.ReadFile(EnvFile(dir))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	var lines []string
	if len(raw) > 0 {
		lines = strings.Split(strings.TrimRight(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n"), "\n")
	}
	done := map[string]bool{}
	var kept []string
	for _, line := range lines {
		name, _, ok := envLine(line)
		value, changed := changes[name]
		if !ok || !changed {
			kept = append(kept, line)
			continue
		}
		if value != "" && !done[name] {
			kept = append(kept, name+"="+envValue(value))
		}
		done[name] = true
	}
	var added []string
	for name, value := range changes {
		if !done[name] && value != "" {
			added = append(added, name)
		}
	}
	sort.Strings(added)
	for _, name := range added {
		kept = append(kept, name+"="+envValue(changes[name]))
	}
	text := strings.Join(kept, "\n")
	if text != "" {
		text += "\n"
	}
	return os.WriteFile(EnvFile(dir), []byte(text), 0o600)
}

// envValue writes a value, quoted when it has to be.
func envValue(value string) string {
	if strings.ContainsAny(value, " \t#\"'\\\n=") {
		return strconv.Quote(value)
	}
	return value
}

// PackageEnvName is the .env name of a package's setting: notifications'
// apiKey is NOTIFICATIONS_API_KEY.
func PackageEnvName(pkg, setting string) string {
	var b strings.Builder
	for _, part := range []string{pkg, "_", setting} {
		for i, r := range part {
			switch {
			case r >= 'A' && r <= 'Z':
				// camelCase: a word starts here.
				if i > 0 && part[i-1] >= 'a' && part[i-1] <= 'z' {
					b.WriteByte('_')
				}
				b.WriteRune(r)
			case r >= 'a' && r <= 'z':
				b.WriteRune(r - 'a' + 'A')
			case r >= '0' && r <= '9':
				b.WriteRune(r)
			default:
				b.WriteByte('_')
			}
		}
	}
	return strings.Trim(regexp.MustCompile(`_+`).ReplaceAllString(b.String(), "_"), "_")
}
