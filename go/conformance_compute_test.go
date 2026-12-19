package fieldkit

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// The conformance runner's compute operation (conformance/README.md): a
// Template Text's rendering, which only Go does (ADR-0034); the TS runner
// recognises it and runs nothing.

type computeExpectation struct {
	// Data is the data Compute returns, compared as JSON.
	Data json.RawMessage `json:"data"`
	// Warnings are the Warnings it returns, {path, code}, in any order.
	Warnings []computeWarning `json:"warnings"`
}

type computeWarning struct {
	Path string `json:"path"`
	Code string `json:"code"`
}

// runCompute resolves the fixture's Spec, computes its data, and compares
// the data and the Warnings with the expected ones.
func runCompute(t *testing.T, fx fixture, raw json.RawMessage) {
	t.Helper()
	var want computeExpectation
	if err := decodeStrict(raw, &want); err != nil {
		t.Fatalf("malformed compute expectation: %v", err)
	}
	resolved, err := resolveFixture(t, fx)
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	data, warnings := fx.catalogue.Compute(resolved, fx.Data)
	var got, expected any
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("Compute returned no JSON: %v\n%s", err, data)
	}
	if err := json.Unmarshal(want.Data, &expected); err != nil {
		t.Fatalf("malformed compute data: %v", err)
	}
	if !reflect.DeepEqual(got, expected) {
		t.Errorf("compute data\n got: %s\nwant: %s", data, want.Data)
	}
	gotWarnings := []computeWarning{}
	for _, w := range warnings {
		if w.Message == "" {
			t.Errorf("warning at %q has no message", w.Path)
		}
		gotWarnings = append(gotWarnings, computeWarning{Path: w.Path, Code: w.Code})
	}
	wantWarnings := slices.Clone(want.Warnings)
	if wantWarnings == nil {
		wantWarnings = []computeWarning{}
	}
	byPath := func(a, b computeWarning) int {
		if c := strings.Compare(a.Path, b.Path); c != 0 {
			return c
		}
		return strings.Compare(a.Code, b.Code)
	}
	slices.SortFunc(gotWarnings, byPath)
	slices.SortFunc(wantWarnings, byPath)
	if !slices.Equal(gotWarnings, wantWarnings) {
		t.Errorf("compute warnings\n got: %v\nwant: %v", gotWarnings, wantWarnings)
	}
}
