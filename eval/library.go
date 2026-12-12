package eval

import (
	"encoding/json"
	"math"
	"math/big"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

// The library: upskaleapp's duetFunctions.ts, the website's functions.ts and
// the Dart runtime's studioLibraryFunction, in Go. Dates are ISO text: a day
// ("2026-11-22", local midnight) or a moment ("2026-11-22T09:30:00Z").

var libraryFunctions = map[string]bool{
	"replace": true, "split": true, "trim": true, "startsWith": true, "endsWith": true, "padStart": true,
	"formatNumber": true, "percent": true, "abs": true, "sin": true, "cos": true,
	"sum": true, "last": true, "reverse": true, "unique": true, "sort": true, "map": true, "find": true, "any": true, "all": true, "groupBy": true,
	"now": true, "today": true, "formatDate": true, "addDays": true, "daysBetween": true, "timeAgo": true,
}

// Now is the time the library runs at: the clock, unless a test sets it.
var Now = time.Now

// IsLibraryCall is whether the library runs this call: one of its
// functions, or filter given a function.
func IsLibraryCall(name string, args []any) bool {
	if libraryFunctions[name] {
		return true
	}
	_, fn := arg(args, 1).(Func)
	return name == "filter" && fn
}

func text(v any) string {
	switch v.(type) {
	case nil:
		return ""
	case string, float64, bool:
		return String(v)
	}
	return ""
}

func parseNumber(s string) (float64, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, false
	}
	n, err := strconv.ParseFloat(s, 64)
	return n, err == nil && !math.IsInf(n, 0) && !math.IsNaN(n)
}

func num(v any) float64 {
	switch x := v.(type) {
	case float64:
		if math.IsInf(x, 0) || math.IsNaN(x) {
			return 0
		}
		return x
	case string:
		if n, ok := parseNumber(x); ok {
			return n
		}
	}
	return 0
}

func whole(v any) float64 { return math.Trunc(num(v)) }

// field is what a list function reads of an item: a field ("price",
// "store.name"), what a function makes of it, or the item itself.
func field(item, path any) any {
	if f, ok := path.(Func); ok {
		return f(item)
	}
	if path == nil || path == "" {
		return item
	}
	current := item
	for _, key := range strings.Split(text(path), ".") {
		m, ok := current.(map[string]any)
		if !ok {
			return nil
		}
		current = m[key]
	}
	return current
}

func compare(a, b any) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	}
	x, xok := a.(float64)
	y, yok := b.(float64)
	if xok && yok {
		switch {
		case x < y:
			return -1
		case x > y:
			return 1
		}
		return 0
	}
	return compareText(text(a), text(b))
}

// toFixed is JavaScript's n.toFixed(places): the nearer of the two
// decimals, the larger when it's half way, on the exact binary value.
func toFixed(n float64, places int) string {
	exact := new(big.Float).SetPrec(2000).SetFloat64(n)
	scale := new(big.Float).SetPrec(2000).SetFloat64(math.Pow(10, float64(places)))
	scaled := new(big.Float).SetPrec(2000).Mul(exact, scale)
	floor, _ := scaled.Int(nil)
	if scaled.Sign() < 0 {
		floor.Sub(floor, big.NewInt(1)) // Int truncates toward zero
		if new(big.Float).SetInt(floor).Cmp(scaled) == 0 {
			floor.Add(floor, big.NewInt(1))
		}
	}
	rest := new(big.Float).SetPrec(2000).Sub(scaled, new(big.Float).SetInt(floor))
	if rest.Cmp(big.NewFloat(0.5)) >= 0 {
		floor.Add(floor, big.NewInt(1))
	}
	digits := floor.String()
	negative := strings.HasPrefix(digits, "-")
	digits = strings.TrimPrefix(digits, "-")
	if places > 0 {
		for len(digits) <= places {
			digits = "0" + digits
		}
		digits = digits[:len(digits)-places] + "." + digits[len(digits)-places:]
	}
	if negative {
		return "-" + digits
	}
	return digits
}

// FormatNumber is 1234567.891 as "1,234,567.89".
func FormatNumber(value, decimals any) string {
	places := int(math.Min(10, math.Max(0, whole(decimals))))
	n := num(value)
	fixed := toFixed(math.Abs(n), places)
	parts := strings.SplitN(fixed, ".", 2)
	w := parts[0]
	var grouped strings.Builder
	for i, c := range w {
		if i > 0 && (len(w)-i)%3 == 0 {
			grouped.WriteByte(',')
		}
		grouped.WriteRune(c)
	}
	sign := ""
	if again, _ := strconv.ParseFloat(fixed, 64); n < 0 && again != 0 {
		sign = "-"
	}
	out := sign + grouped.String()
	if len(parts) > 1 {
		out += "." + parts[1]
	}
	return out
}

var (
	months   = []string{"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"}
	weekdays = []string{"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"}
	dayText  = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})$`)
	tokens   = regexp.MustCompile(`'[^']*'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|ss|a`)
)

// parseDate is a date's text as a time: a day at local midnight, a moment
// as it says (without a zone, local).
func parseDate(v any) (time.Time, bool) {
	given := strings.TrimSpace(text(v))
	if given == "" {
		return time.Time{}, false
	}
	if m := dayText.FindStringSubmatch(given); m != nil {
		y, _ := strconv.Atoi(m[1])
		mo, _ := strconv.Atoi(m[2])
		d, _ := strconv.Atoi(m[3])
		return time.Date(y, time.Month(mo), d, 0, 0, 0, 0, time.Local), true
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if t, err := time.Parse(layout, given); err == nil {
			return t.Local(), true
		}
	}
	for _, layout := range []string{"2006-01-02T15:04:05.000", "2006-01-02T15:04:05", "2006-01-02T15:04"} {
		if t, err := time.ParseInLocation(layout, given, time.Local); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

func two(n int) string { return strconv.Itoa(100 + n)[1:] }

func dayOf(t time.Time) string {
	return strconv.Itoa(t.Year()) + "-" + two(int(t.Month())) + "-" + two(t.Day())
}

func iso(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

// FormatDate is a date as a pattern says ("d MMM yyyy" without one).
func FormatDate(value, pattern any) string {
	t, ok := parseDate(value)
	if !ok {
		return ""
	}
	p := text(pattern)
	if p == "" {
		p = "d MMM yyyy"
	}
	hour12 := t.Hour() % 12
	if hour12 == 0 {
		hour12 = 12
	}
	return tokens.ReplaceAllStringFunc(p, func(token string) string {
		switch token {
		case "yyyy":
			return strconv.Itoa(t.Year())
		case "yy":
			return two(t.Year() % 100)
		case "MMMM":
			return months[t.Month()-1]
		case "MMM":
			return months[t.Month()-1][:3]
		case "MM":
			return two(int(t.Month()))
		case "M":
			return strconv.Itoa(int(t.Month()))
		case "dd":
			return two(t.Day())
		case "d":
			return strconv.Itoa(t.Day())
		case "EEEE":
			return weekdays[t.Weekday()]
		case "EEE":
			return weekdays[t.Weekday()][:3]
		case "HH":
			return two(t.Hour())
		case "H":
			return strconv.Itoa(t.Hour())
		case "hh":
			return two(hour12)
		case "h":
			return strconv.Itoa(hour12)
		case "mm":
			return two(t.Minute())
		case "ss":
			return two(t.Second())
		case "a":
			if t.Hour() < 12 {
				return "AM"
			}
			return "PM"
		}
		return token[1 : len(token)-1]
	})
}

func startOfDay(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.Local)
}

func jsRound(x float64) float64 { return math.Floor(x + 0.5) }

func timeAgo(value any, now time.Time) string {
	t, ok := parseDate(value)
	if !ok {
		return ""
	}
	seconds := jsRound(float64(now.Sub(t).Milliseconds()) / 1000)
	ahead := seconds < 0
	s := math.Abs(seconds)
	if s < 45 {
		return "just now"
	}
	say := func(n float64, unit string) string {
		words := strconv.Itoa(int(n)) + " " + unit + "s"
		if n == 1 {
			if unit == "hour" {
				words = "an hour"
			} else {
				words = "a " + unit
			}
		}
		if ahead {
			return "in " + words
		}
		return words + " ago"
	}
	switch {
	case s < 3600:
		return say(math.Max(1, jsRound(s/60)), "minute")
	case s < 86400:
		return say(jsRound(s/3600), "hour")
	}
	days := jsRound(s / 86400)
	switch {
	case days == 1:
		if ahead {
			return "tomorrow"
		}
		return "yesterday"
	case days < 30:
		return say(days, "day")
	case days < 365:
		return say(jsRound(days/30), "month")
	}
	return say(jsRound(days/365), "year")
}

// key is a value as JSON, for unique and groupBy (JSON.stringify).
func key(v any) string {
	if _, fn := v.(Func); fn {
		return "null"
	}
	raw, _ := json.Marshal(v)
	return string(raw)
}

// Library runs one of the library's functions.
func Library(name string, args []any) any {
	a, b, c := arg(args, 0), arg(args, 1), arg(args, 2)
	list, _ := a.([]any)
	now := Now()
	switch name {
	case "replace":
		if a == nil {
			return nil
		}
		return strings.Join(strings.Split(text(a), text(b)), text(c))
	case "split":
		if a == nil {
			return []any{}
		}
		var parts []string
		if text(b) == "" {
			for _, unit := range utf16.Encode([]rune(text(a))) {
				parts = append(parts, string(utf16.Decode([]uint16{unit})))
			}
		} else {
			parts = strings.Split(text(a), text(b))
		}
		out := make([]any, len(parts))
		for i, p := range parts {
			out[i] = p
		}
		return out
	case "trim":
		if a == nil {
			return nil
		}
		return strings.TrimSpace(text(a))
	case "startsWith":
		return strings.HasPrefix(text(a), text(b))
	case "endsWith":
		return strings.HasSuffix(text(a), text(b))
	case "padStart":
		s := text(a)
		length := int(math.Max(0, whole(b)))
		pad := text(c)
		if c == nil || pad == "" {
			pad = " "
		}
		missing := length - len(utf16.Encode([]rune(s)))
		if missing <= 0 {
			return s
		}
		fill := strings.Repeat(pad, missing/len(pad)+1)
		return string(utf16.Decode(utf16.Encode([]rune(fill))[:missing])) + s
	case "formatNumber":
		return FormatNumber(a, b)
	case "percent":
		return FormatNumber(num(a)*100, b) + "%"
	case "abs":
		return math.Abs(num(a))
	case "sin":
		return math.Sin(num(a))
	case "cos":
		return math.Cos(num(a))
	case "sum":
		total := 0.0
		for _, item := range list {
			total += num(field(item, b))
		}
		return total
	case "last":
		if len(list) > 0 {
			return list[len(list)-1]
		}
		return nil
	case "reverse":
		out := make([]any, len(list))
		for i, item := range list {
			out[len(list)-1-i] = item
		}
		return out
	case "unique":
		seen := map[string]bool{}
		out := []any{}
		for _, item := range list {
			k := key(field(item, b))
			if !seen[k] {
				seen[k] = true
				out = append(out, item)
			}
		}
		return out
	case "sort":
		descending := c == true
		out := append([]any{}, list...)
		sort.SliceStable(out, func(i, j int) bool {
			p, q := field(out[i], b), field(out[j], b)
			order := compare(p, q)
			if p != nil && q != nil && descending {
				order = compare(q, p)
			}
			return order < 0
		})
		return out
	case "map":
		out := []any{}
		for i, item := range list {
			if i == 1000 {
				break
			}
			out = append(out, field(item, b))
		}
		return out
	case "filter":
		out := []any{}
		for _, item := range list {
			if Truthy(field(item, b)) && len(out) < 200 {
				out = append(out, item)
			}
		}
		return out
	case "find":
		for _, item := range list {
			if Truthy(field(item, b)) {
				return item
			}
		}
		return nil
	case "any":
		for _, item := range list {
			if Truthy(field(item, b)) {
				return true
			}
		}
		return false
	case "all":
		for _, item := range list {
			if !Truthy(field(item, b)) {
				return false
			}
		}
		return true
	case "groupBy":
		index := map[string]int{}
		out := []any{}
		for _, item := range list {
			k := field(item, b)
			id := key(k)
			at, has := index[id]
			if !has {
				at = len(out)
				index[id] = at
				out = append(out, map[string]any{"key": k, "items": []any{}})
			}
			group := out[at].(map[string]any)
			group["items"] = append(group["items"].([]any), item)
		}
		return out
	case "now":
		return iso(now)
	case "today":
		return dayOf(now)
	case "formatDate":
		return FormatDate(a, b)
	case "addDays":
		t, ok := parseDate(a)
		if !ok {
			return nil
		}
		moved := time.Date(t.Year(), t.Month(), t.Day()+int(whole(b)), t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), time.Local)
		if dayText.MatchString(strings.TrimSpace(text(a))) {
			return dayOf(moved)
		}
		return iso(moved)
	case "daysBetween":
		from, fok := parseDate(a)
		to, tok := parseDate(b)
		if !fok || !tok {
			return 0.0
		}
		return jsRound(startOfDay(to).Sub(startOfDay(from)).Hours() / 24)
	case "timeAgo":
		return timeAgo(a, now)
	}
	return nil
}
