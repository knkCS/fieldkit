package fieldkit

import (
	"encoding/json"
	"runtime"
	"strings"
	"testing"
	"time"
)

func computeSpec(t *testing.T, fields string) *ResolvedSpec {
	t.Helper()
	spec, err := DecodeSpec(json.RawMessage(fields))
	if err != nil {
		t.Fatal(err)
	}
	return &ResolvedSpec{Fields: spec}
}

const computeTitleSpec = `[
	{"field_type": "text", "config": {"name": "a", "api_accessor": "a", "required": false, "instructions": ""}, "system": false},
	{"field_type": "computed_text", "config": {"name": "title", "api_accessor": "title", "required": false, "instructions": ""},
	 "settings": {"template": "{{.a}} & <b>"}, "system": false}
]`

func TestComputeLeavesDataWithoutATemplateTextAlone(t *testing.T) {
	resolved := computeSpec(t, `[{"field_type": "text", "config": {"name": "a", "api_accessor": "a", "required": false, "instructions": ""}, "system": false}]`)
	data := json.RawMessage(`{ "a" : "x",  "b": 1.50 }`)
	got, warnings := Compute(resolved, data)
	if string(got) != string(data) || warnings != nil {
		t.Errorf("Compute = %s, %v; want the data unchanged", got, warnings)
	}
	if got, warnings := Compute(nil, data); string(got) != string(data) || warnings != nil {
		t.Errorf("Compute(nil) = %s, %v; want the data unchanged", got, warnings)
	}
}

func TestComputeKeepsOtherValuesAsStoredAndDoesNotEscapeHTML(t *testing.T) {
	got, warnings := Compute(computeSpec(t, computeTitleSpec), json.RawMessage(`{"a": "x", "n": 1.50, "title": "sent"}`))
	if len(warnings) > 0 {
		t.Fatalf("warnings: %v", warnings)
	}
	if want := `{"a":"x","n":1.50,"title":"x & <b>"}`; string(got) != want {
		t.Errorf("Compute = %s, want %s", got, want)
	}
}

func TestComputeOnEmptyData(t *testing.T) {
	got, warnings := Compute(computeSpec(t, computeTitleSpec), nil)
	if want := `{"title":" & <b>"}`; string(got) != want || len(warnings) > 0 {
		t.Errorf("Compute = %s, %v; want %s", got, warnings, want)
	}
}

func TestComputeOnDataThatIsNoObject(t *testing.T) {
	for _, data := range []string{`[]`, `"x"`, `{`, `null`, `{} {}`} {
		got, warnings := Compute(computeSpec(t, computeTitleSpec), json.RawMessage(data))
		if string(got) != data {
			t.Errorf("%s: Compute returned %s, want the data as it was", data, got)
		}
		if len(warnings) != 1 || warnings[0].Path != "" || warnings[0].Code != WarningComputeFailed || warnings[0].Message == "" {
			t.Errorf("%s: warnings = %v, want one compute_failed at the data", data, warnings)
		}
	}
}

func TestComputeWarningsSayWhy(t *testing.T) {
	resolved := computeSpec(t, `[
		{"field_type": "text", "config": {"name": "a", "api_accessor": "a", "required": false, "instructions": ""}, "system": false},
		{"field_type": "computed_text", "config": {"name": "d", "api_accessor": "d", "required": false, "instructions": ""},
		 "settings": {"template": "{{date \"2006\" .a}}"}, "system": false}
	]`)
	_, warnings := Compute(resolved, json.RawMessage(`{"a": "kein Datum"}`))
	if len(warnings) != 1 || !strings.Contains(warnings[0].Message, "kein Datum") {
		t.Errorf("warnings = %v, want one naming the value that is no date", warnings)
	}
}

// A rendering past its time is not waited for, but it stops: the goroutine
// running it does not live on.
func TestComputeStopsARenderingPastItsTime(t *testing.T) {
	items := make([]string, 200)
	for i := range items {
		items[i] = `"x"`
	}
	resolved := computeSpec(t, `[
		{"field_type": "list", "config": {"name": "l", "api_accessor": "l", "required": false, "instructions": ""}, "system": false},
		{"field_type": "computed_text", "config": {"name": "slow", "api_accessor": "slow", "required": false, "instructions": ""},
		 "settings": {"template": "{{range $.l}}{{range $.l}}{{range $.l}}{{range $.l}}{{end}}{{end}}{{end}}{{end}}"}, "system": false}
	]`)
	before := runtime.NumGoroutine()
	start := time.Now()
	_, warnings := Compute(resolved, json.RawMessage(`{"l": [`+strings.Join(items, ",")+`]}`))
	if elapsed := time.Since(start); elapsed > ComputeTimeout+time.Second {
		t.Errorf("Compute took %s", elapsed)
	}
	if len(warnings) != 1 || warnings[0].Code != WarningComputeTimeout || warnings[0].Path != "/slow" {
		t.Fatalf("warnings = %v, want compute_timeout at /slow", warnings)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Errorf("%d goroutines, %d before: the rendering did not stop", n, before)
	}
}

// A template that only recurses through template calls prints nothing,
// ranges over nothing and calls no helper, and one that calls itself twice
// fans out rather than reaching text/template's depth limit: its rendering
// stops all the same, because every template's body ticks
// (fieldkit#577).
func TestComputeStopsARenderingThatOnlyRecursesThroughTemplateCalls(t *testing.T) {
	for name, source := range map[string]string{
		"the main template": `{{template \"` + templateName + `\"}}{{template \"` + templateName + `\"}}`,
		"itself":            `{{define \"r\"}}{{template \"r\"}}{{template \"r\"}}{{end}}{{template \"r\"}}`,
		"each other": `{{define \"a\"}}{{template \"b\" .}}{{template \"b\" .}}{{end}}` +
			`{{define \"b\"}}{{template \"a\" .}}{{template \"a\" .}}{{end}}{{template \"a\" .}}`,
	} {
		t.Run(name, func(t *testing.T) {
			resolved := computeSpec(t, `[
				{"field_type": "computed_text", "config": {"name": "loop", "api_accessor": "loop", "required": false, "instructions": ""},
				 "settings": {"template": "`+source+`"}, "system": false}
			]`)
			before := runtime.NumGoroutine()
			start := time.Now()
			got, warnings := Compute(resolved, json.RawMessage(`{"loop": "sent"}`))
			if elapsed := time.Since(start); elapsed > ComputeTimeout+time.Second {
				t.Errorf("Compute took %s", elapsed)
			}
			if want := `{"loop":""}`; string(got) != want {
				t.Errorf("Compute = %s, want %s", got, want)
			}
			if len(warnings) != 1 || warnings[0].Code != WarningComputeTimeout || warnings[0].Path != "/loop" {
				t.Fatalf("warnings = %v, want compute_timeout at /loop", warnings)
			}
			deadline := time.Now().Add(2 * time.Second)
			for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
				time.Sleep(10 * time.Millisecond)
			}
			if n := runtime.NumGoroutine(); n > before {
				t.Errorf("%d goroutines, %d before: the rendering did not stop", n, before)
			}
		})
	}
}

func TestComputedTypesAreInTheCatalogueAtTheRootOnly(t *testing.T) {
	for id := range computedTypes {
		typ, ok := DefaultCatalogue().Type(id)
		if !ok {
			t.Fatalf("%s is not in the Catalogue", id)
		}
		if len(typ.Positions) != 1 || typ.Positions[0] != PositionRoot {
			t.Errorf("%s sits at %v, want root only", id, typ.Positions)
		}
	}
}

func computeOne(t *testing.T, fields, template, data string) (string, []Warning) {
	t.Helper()
	quoted, _ := json.Marshal(template)
	resolved := computeSpec(t, `[`+fields+`
		{"field_type": "computed_text", "config": {"name": "out", "api_accessor": "out", "required": false, "instructions": ""},
		 "settings": {"template": `+string(quoted)+`}, "system": false}]`)
	got, warnings := Compute(resolved, json.RawMessage(data))
	var out struct {
		Out string `json:"out"`
	}
	if err := json.Unmarshal(got, &out); err != nil {
		t.Fatalf("Compute returned %s: %v", got, err)
	}
	return out.Out, warnings
}

func TestComputeOnSettingsThatAreNoObject(t *testing.T) {
	for _, settings := range []string{`[]`, `"x"`, `3`} {
		resolved := computeSpec(t, `[{"field_type": "computed_text", "config": {"name": "out", "api_accessor": "out", "required": false, "instructions": ""},
			"settings": `+settings+`, "system": false}]`)
		if got, _ := Compute(resolved, json.RawMessage(`{"out": "sent"}`)); string(got) != `{}` {
			t.Errorf("settings %s: Compute = %s, want the Field Unset", settings, got)
		}
	}
}

// In a defined template $ is what it was called with, not the data's root:
// label reads its argument against that record's Fields — here the
// Fieldset's, whose kind has no Options — rather than the root's.
func TestComputeDollarInADefinedTemplate(t *testing.T) {
	kind := `{"field_type": "select", "config": {"name": "kind", "api_accessor": "kind", "required": false, "instructions": ""},
		"settings": {"options": [{"key": "a", "label": "Root A"}]}, "system": false},
		{"field_type": "fieldset", "config": {"name": "inner", "api_accessor": "inner", "required": false, "instructions": ""},
		"children": [{"field_type": "text", "config": {"name": "kind", "api_accessor": "kind", "required": false, "instructions": ""}, "system": false}], "system": false},`
	if got, warnings := computeOne(t, kind, `{{label $.kind}}`, `{"kind": "a"}`); got != "Root A" || len(warnings) > 0 {
		t.Errorf("at the root: %q, %v; want Root A", got, warnings)
	}
	got, warnings := computeOne(t, kind, `{{define "x"}}{{label $.kind}}{{end}}{{template "x" .inner}}`, `{"kind": "a", "inner": {"kind": "a"}}`)
	if got != "" || len(warnings) != 1 || warnings[0].Code != WarningComputeFailed {
		t.Errorf("in a defined template: %q, %v; want compute_failed", got, warnings)
	}
}

func TestComputeUnsetArrays(t *testing.T) {
	arrays := `{"field_type": "array", "config": {"name": "pairs", "api_accessor": "pairs", "required": false, "instructions": ""}, "system": false},
		{"field_type": "array", "config": {"name": "keyed", "api_accessor": "keyed", "required": false, "instructions": ""}, "settings": {"mode": "keyed"}, "system": false},`
	got, warnings := computeOne(t, arrays, `{{range .pairs}}x{{else}}none{{end}} {{range $k, $v := .keyed}}x{{else}}none{{end}}`, `{}`)
	if got != "none none" || len(warnings) > 0 {
		t.Errorf("Compute = %q, %v; want none none", got, warnings)
	}
}

func TestComputeRefusesAnUnboundedPrintf(t *testing.T) {
	if got, warnings := computeOne(t, "", `{{printf "%05d|%.2f|%s" 7 1.5 "x"}}`, `{}`); got != "00007|1.50|x" || len(warnings) > 0 {
		t.Errorf("a bounded printf: %q, %v", got, warnings)
	}
	for _, format := range []string{`%0999999999d`, `%.99999f`, `%*d`, `%[1]*d`} {
		quoted, _ := json.Marshal(format)
		_, warnings := computeOne(t, "", `{{printf `+string(quoted)+` 1 2}}`, `{}`)
		if len(warnings) != 1 || warnings[0].Code != WarningComputeFailed {
			t.Errorf("%s: warnings = %v, want compute_failed", format, warnings)
		}
	}
}

// A Block's Fields are those of the Block Type its _type names, at every
// depth inside it: a Fieldset of a Block Type is read against its children.
// A Block naming no Block Type has no Fields, so label refuses rather than
// guess another Block Type's Options (fieldkit#576).
func TestComputeReadsABlockAgainstItsBlockType(t *testing.T) {
	blocks := `{"field_type": "blocks", "config": {"name": "parts", "api_accessor": "parts", "required": false, "instructions": ""},
		"settings": {"allowed_blocks": [{"type": "ruling", "name": "Ruling", "fields": [
			{"field_type": "fieldset", "config": {"name": "meta", "api_accessor": "meta", "required": false, "instructions": ""}, "children": [
				{"field_type": "select", "config": {"name": "kind", "api_accessor": "kind", "required": false, "instructions": ""},
				 "settings": {"options": [{"key": "order", "label": "Beschluss"}]}, "system": false}], "system": false}]}]}, "system": false},`
	got, warnings := computeOne(t, blocks, `{{range .parts}}{{label .meta.kind}}{{end}}`,
		`{"parts": [{"_id": "b1", "_type": "ruling", "meta": {"kind": "order"}}]}`)
	if got != "Beschluss" || len(warnings) > 0 {
		t.Errorf("in a Block Type's Fieldset: %q, %v; want Beschluss", got, warnings)
	}
	got, warnings = computeOne(t, blocks, `{{range .parts}}{{label .kind}}{{end}}`,
		`{"parts": [{"_id": "b1", "_type": "unknown", "kind": "order"}]}`)
	if got != "" || len(warnings) != 1 || warnings[0].Code != WarningComputeFailed {
		t.Errorf("in a Block of no Block Type: %q, %v; want compute_failed", got, warnings)
	}
}
