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
