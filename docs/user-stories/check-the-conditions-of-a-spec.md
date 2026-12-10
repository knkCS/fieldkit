# Check the Conditions of a Spec

As a Consumer or a generator of Specs, I want `validateSpec` and Go's settings validation to report a malformed Condition, so that no Spec carries a Condition that can never read its Field.

## Context

TS's `validateSpec` and Go's `ValidateSpec` check every Condition in its own record: the root, a Group's or Virtual Table's children, a Block Type's Fields, a Fieldset's or Reference Spec's Fields. A fault is reported with one error code, `invalid_condition`, at `<the Field's path>/config/condition`, and its `reason` param says which fault it is. Markers are no boundary: Fields on different Tabs of one record are siblings (ADR-0032).

## Acceptance Criteria

1. A malformed Condition is reported as `invalid_condition` at `<the Field's path>/config/condition`. Its `reason` param says which fault it is:
   - `unknown_field`: it names no sibling Accessor;
   - `not_a_value`: it names a Marker or a container (`group`, `virtual_table`, `blocks`, `fieldset`, `reference`, `rich_text`);
   - `self`: it names its own Field;
   - `unknown_operator`: its operator is none of `eq`, `neq`, `in`, `not_in` and `exists`;
   - `invalid_value`: its value does not fit the operator. `in` and `not_in` need a non-empty list of scalars, `eq` and `neq` need a scalar (a string, a number or a boolean), and `exists` takes none;
   - `cycle`: it closes a cycle of Conditions.
2. A Condition naming a sibling on another Tab of the same record is valid.
3. `conformance/unreleased/validate-spec/` holds a fixture for each reason and one for a valid cross-Tab Condition. TS's and Go's conformance tests give the fixture's answer for each.

## Evidence

Checked at commit `1ef63e48f61ec11a1c7a326a87260fd4a0c32426`. The TS half was checked with a probe script calling `validateSpec` and with Vitest. Go's half rests on CI's `check` job, which passed on this commit (job 148882774347), because the Go module cannot build inside the verification sandbox.

- AC1: The TS probe printed `invalid_condition` at `/x/config/condition` with `params.reason` set to `unknown_field` (names `nope`), `not_a_value` (names a `group`, and a `rich_text`), `self`, `unknown_operator` (`gt`), `invalid_value` (`in []`, `eq ["a"]`, `exists` with a value), and `cycle` (both Fields of an `x`↔`y` cycle). `src/schema/__tests__/validate-spec-conditions.test.ts` passed. Go's `TestValidateSpecReportsEachConditionFaultWithItsReason` and `TestValidateSpecChecksConditionsInEveryRecord` passed in CI.
- AC2: In the TS probe, a Field on Tab "two" with a Condition on `kind`, which sits on Tab "one", gives `[]`. Fixture `condition-valid.json` (every operator, across Tabs) expects no error.
- AC3: `conformance/unreleased/validate-spec/` holds `condition-unknown-field.json`, `condition-not-a-value.json`, `condition-self.json`, `condition-unknown-operator.json`, `condition-invalid-value.json`, `condition-cycle.json` and `condition-valid.json`. Each fault is checked at the root, in a Group's children and in a Block Type's Fields. `src/schema/__tests__/conformance.test.ts` passed locally. CI ran it together with `go/conformance_test.go`.

## Shaped by

- knkCS/agent-control-plane#1421: created
