package cdsl

import (
	"strings"
	"testing"
)

func TestAnalyzeTypes(t *testing.T) {
	types, problems := AnalyzeTypes(`Type(name: "Dish", fields: {
  id: "string",
  price_cents: "Cents",
  sides: "Side[]",
  store: "Store | null",
})
Type(name: "Side", fields: { name: "string" })`)
	if len(problems) > 0 {
		t.Fatalf("problems: %+v", problems)
	}
	if len(types["Dish"]) != 4 || types["Side"][0].Name != "name" {
		t.Fatalf("types: %+v", types)
	}
	SetProjectTypes(types)
	defer SetProjectTypes(nil)
	if got := FieldsType("Dish", []string{"sides"}); got != "Side[]" {
		t.Errorf("Dish.sides is %q", got)
	}
	if got := FieldsType("Dish", []string{"store", "name"}); got != "string" {
		t.Errorf("Dish.store.name is %q", got)
	}
}

func TestAnalyzeTypesProblems(t *testing.T) {
	for source, want := range map[string]string{
		`Type(name: "dish", fields: { a: "string" })`:  "capital letter",
		`Type(name: "Store", fields: { a: "string" })`: "API's types already",
		`Type(name: "Dish", fields: { a: "Nope" })`:    "no type Nope",
		`Type(name: "Dish")`:                           "record of each field",
		`Text(child: "x")`:                             "Type(name:",
		`Type(name: "Dish", fields: { a: 2 })`:         "A field's type is text",
	} {
		_, problems := AnalyzeTypes(source)
		if len(problems) == 0 || !strings.Contains(problems[0].Message, want) {
			t.Errorf("%s: %+v, want %q", source, problems, want)
		}
	}
}
