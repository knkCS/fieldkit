package fieldkit

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

// The Go side of ADR-0034's template rules the shared fixtures cannot hold:
// invalid_template's reason and the template position, which the fixtures
// do not compare. Which templates are refused at all is in
// conformance/unreleased/validate-spec/computed-text-*.json.

// templated is a Template Text over the Fields of templateSpec.
func templated(accessor, template string) Field {
	settings, _ := json.Marshal(map[string]string{"template": template})
	return valueField("computed_text", accessor, string(settings))
}

// templateSpec is a Spec of every kind of Field a template reads, beside
// the Template Text under test.
func templateSpec(f Field) Spec {
	group := valueField("group", "authors", "")
	group.Children = []Field{valueField("text", "name", "")}
	fieldset := valueField("fieldset", "info", "")
	fieldset.Children = []Field{valueField("text", "court", ""), valueField("date", "decided", "")}
	return Spec{
		valueField("section", "tab", ""),
		valueField("text", "court", ""),
		valueField("textarea", "note", ""),
		valueField("rich_text", "body", ""),
		valueField("date", "decided", ""),
		valueField("number", "year", ""),
		choice("kind"),
		valueField("checkboxes", "tags", `{"options":[{"key":"a","label":"A"}]}`),
		valueField("list", "aliases", ""),
		valueField("single_reference", "ref", ""),
		group,
		fieldset,
		templated("other", "{{.court}}"),
		f,
	}
}

// templateFaults are the invalid_template errors as
// "path reason line:column".
func templateFaults(errs []Error) []string {
	var out []string
	for _, e := range errs {
		if e.Code == CodeInvalidTemplate {
			out = append(out, fmt.Sprintf("%s %v %v:%v", e.Path, e.Params["reason"], e.Params["line"], e.Params["column"]))
		}
	}
	slices.Sort(out)
	return out
}

func TestValidateSpecReportsEachTemplateFaultWithItsReasonAndPosition(t *testing.T) {
	const at = "/title/settings/template"
	cases := []struct {
		name     string
		template string
		want     []string
	}{
		{"valid", `{{.court}}{{with .note}}: {{.}}{{end}}{{if .year}} {{.year}}{{else}}-{{end}}`, nil},
		{"every helper on its type", `{{plain .body}} {{plain .court}} {{plain .note}} {{label .kind}} {{.tags | label | join ", "}} {{date "02.01.2006" .decided}} {{.decided | date "2006"}} {{join ", " .aliases}} {{.info.court}} {{plain .info.court}}`, nil},
		{"range over a list and its rows", `{{range .authors}}{{.name}}{{.nope}}{{end}}{{range $i, $a := .authors}}{{$a.name}}{{end}}`, nil},
		{"$ anywhere", `{{with .court}}{{$.note}}{{end}}{{range .authors}}{{$.court}}{{end}}`, nil},
		{"built-ins", `{{if and (eq .kind "a") (not .year)}}{{printf "%s" .court}}{{len .aliases}}{{end}}`, nil},
		{"an unclosed action", "ab\n  {{.court", []string{at + " syntax 2:3"}},
		{"an unexpected end", "{{.court}}\nx {{end}}", []string{at + " syntax 2:3"}},
		{"a missing end", "{{if .court}}x", []string{at + " syntax 1:15"}},
		{"an unknown function", "{{.court}} {{upper .court}}", []string{at + " unknown_function 1:14"}},
		{"Compute's own functions are not the author's", "{{_fieldkit_text .court}}", []string{at + " unknown_function 1:3"}},
		{"a column in characters", "ä {{nope}}", []string{at + " unknown_function 1:5"}},
		{"no such Field", "{{.court}}\n{{.nope}}", []string{at + " unknown_field 2:3"}},
		{"no such Field in a Fieldset", "{{.info.nope}}", []string{at + " unknown_field 1:3"}},
		{"three segments deep", "{{.info.court.x}}", []string{at + " unknown_field 1:3"}},
		{"a defined template's dot is not followed", `{{define "x"}}{{.nope}}{{$.nope}}{{end}}{{template "x" .court}}`, nil},
		{"past a value", "{{.court.x}}", []string{at + " unknown_field 1:3"}},
		{"a Marker is no Field", "{{.tab}}", []string{at + " unknown_field 1:3"}},
		{"no such Field in a with's pipe", "{{with .nope}}{{.}}{{end}}", []string{at + " unknown_field 1:8"}},
		{"no such Field in an if body", "{{if .court}}{{.nope}}{{end}}", []string{at + " unknown_field 1:16"}},
		{"no such Field by $", "{{with .court}}{{$.nope}}{{end}}", []string{at + " unknown_field 1:18"}},
		{"through a list", "{{.authors.name}}", []string{at + " through_list 1:3"}},
		{"through a list by $", "{{range .authors}}{{$.authors.name}}{{end}}", []string{at + " through_list 1:21"}},
		{"through a list into join", `{{join ", " .authors.name}}`, []string{at + " through_list 1:13"}},
		{"plain on a date", "{{plain .decided}}", []string{at + " wrong_type 1:3"}},
		{"plain on a pipe from a number", "{{.year | plain}}", []string{at + " wrong_type 1:11"}},
		{"label without Options", "{{label .court}}", []string{at + " wrong_type 1:3"}},
		{"date on a text", `{{date "2006" .court}}`, []string{at + " wrong_type 1:3"}},
		{"join on a Group's rows", `{{join ", " .authors}}`, []string{at + " wrong_type 1:3"}},
		{"past a Single Reference's value", "{{.ref.id}} {{.body.type}}", nil},
		{"join on a text", `{{.court | join ", "}}`, []string{at + " wrong_type 1:12"}},
		{"a helper in a range's row", "{{range .authors}}{{date \"2006\" .name}}{{end}}", []string{at + " wrong_type 1:21"}},
		{"reads another Template Text", "{{.other}}", []string{at + " reads_computed 1:3"}},
		{"reads itself", "{{with .title}}{{.}}{{end}}", []string{at + " reads_computed 1:8"}},
		{"every fault", "{{nope .x}}\n{{.other}}", []string{at + " reads_computed 2:3", at + " unknown_field 1:8", at + " unknown_function 1:3"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := templateFaults(ValidateSpec(templateSpec(templated("title", tc.template))))
			if !slices.Equal(got, tc.want) {
				t.Errorf("template %q\n got: %q\nwant: %q", tc.template, got, tc.want)
			}
		})
	}
}

func TestValidateSpecNamesWhatATemplateFaultIsAbout(t *testing.T) {
	cases := []struct {
		template string
		key      string
		want     any
	}{
		{"{{upper .court}}", "function", "upper"},
		{"{{.info.nope}}", "field", ".info.nope"},
		{"{{.authors.name}}", "field", ".authors.name"},
		{"{{$.other}}", "field", "$.other"},
		{"{{plain .decided}}", "helper", "plain"},
		{"{{plain .decided}}", "field", ".decided"},
		{"{{.court", "message", "unclosed action"},
	}
	for _, tc := range cases {
		errs := ValidateSpec(templateSpec(templated("title", tc.template)))
		if len(errs) != 1 || errs[0].Code != CodeInvalidTemplate {
			t.Fatalf("template %q: %v", tc.template, errs)
		}
		got := errs[0].Params[tc.key]
		if s, ok := got.(string); !ok || !strings.Contains(s, tc.want.(string)) {
			t.Errorf("template %q: params[%q] = %v, want %v", tc.template, tc.key, got, tc.want)
		}
	}
}

func TestValidateSpecChecksNoTemplateItCannotRead(t *testing.T) {
	// A template that is no non-empty string is invalid_setting alone, and a
	// Template Text below the top level invalid_position alone: "." in its
	// template is nothing a rule could read.
	group := valueField("group", "rows", "")
	group.Children = []Field{templated("inner", "{{.nope}}")}
	empty := templated("empty", "")
	errs := ValidateSpec(Spec{empty, group})
	if got := templateFaults(errs); len(got) != 0 {
		t.Errorf("got %q", got)
	}
}

func TestValidateSpecReadsALinkedFieldsetAsUnknown(t *testing.T) {
	// A Fieldset linking a Blueprint holds Fields only once resolved: in the
	// authored Spec, a path into it cannot be checked, so it is not refused.
	linked := valueField("fieldset", "info", `{"blueprint":"bp-1"}`)
	spec := Spec{linked, templated("title", "{{.info.court}}")}
	if got := templateFaults(ValidateSpec(spec)); len(got) != 0 {
		t.Errorf("got %q", got)
	}
}

func TestValidateResolvedSpecChecksTemplates(t *testing.T) {
	resolved := &ResolvedSpec{Fields: templateSpec(templated("title", "{{.nope}}"))}
	got := templateFaults(ValidateResolvedSpec(resolved))
	want := []string{"/title/settings/template unknown_field 1:3"}
	if !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}
