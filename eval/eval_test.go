package eval

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"github.com/iamsinyagepr/flux/cdsl"
)

// The library gives what Studio's (fluxFunctions.ts) gives, case for case:
// testdata/library.json is its answers, recorded in Studio's library. The
// date cases assume the machine's time zone they were recorded in has no
// daylight saving between the dates (Africa/Johannesburg).
func TestLibraryMatchesStudio(t *testing.T) {
	raw, err := os.ReadFile("testdata/library.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name string `json:"name"`
		Args []any  `json:"args"`
		Want any    `json:"want"`
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		got := normal(Library(c.Name, c.Args))
		if !reflect.DeepEqual(got, c.Want) {
			t.Errorf("%s(%v) = %#v, want %#v", c.Name, c.Args, got, c.Want)
		}
	}
}

// normal is a value as JSON round-trips it, to compare with recorded JSON.
func normal(v any) any {
	raw, _ := json.Marshal(v)
	var out any
	_ = json.Unmarshal(raw, &out)
	return out
}

func TestExpressions(t *testing.T) {
	scope := Scope{"state": map[string]any{"rows": []any{map[string]any{"qty": 2.0}, map[string]any{"qty": 3.0}}}, "name": " a-b "}
	cases := map[string]any{
		`1 + 2 * 3`:                       7.0,
		`"a" + "b"`:                       "ab",
		`"n" + 1`:                         nil,
		`"${1 + 1} items"`:                "2 items",
		`state.rows[1].qty`:               3.0,
		`last(state.rows).qty`:            3.0,
		`sum(state.rows, r => r.qty * 2)`: 10.0,
		`{ a: { b: "deep" } }.a.b`:        "deep",
		`null ?? "x"`:                     "x",
		`0 || "zero"`:                     "zero",
		`!""`:                             true,
		`upper(trim(name))`:               "A-B",
		`map([1, 2, 3], n => n * n)`:      []any{1.0, 4.0, 9.0},
		`filter(["a", "", "b"], s => s)`:  []any{"a", "b"},
		`length("héllo")`:                 5.0,
		`round(2.5)`:                      3.0,
		`formatNumber(1234.5, 2)`:         "1,234.50",
		`formatNumber(0.5)`:               "1",
		`formatNumber(2.5)`:               "3",
		`3 > 2 ? "yes" : "no"`:            "yes",
		`"b" > "a"`:                       true,
		`contains(["x", "y"], "y")`:       true,
		`join(split("a,b", ","), "+")`:    "a+b",
		`groupBy(["ab", "ac", "b"], s => length(s))`: []any{map[string]any{"key": 2.0, "items": []any{"ab", "ac"}}, map[string]any{"key": 1.0, "items": []any{"b"}}},
	}
	for source, want := range cases {
		expr, problem := cdsl.ParseExpression(source)
		if problem != nil {
			t.Errorf("%s: %s", source, problem.Message)
			continue
		}
		if got := normal(Eval(expr, scope)); !reflect.DeepEqual(got, normal(want)) {
			t.Errorf("%s = %#v, want %#v", source, got, want)
		}
	}
}
