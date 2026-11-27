package eval

import (
	"reflect"
	"testing"

	"github.com/iamsinyagepr/duet/cdsl"
)

// Render works out what a tree shows: texts and labels, If, ForEach and a
// project's components, with their options' defaults and what's passed in.
func TestRender(t *testing.T) {
	frame := `Component(id: "custom/frame", name: "Frame", kind: Kind.section, description: "A frame")

Options(
  title: String(label: "Title", maxLength: 40, default: "Frame"),
)

Build(Column(children: [Text(child: "TOP ${options.title}"), Outlet(), Text(child: "BOTTOM")]))
`
	analyses, _ := cdsl.AnalyzeComponents([]cdsl.Source{{Name: "Frame", Source: frame}}, nil, nil)
	if analyses["Frame"] == nil {
		t.Fatal("Frame didn't analyse")
	}
	components := Components(analyses)
	cases := []struct {
		source string
		want   []string
	}{
		{`Frame(title: "Menu", child: Text(child: "inside"))`, []string{"TOP Menu", "inside", "BOTTOM"}},
		{`Frame()`, []string{"TOP Frame", "BOTTOM"}},
		{`Column(children: [ForEach(items: [1, 2], as: "n", child: Text(child: "row ${n}"))])`, []string{"row 1", "row 2"}},
		{`If(condition: 1 > 2, then: Text(child: "yes"), else: Button(label: "no", onTap: Toast(message: "x")))`, []string{"no"}},
	}
	for _, c := range cases {
		expr, problem := cdsl.ParseExpression(c.source)
		if problem != nil {
			t.Fatalf("%s: %s", c.source, problem.Message)
		}
		if got := Render(expr, Scope{}, components); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %q, want %q", c.source, got, c.want)
		}
	}
}
