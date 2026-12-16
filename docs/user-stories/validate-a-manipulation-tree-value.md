# Validate a Manipulation Tree value

As a service, I want the Manipulation Tree's grown contract checked identically in TS and Go, so that all services agree.

## Context

A Manipulation Tree node carries an Intent, and since ADR-0033 it may also carry four optional keys: `mode` (on `exclude` and `replace`), `covers` (on `replace`), `origin` (`toc` or `manual`) and `moved` (`true`). TS (`validateValue`, `edges`) and Go (the publishing package's `TypeCode`: value rule, edges, Compare and Merge) check them alike. Shared conformance fixtures with `"packages": ["publishing"]` bind the two. The data contract only grows (ADR-0019).

## Acceptance Criteria

1. A node with `mode` on an `include` or `annotate`, or a `mode` outside the three values, is refused as `invalid_value` at `mode`, in TS and Go alike.
2. A `childrenOnly` `exclude` or `replace` node may hold `values` following its Reference Spec; any other `exclude` or `replace` holding values is refused.
3. `covers` is refused unless on a `replace`, each entry names an `exclude` node after it in reading order with no visible node between, and no node is covered twice.
4. `origin` other than `toc` or `manual`, and `moved` other than `true`, are refused.
5. A `childrenOnly` node yields an `include` edge for its own Content.
6. Compare and Merge treat `mode`, `covers`, `origin` and `moved` as fields of a node.
7. Every value valid before this Spec stays valid, and the publishing Catalogue passes the compatibility check.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. The TS half ran locally from a scratch copy of that commit: `src/schema/__tests__/conformance.test.ts` replays the fixtures below. The Go half could not run in the sandbox, because the Go module's one external dependency, `github.com/knkcms/knkeditor/go`, cannot be fetched there. It rests on CI's `check` job on the same commit (job 152937365274), which ran `npm run verify:go` (gofmt, vet, `go test` with the Go conformance runner, fuzz) and passed.

- AC1: `conformance/unreleased/validate-value/publishing-manipulation-tree-modes-invalid.json` expects `invalid_value` at `/title/m1/mode`, `m2`, `m3` and `m5` (a mode on an include or annotate, or an unknown mode), and `invalid_type` for a mode that is no string. It passed in the TS replay and in Go in CI.
- AC2: `conformance/unreleased/validate-value/publishing-manipulation-tree-modes-valid.json` (a `childrenOnly` exclude or replace with `values` following its target's Reference Spec) expects `[]`. `modes-invalid` expects `invalid_value` at `/title/v1/values`, `v2` and `v4` (values on a non-`childrenOnly` exclude or replace) and `invalid_type` at `/title/v3/values/page`. Both passed in TS and Go. `src/publishing/__tests__/manipulation-tree.test.tsx` "counts a childrenOnly node as included: its values checked, its edge an include" passed.
- AC3: `conformance/unreleased/validate-value/publishing-manipulation-tree-covers-invalid.json` refuses `covers` as `invalid_value` in these cases: on an exclude or include; naming an unknown node, a non-exclude, an annotate, the replace itself or a node before it; with a visible node between (an include, a kept child, an `itemOnly` or `childrenOnly` node, a parent); out of order; repeated; and a node covered by a second replace (`/twice/r2/covers`). `covers-valid.json`, including a run across a parent's end, expects `[]`. Both passed in TS and Go.
- AC4: `modes-invalid` expects `invalid_value` at `/title/o1/origin` (and `invalid_type` at `o2`), and `invalid_value` at `/title/o3/moved` and `/title/o4/moved`. It passed in TS and Go.
- AC5: `conformance/unreleased/edges/publishing-manipulation-tree-modes.json` expects an `include` edge at `/title/law/children/x1` (a `childrenOnly` exclude) and at `/title/law/children/r1` (a `childrenOnly` replace, its `with` an include too). It passed in TS and Go.
- AC6: `conformance/unreleased/compare/publishing-manipulation-tree-modes.json` reports `fields.mode`, `fields.covers` and `fields.origin` as changed and `fields.moved` as removed, per node. `conformance/unreleased/merge/publishing-manipulation-tree-modes.json` merges `mode`, `origin`, `moved` and `covers` per node and reports the conflicts `x1/intent` and `r2/covers`. Compare and Merge are Go-only (the TS runner skips them), and both passed in Go in CI.
- AC7: The pre-Spec fixtures (`conformance/unreleased/validate-value/publishing-manipulation-tree-valid.json`, `-invalid.json`, and `edges/`, `compare/`, `merge/publishing-manipulation-tree.json`) are byte-identical to the commit before the Spec's work (`git diff c98a69d HEAD` is empty for them), and they still pass in TS and Go. `npm run catalogue:check` reports `go/publishing/catalogue.json is up to date`. `npm run catalogue:compat` passes ("no released Catalogue yet … nothing to stay compatible with"), and it passed in CI's `check` job as well.

## Shaped by

- knkCS/fieldkit#482: created
