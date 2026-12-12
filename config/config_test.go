package config

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/iamsinyagepr/duet/js"
)

func parse(t *testing.T, text string) *js.JSON {
	t.Helper()
	var value *js.JSON
	if err := json.Unmarshal([]byte(text), &value); err != nil {
		t.Fatal(err)
	}
	return value
}

// Valid accepts what projectConfig.ts's validStudioConfig does: see-through
// colours (#rrggbbaa) and a Google Fonts family as the font.
func TestValid(t *testing.T) {
	cases := []struct {
		config string
		valid  bool
	}{
		{`{"iconLibrary": "material"}`, true},
		{`{"iconLibrary": "material", "colors": {"primary": "#3d5afe"}}`, true},
		{`{"iconLibrary": "material", "colors": {"black8": "#00000014"}}`, true},
		{`{"iconLibrary": "material", "colors": {"primary": "#3d5af"}}`, false},
		{`{"iconLibrary": "material", "colors": {"primary": "#3d5afe0"}}`, false},
		{`{"iconLibrary": "material", "font": "Inter"}`, true},
		{`{"iconLibrary": "material", "font": "Playfair Display"}`, true},
		{`{"iconLibrary": "material", "font": "M PLUS 1p"}`, true},
		{`{"iconLibrary": "material", "font": "Inter "}`, false},
		{`{"iconLibrary": "material", "font": "Inter; color: red"}`, false},
		{`{"iconLibrary": "material", "font": 12}`, false},
		{`{"iconLibrary": "material", "typeface": "Inter"}`, false},
	}
	// Every group is there, as a saved duet.json has them.
	const groups = `"spacing": {}, "radii": {}, "fontSizes": {}, "iconSizes": {}, `
	for _, c := range cases {
		withGroups := c.config
		if !strings.Contains(withGroups, `"colors"`) {
			withGroups = "{" + `"colors": {}, ` + withGroups[1:]
		}
		withGroups = "{" + groups + withGroups[1:]
		if got := Valid(parse(t, withGroups)); got != c.valid {
			t.Errorf("Valid(%s) = %v, want %v", c.config, got, c.valid)
		}
	}
}
