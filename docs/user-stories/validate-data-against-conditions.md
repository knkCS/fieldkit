# Validate data against Conditions

As a Consumer, I want `validateValue`, `texts` and their Go counterparts to evaluate Conditions, so that stored data, search and the form give the same answer.

## Context

A Consumer validates stored data with TS's `validateValue` or Go's `ValidateValue`, and indexes it for Delivery Search with `texts`/`Texts` and the Content Graph with `edges`/`Edges`. Each of these evaluates a Field's Condition (ADR-0032). A Field whose Condition does not hold is treated as a `hidden` one: it is never `required`, and neither is anything inside it. A value it holds is still type-checked and kept. Its texts are dropped unless its own `search` is set, and its edges stay. The shared conformance fixtures under `conformance/unreleased/` hold TS and Go to the same answers.

## Acceptance Criteria

1. A `required` Field whose Condition does not hold and whose value is Unset gives no `required` error, in TS and in Go. While its Condition holds, the same data gives `required` at that Field.
2. A value present on a Field whose Condition does not hold is checked against its type, so a wrong type gives `invalid_type`. A well-typed one gives no error.
3. A Field inside a Field whose Condition does not hold is never `required`, at any depth.
4. `conformance/unreleased/validate-value/` holds fixtures for:
   - each operator;
   - chaining;
   - an Unset controlling value;
   - a list-valued controlling value;
   - a left-behind value.

   TS's and Go's conformance tests give the fixture's answer for each.
5. `texts` yields no text for a Field whose Condition does not hold, nor for anything inside it, unless that Field's own `search` is set. `edges` still yields its edges. Both hold in TS and Go, with fixtures under `conformance/unreleased/texts/` and `conformance/unreleased/edges/`.

## Evidence

Checked at commit `1ef63e48f61ec11a1c7a326a87260fd4a0c32426`. The TS half was checked with a probe script against `src/schema` and with Vitest. The Go module cannot build inside the verification sandbox, because its dependency `github.com/knkcms/knkeditor/go` is private. Go's half therefore rests on CI's `check` job (`npm run test` and `npm run verify:go`, which includes `go/conformance_test.go` and `go/condition_test.go`), which passed on this commit (job 148882774347).

- AC1: In the TS probe, `validateValue` gives `[]` for a required `x` with `eq kind a` when `{kind:"b"}`, and `[{path:"/x",code:"required"}]` when `{kind:"a"}`. Go: `TestValidateValueEvaluatesConditions`, and the fixtures `condition-operators.json` and `condition-unset.json`, in CI.
- AC2: In the TS probe, `{kind:"b", x:5}` gives `[{path:"/x",code:"invalid_type"}]` and `{kind:"b", x:"ok"}` gives `[]`. Fixtures `condition-left-behind-invalid.json` (`invalid_type`, `too_big`, also inside a row) and `condition-left-behind-valid.json` give the same answers in both runners.
- AC3: In the TS probe, a required `t` two Groups deep under a Group with `eq kind a` gives `[]` for `kind:"b"` and `required` at `/g/r1/h/r2/t` for `kind:"a"`. Vitest `src/schema/__tests__/validate-value-conditions.test.ts` passed.
- AC4: `conformance/unreleased/validate-value/` holds `condition-operators.json` (all five operators), `condition-chaining.json`, `condition-unset.json`, `condition-list-value.json`, `condition-left-behind-valid.json` and `condition-left-behind-invalid.json`, plus `condition-records.json`. `src/schema/__tests__/conformance.test.ts` passed locally. CI ran it together with `go/conformance_test.go`.
- AC5: In the TS probe, `texts` drops `/x` when its Condition does not hold, keeps `/y` (its own `search: A`) and yields `/x` once the Condition holds. `edges` still yields the `media` edge of a non-applying Field. The fixtures `conformance/unreleased/texts/conditions.json` and `conformance/unreleased/edges/conditions.json` are replayed by both runners. Go's `TestTextsDropANonApplyingFieldsTextUnlessItsSearchIsSet` passed in CI.

## Shaped by

- knkCS/agent-control-plane#1421: created
