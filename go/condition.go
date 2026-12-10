package fieldkit

import (
	"bytes"
	"encoding/json"
)

// A Field's config.condition, evaluated and checked (ADR-0032): whether a
// Field applies, read from one sibling's value in the same record, and what
// makes a Condition malformed. TS's src/schema/condition.ts and
// checkConditions in validate-spec.ts give the same answers (ADR-0018).

// conditionOperators are the five operators a Condition may name.
var conditionOperators = map[string]bool{"eq": true, "neq": true, "in": true, "not_in": true, "exists": true} //nolint:gochecknoglobals

// conditionContainerTypes are the value-holding types a Condition may still
// not read: their value is no scalar to compare. ADR-0032's six words, as TS's
// CONDITION_CONTAINER_TYPES lists them — named, not derived, so that a
// Catalogue section's container is no exception either side.
var conditionContainerTypes = map[string]bool{ //nolint:gochecknoglobals
	"group": true, "virtual_table": true, "blocks": true, "fieldset": true, "reference": true, "rich_text": true,
}

// The reasons invalid_condition's reason param names (ADR-0032).
const (
	conditionUnknownField    = "unknown_field"
	conditionNotAValue       = "not_a_value"
	conditionSelf            = "self"
	conditionUnknownOperator = "unknown_operator"
	conditionInvalidValue    = "invalid_value"
	conditionCycle           = "cycle"
)

// controlsCondition reports whether a Condition may read a Field's value:
// neither a Marker nor a container.
func controlsCondition(f Field) bool {
	return !markerTypes[f.FieldType] && !conditionContainerTypes[f.FieldType]
}

// condition is a Field's Condition read canonically (ADR-0021): value is its
// canonical value, nil when Unset. ok is false for no Condition — absent, or
// one whose keys are all Unset, as TS reads {} as none.
type condition struct {
	field, operator string
	value           any
}

func conditionOf(f Field) (condition, bool) {
	c := f.Config.Condition
	if c == nil {
		return condition{}, false
	}
	value := canonicalRaw(c.Value)
	if c.Field == "" && c.Operator == "" && value == nil {
		return condition{}, false
	}
	return condition{field: c.Field, operator: c.Operator, value: value}, true
}

// canonicalRaw decodes a raw JSON value as JS reads it, Unset stripped; nil
// when Unset or not JSON.
func canonicalRaw(raw json.RawMessage) any {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var value any
	if err := dec.Decode(&value); err != nil || dec.More() {
		return nil
	}
	return canonicalValue(toFloats(value))
}

// canonicalValue is a decoded value in canonical form (ADR-0021), as TS's
// canonicalValue makes it: every Unset object key stripped at every depth, and
// nil when the value is Unset as a whole. A list keeps its items, Unset or
// not: [""] holds one element, and is not [].
func canonicalValue(value any) any {
	value = stripUnset(value)
	if isUnset(value) {
		return nil
	}
	return value
}

// siblingNamed is the first Field of fields whose Accessor is accessor; nil
// for "", which names no Field.
func siblingNamed(fields []Field, accessor string) *Field {
	if accessor == "" {
		return nil
	}
	for i := range fields {
		if fields[i].Config.APIAccessor == accessor {
			return &fields[i]
		}
	}
	return nil
}

// conditionHolds reports whether a Field applies by its Condition: true
// without one, else whether its operator holds against the controlling
// sibling's value in record — read in canonical form (canonicalValue), as TS
// reads it, so an absent or Unset value is nil and an unstripped one gives the
// answer its stripped form does — and whether that sibling applies itself.
// A controlling Field that is hidden, or whose own Condition does not hold,
// makes this one not apply either: Conditions chain.
// fields are the record's Fields, Markers and all: a Tab is no boundary. The
// Field's own hidden is not read.
//
// What ValidateSpec refuses is answered without failing, as TS does: a
// controlling Field that is no sibling or holds no scalar reads as Unset, an
// unknown operator holds, and a cycle stops where it closes.
func conditionHolds(f Field, record map[string]any, fields []Field) bool {
	// By identity, not Accessor: a repeated Accessor is no cycle. The Field
	// itself is not marked: a cycle back to it goes round once more, reading
	// the same operators again, and stops at the first Field it revisits.
	var visiting map[*Field]bool
	current := f
	for {
		cond, ok := conditionOf(current)
		if !ok {
			return true
		}
		controller := siblingNamed(fields, cond.field)
		var value any
		if controller != nil && controlsCondition(*controller) {
			// ValidateValue and the walk hand over stripped records, but this
			// answer is not to depend on it: TS canonicalises here too.
			value = canonicalValue(record[controller.Config.APIAccessor])
		}
		if !operatorHolds(cond.operator, value, cond.value) {
			return false
		}
		if controller == nil {
			return true
		}
		if isHidden(*controller) {
			return false
		}
		// The cycle closes: every operator on it has been read.
		if visiting[controller] {
			return true
		}
		if visiting == nil {
			visiting = map[*Field]bool{}
		}
		visiting[controller] = true
		current = *controller
	}
}

// operatorHolds is ADR-0032's table. value is the controlling value,
// canonical: Unset is nil. An unknown operator holds — it is ignored.
func operatorHolds(operator string, value, expected any) bool {
	switch operator {
	case "eq":
		return scalarEqual(value, expected)
	case "neq":
		return !scalarEqual(value, expected)
	case "in":
		return inList(value, expected)
	case "not_in":
		return !inList(value, expected)
	case "exists":
		return !isUnset(value)
	}
	return true
}

// inList: the controlling value is one of expected's items — or, for a
// list-valued controlling Field (checkboxes, list), one of its items is.
func inList(value, expected any) bool {
	list, ok := expected.([]any)
	if !ok {
		return false
	}
	items, ok := value.([]any)
	if !ok {
		items = []any{value}
	}
	for _, item := range items {
		for _, e := range list {
			if scalarEqual(item, e) {
				return true
			}
		}
	}
	return false
}

// scalarEqual is JS's === between a scalar and anything: numbers as float64.
func scalarEqual(a, b any) bool {
	if !isScalar(a) {
		return false
	}
	return a == b
}

// isScalar reports a string, a number or a boolean: what a Condition compares.
func isScalar(value any) bool {
	switch value.(type) {
	case string, float64, bool:
		return true
	}
	return false
}

// conditionErrors checks every Condition of one record's Fields — a Spec, a
// Field's children, a Block Type's Fields, a Reference Spec — against its
// siblings: CodeInvalidCondition at the Field's config/condition, the first
// fault found as its reason param, one error per Condition. Only a Condition
// with no other fault can close a cycle, and every Field on it is reported.
// list is the path of the list itself.
func conditionErrors(fields []Field, list string) []Error {
	byAccessor := map[string]int{}
	for i, f := range fields {
		if _, seen := byAccessor[f.Config.APIAccessor]; !seen {
			byAccessor[f.Config.APIAccessor] = i
		}
	}
	faults := map[int]string{}
	// The Field each well-formed Condition reads, by index, for the cycle.
	reads := map[int]int{}
	for i, f := range fields {
		cond, ok := conditionOf(f)
		if !ok {
			continue
		}
		if fault := conditionFault(f, cond, fields, byAccessor); fault != "" {
			faults[i] = fault
		} else {
			reads[i] = byAccessor[cond.field]
		}
	}
	for i := range reads {
		if closesCycle(i, reads) {
			faults[i] = conditionCycle
		}
	}
	var errs []Error
	for i, f := range fields {
		if reason, ok := faults[i]; ok {
			errs = append(errs, Error{
				Path:   joinPath(list, f.Config.APIAccessor, "config", "condition"),
				Code:   CodeInvalidCondition,
				Params: map[string]any{"reason": reason},
			})
		}
	}
	return errs
}

func conditionFault(f Field, cond condition, fields []Field, byAccessor map[string]int) string {
	if cond.field != "" && cond.field == f.Config.APIAccessor {
		return conditionSelf
	}
	at, ok := byAccessor[cond.field]
	if cond.field == "" || !ok {
		return conditionUnknownField
	}
	if !controlsCondition(fields[at]) {
		return conditionNotAValue
	}
	if !conditionOperators[cond.operator] {
		return conditionUnknownOperator
	}
	var fits bool
	switch cond.operator {
	case "exists":
		fits = cond.value == nil
	case "in", "not_in":
		list, ok := cond.value.([]any)
		fits = ok && len(list) > 0
		for _, item := range list {
			fits = fits && isScalar(item)
		}
	default:
		fits = isScalar(cond.value)
	}
	if !fits {
		return conditionInvalidValue
	}
	return ""
}

// closesCycle reports whether following reads from field comes back to it.
func closesCycle(field int, reads map[int]int) bool {
	seen := map[int]bool{}
	for at, ok := reads[field]; ok; at, ok = reads[at] {
		if at == field {
			return true
		}
		if seen[at] {
			return false
		}
		seen[at] = true
	}
	return false
}
