package fieldkit

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

// The Go side of ADR-0032 the shared fixtures cannot hold: the reason param of
// invalid_condition, which the fixtures do not compare. Everything both
// languages answer alike is in conformance/unreleased/.

// conditional is a Field with a Condition on another Field of its record.
func conditional(f Field, field, operator, value string) Field {
	f.Config.Condition = &Condition{Field: field, Operator: operator}
	if value != "" {
		f.Config.Condition.Value = json.RawMessage(value)
	}
	return f
}

func choice(accessor string) Field {
	return valueField("select", accessor, `{"options":[{"key":"a","label":"A"},{"key":"b","label":"B"}]}`)
}

// conditionReasons are the invalid_condition errors as "path reason".
func conditionReasons(errs []Error) []string {
	var out []string
	for _, e := range errs {
		if e.Code == CodeInvalidCondition {
			out = append(out, e.Path+" "+e.Params["reason"].(string))
		}
	}
	slices.Sort(out)
	return out
}

func TestValidateSpecReportsEachConditionFaultWithItsReason(t *testing.T) {
	text := func(accessor string) Field { return valueField("text", accessor, "") }
	cases := []struct {
		name string
		spec Spec
		want []string
	}{
		{"names no sibling", Spec{choice("kind"), conditional(text("isbn"), "nope", "eq", `"a"`)}, []string{"/isbn/config/condition unknown_field"}},
		{"names no Field at all", Spec{choice("kind"), conditional(text("isbn"), "", "eq", `"a"`)}, []string{"/isbn/config/condition unknown_field"}},
		{"names a Marker", Spec{valueField("section", "tab", ""), conditional(text("isbn"), "tab", "exists", "")}, []string{"/isbn/config/condition not_a_value"}},
		{"names a container", Spec{valueField("group", "rows", ""), conditional(text("isbn"), "rows", "exists", "")}, []string{"/isbn/config/condition not_a_value"}},
		{"names rich text", Spec{valueField("rich_text", "body", ""), conditional(text("isbn"), "body", "exists", "")}, []string{"/isbn/config/condition not_a_value"}},
		{"names itself", Spec{conditional(text("isbn"), "isbn", "exists", "")}, []string{"/isbn/config/condition self"}},
		{"an unknown operator", Spec{choice("kind"), conditional(text("isbn"), "kind", "gt", `"a"`)}, []string{"/isbn/config/condition unknown_operator"}},
		{"no operator", Spec{choice("kind"), conditional(text("isbn"), "kind", "", `"a"`)}, []string{"/isbn/config/condition unknown_operator"}},
		{"eq with a list", Spec{choice("kind"), conditional(text("isbn"), "kind", "eq", `["a"]`)}, []string{"/isbn/config/condition invalid_value"}},
		{"neq with no value", Spec{choice("kind"), conditional(text("isbn"), "kind", "neq", "")}, []string{"/isbn/config/condition invalid_value"}},
		{"eq with an empty string", Spec{choice("kind"), conditional(text("isbn"), "kind", "eq", `""`)}, []string{"/isbn/config/condition invalid_value"}},
		{"in with an empty list", Spec{choice("kind"), conditional(text("isbn"), "kind", "in", `[]`)}, []string{"/isbn/config/condition invalid_value"}},
		{"in with a scalar", Spec{choice("kind"), conditional(text("isbn"), "kind", "in", `"a"`)}, []string{"/isbn/config/condition invalid_value"}},
		{"not_in with an object", Spec{choice("kind"), conditional(text("isbn"), "kind", "not_in", `["a",{"b":1}]`)}, []string{"/isbn/config/condition invalid_value"}},
		{"exists with a value", Spec{choice("kind"), conditional(text("isbn"), "kind", "exists", `true`)}, []string{"/isbn/config/condition invalid_value"}},
		{
			"a cycle",
			Spec{conditional(text("a"), "b", "exists", ""), conditional(text("b"), "c", "exists", ""), conditional(text("c"), "a", "exists", ""), conditional(text("d"), "a", "exists", "")},
			[]string{"/a/config/condition cycle", "/b/config/condition cycle", "/c/config/condition cycle"},
		},
		{
			"well-formed, across Tabs, with every operator",
			Spec{
				choice("kind"),
				valueField("section", "second", ""),
				conditional(text("a"), "kind", "eq", `"a"`),
				conditional(text("b"), "kind", "neq", `"a"`),
				conditional(text("c"), "kind", "in", `["a","b"]`),
				conditional(text("d"), "kind", "not_in", `[1,true]`),
				conditional(text("e"), "a", "exists", ""),
				conditional(text("f"), "kind", "exists", `null`),
			},
			nil,
		},
		{
			"an Unset Condition is none",
			Spec{conditional(text("a"), "", "", "")},
			nil,
		},
	}
	for _, c := range cases {
		got := conditionReasons(ValidateSpec(c.spec))
		if strings.Join(got, ",") != strings.Join(c.want, ",") {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
		// The same record nested in every other kind of record: a Group's
		// children, a Block Type's Fields and a Reference Spec, each reason at
		// TS's path there.
		fields := string(mustJSON(t, c.spec))
		group := valueField("group", "rows", "")
		group.Children = c.spec
		nested := Spec{
			group,
			valueField("blocks", "content", `{"allowed_blocks":[{"type":"part","name":"Part","fields":`+fields+`}]}`),
			valueField("reference", "related", `{"spec":`+fields+`}`),
		}
		var want []string
		for _, list := range []string{"/content/settings/allowed_blocks/0/fields", "/related/settings/spec", "/rows/children"} {
			for _, w := range c.want {
				want = append(want, list+w)
			}
		}
		got = conditionReasons(ValidateSpec(nested))
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("%s, nested: got %v, want %v", c.name, got, want)
		}
	}
}

func TestValidateSpecChecksConditionsInEveryRecord(t *testing.T) {
	spec, err := DecodeSpec([]byte(`[
		{"field_type": "group", "config": {"name": "g", "api_accessor": "rows"}, "children": [
			{"field_type": "text", "config": {"name": "t", "api_accessor": "note", "condition": {"field": "kind", "operator": "eq", "value": "a"}}}
		]},
		{"field_type": "select", "config": {"name": "k", "api_accessor": "kind"}},
		{"field_type": "blocks", "config": {"name": "b", "api_accessor": "content"}, "settings": {"allowed_blocks": [
			{"type": "quote", "name": "Quote", "fields": [
				{"field_type": "text", "config": {"name": "t", "api_accessor": "text", "condition": {"field": "text", "operator": "exists"}}}
			]}
		]}},
		{"field_type": "reference", "config": {"name": "r", "api_accessor": "related"}, "settings": {"spec": [
			{"field_type": "text", "config": {"name": "c", "api_accessor": "caption", "condition": {"field": "caption", "operator": "lt", "value": 1}}},
			{"field_type": "text", "config": {"name": "s", "api_accessor": "shown", "condition": {"field": "caption", "operator": "in", "value": 1}}}
		]}}
	]`))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"/content/settings/allowed_blocks/0/fields/text/config/condition self",
		"/related/settings/spec/caption/config/condition self",
		"/related/settings/spec/shown/config/condition invalid_value",
		"/rows/children/note/config/condition unknown_field",
	}
	got := conditionReasons(ValidateSpec(spec))
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestValidateValueEvaluatesConditions(t *testing.T) {
	required := func(f Field) Field { f.Config.Required = true; return f }
	isbn := func(operator, value string) Field {
		return required(conditional(valueField("text", "isbn", ""), "kind", operator, value))
	}
	cases := []struct {
		name string
		spec Spec
		data string
		want []string
	}{
		{"eq holds", Spec{choice("kind"), isbn("eq", `"a"`)}, `{"kind":"a"}`, []string{"/isbn required"}},
		{"eq does not hold", Spec{choice("kind"), isbn("eq", `"a"`)}, `{"kind":"b"}`, nil},
		{"eq against Unset", Spec{choice("kind"), isbn("eq", `"a"`)}, `{}`, nil},
		{"neq against Unset", Spec{choice("kind"), isbn("neq", `"a"`)}, `{}`, []string{"/isbn required"}},
		{"in against a list", Spec{valueField("checkboxes", "kind", ""), isbn("in", `["b","c"]`)}, `{"kind":["a","c"]}`, []string{"/isbn required"}},
		{"not_in against a list", Spec{valueField("checkboxes", "kind", ""), isbn("not_in", `["b","c"]`)}, `{"kind":["a","c"]}`, nil},
		{"not_in against Unset", Spec{choice("kind"), isbn("not_in", `["a"]`)}, `{}`, []string{"/isbn required"}},
		{"exists against Unset", Spec{choice("kind"), isbn("exists", "")}, `{}`, nil},
		{"numbers as numbers", Spec{valueField("number", "kind", ""), isbn("eq", `1.0`)}, `{"kind":1}`, []string{"/isbn required"}},
		{"a left-behind value is type-checked", Spec{choice("kind"), isbn("eq", `"a"`)}, `{"kind":"b","isbn":7}`, []string{"/isbn invalid_type"}},
		{"a left-behind value well-typed", Spec{choice("kind"), isbn("eq", `"a"`)}, `{"kind":"b","isbn":"x"}`, nil},
		{
			"chained through hidden",
			Spec{func() Field { f := choice("kind"); h := true; f.Config.Hidden = &h; return f }(), isbn("eq", `"a"`)},
			`{"kind":"a"}`, nil,
		},
		{
			"chained through a Condition",
			Spec{choice("mode"), conditional(choice("kind"), "mode", "eq", `"b"`), isbn("eq", `"a"`)},
			`{"mode":"a","kind":"a"}`, nil,
		},
		{
			"nothing inside a non-applying Field is required",
			Spec{choice("kind"), func() Field {
				g := conditional(valueField("group", "rows", ""), "kind", "eq", `"a"`)
				g.Children = []Field{required(valueField("text", "name", ""))}
				return g
			}()},
			`{"kind":"b","rows":[{"_id":"r1"}]}`, nil,
		},
	}
	for _, c := range cases {
		got := codesOf(ValidateValue(c.spec, json.RawMessage(c.data)))
		if strings.Join(got, ",") != strings.Join(c.want, ",") {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func TestValidateValueCapsBlocks(t *testing.T) {
	blocks := valueField("blocks", "content", `{"min_items":1,"max_items":2}`)
	cases := []struct {
		data string
		want []Error
	}{
		{`{"content":[{"_id":"a","_type":"x"},{"_id":"b","_type":"x"},{"_id":"c","_type":"x"}]}`, []Error{{Path: "/content", Code: CodeTooManyItems, Params: map[string]any{"maximum": 2.0}}}},
		{`{"content":[{"_id":"a","_type":"x"}]}`, nil},
	}
	for _, c := range cases {
		got := ValidateValue(Spec{blocks}, json.RawMessage(c.data))
		gotJSON, wantJSON := mustJSON(t, got), mustJSON(t, c.want)
		if string(gotJSON) != string(wantJSON) {
			t.Errorf("%s: got %s, want %s", c.data, gotJSON, wantJSON)
		}
	}
	// min_items 2 against one Block: Unset ([]) is never too_small, one Block is.
	short := valueField("blocks", "content", `{"min_items":2}`)
	got := ValidateValue(Spec{short}, json.RawMessage(`{"content":[{"_id":"a","_type":"x"}]}`))
	want := []Error{{Path: "/content", Code: CodeTooSmall, Params: map[string]any{"minimum": 2.0}}}
	if string(mustJSON(t, got)) != string(mustJSON(t, want)) {
		t.Errorf("min_items: got %v, want %v", got, want)
	}
}

func TestTextsDropANonApplyingFieldsTextUnlessItsSearchIsSet(t *testing.T) {
	weighed := conditional(valueField("text", "weighed", ""), "kind", "eq", `"a"`)
	weighed.Config.Search = SearchB
	spec := Spec{choice("kind"), conditional(valueField("text", "plain", ""), "kind", "eq", `"a"`), weighed}
	got, err := Texts(&ResolvedSpec{Fields: spec}, json.RawMessage(`{"kind":"b","plain":"x","weighed":"y"}`))
	if err != nil {
		t.Fatal(err)
	}
	want := []FieldText{{Path: "/kind", Weight: SearchD, Text: "B"}, {Path: "/weighed", Weight: SearchB, Text: "y"}}
	if string(mustJSON(t, got)) != string(mustJSON(t, want)) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// TestConditionHoldsReadsTheControllingValueCanonically holds Go to TS's
// answers for a controlling value no caller stripped, pinned in
// src/schema/__tests__/condition.test.ts ("an unstripped controlling value"):
// read as TS's canonicalValue reads it (ADR-0021). A list keeps its Unset
// items — [""] holds one element — while an object whose keys are all Unset is
// Unset itself. ValidateValue, Texts and Edges strip the data first, so this
// is conditionHolds' own guarantee, not one they could show.
func TestConditionHoldsReadsTheControllingValueCanonically(t *testing.T) {
	cases := []struct {
		value, operator, expected string
		want                      bool
	}{
		{`[""]`, "exists", "", true},
		{`[""]`, "in", `["a"]`, false},
		{`[""]`, "not_in", `["a"]`, true},
		{`["a",""]`, "exists", "", true},
		{`["a",""]`, "in", `["a"]`, true},
		{`["a",""]`, "not_in", `["a"]`, false},
		{`["b",""]`, "in", `["a"]`, false},
		{`["b",""]`, "not_in", `["a"]`, true},
		{`{"k":""}`, "exists", "", false},
		{`{"k":""}`, "neq", `"a"`, true},
		{`{"k":[null]}`, "exists", "", true},
		{`{"k":{"j":null}}`, "exists", "", false},
	}
	for _, c := range cases {
		t.Run(c.value+" "+c.operator+" "+c.expected, func(t *testing.T) {
			var value any
			if err := json.Unmarshal([]byte(c.value), &value); err != nil {
				t.Fatal(err)
			}
			target := conditional(valueField("text", "detail", ""), "kind", c.operator, c.expected)
			fields := []Field{choice("kind"), target}
			if got := conditionHolds(target, map[string]any{"kind": value}, fields); got != c.want {
				t.Errorf("conditionHolds = %v, want %v", got, c.want)
			}
		})
	}
}
