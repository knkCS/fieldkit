# Compute a Template Text

As a developer of a fieldkit Consumer, I want one Go function that renders every Template Text of a Content's data, so that every Consumer computes the same value.

## Context

A Consumer calls fieldkit Go's `Compute(resolved, data)` before it validates and stores a Content's data. `Compute` renders every top-level `computed_text` (Template Text) from its Go template over the data, using the helpers `plain`, `label`, `date` and `join` (ADR-0034). TS renders nothing. A rendering that fails never fails the save: the Field is left Unset, and Unset is stored as absent, the same state as `""` (ADR-0021). `Compute` also returns a Warning for that Field. `Texts` and Compare read the stored rendering like any other Field's value.

## Acceptance Criteria

1. `Compute(resolved, data)` returns the data with every `computed_text` Field set to its template rendered over the data, replacing any value the data held.
2. An unset or empty Field renders as empty text, never as `<no value>`, and is false in `if` and `with`: `{{.a}}{{with .b}}: {{.}}{{end}}` renders `A` when `b` is unset and `A: B` when it is set.
3. `plain` renders a rich-text document as its plain text, blocks separated by a space; `label` renders a choice's Option Label; `date "02.01.2006"` renders a date as `02.01.2006`; `join ", "` joins a list with `, `.
4. A render that takes longer than 100 ms for one Field, produces more than 1,000 characters, or fails (such as `date` on a value that is no date) leaves that Field `""` and returns a warning naming the Field's path and the reason; `Compute` never fails on it.
5. `Texts` yields a `computed_text` Field's value as its text.
6. Compare reports a changed `computed_text` value like any other changed Field.

## Evidence

Checked at commit `b4a58580c613269dbbcf7a19b42343a7ad930533`. The Go module cannot build in the verification sandbox, because it cannot fetch `github.com/knkcms/knkeditor/go`. Every criterion rests on CI's `check` job, which passed on this commit (job 155817154934). That job runs `npm run verify:go`: `go test`, with the conformance fixtures under `conformance/unreleased/` replayed by `go/conformance_compute_test.go` and `go/conformance_test.go`.

- AC1: Fixture `compute/overwrite.json` passed in CI. Data `{"journal":"BayVBl","title":"typed by hand",…}` with `{{.journal}} 2026/14` gives `"title":"BayVBl 2026/14"`. Go's `TestComputeKeepsOtherValuesAsStoredAndDoesNotEscapeHTML` passed in CI too: a sent `"title":"sent"` becomes `"x & <b>"`, and other values are kept as stored.
- AC2: Fixture `compute/unset.json` passed in CI. Data `{"a":"A","d":"D","b":null}` gives `{{.a}}{{with .b}}: {{.}}{{end}}` → `"A"` and `{{.a}}{{with .d}}: {{.}}{{end}}` → `"A: D"`. It also gives `if .tags` → `untagged`, a Fieldset's unset children → `[|]`, a Group row's missing `name` → `<>`, and the helpers on Unset → `[]`. No `<no value>` appears anywhere.
- AC3: Fixture `compute/helpers.json` passed in CI. A rich-text document of two text blocks with `plain` gives `Eins. Zwei.`. `label .court` gives `BVerfG`, and `label` over a list piped into `join " / "` gives `BVerfG / BGH`. `date "02.01.2006"` on `2026-01-02` gives `02.01.2026`, and on a date-time with `"02.01.2006 15:04"` gives `04.03.2026 05:06`. `join ", "` gives `Grundrecht, Eilantrag`.
- AC4: Fixture `compute/failures.json` passed in CI. Every other Field renders (`"ok":"kein Datum"`). Each failing Field is absent from the data, which is Unset and the same state as `""` (ADR-0021, CONTEXT.md "Unset"); its sent value is removed. The Warnings are `compute_failed` at `/unparsable`, `/unknown_function`, `/not_a_date`, `/no_options` and `/not_a_list`, `compute_too_long` at `/too_long`, and `compute_timeout` at `/too_slow`. Go's `TestComputeWarningsSayWhy` (the message names `kein Datum`) and `TestComputeStopsARenderingPastItsTime` (`compute_timeout` at `/slow`, the goroutine stopped) passed in CI. `Compute` returns no error.
- AC5: Fixture `texts/computed-text.json` passed in CI. It yields `{"path":"/title","weight":"D","text":"BayVBl 2026/14"}` and `{"path":"/heading","weight":"A",…}`. TS's `computed-text.test.ts` ("yields its rendering as its text") passed locally.
- AC6: Fixture `compare/computed-text.json` passed in CI. Revisions with `title` `BayVBl 2026/13` → `BayVBl 2026/14` give `title: {equal: false}`, the same as the changed `text` `issue`. The unchanged `subtitle` is `{equal: true}`.

## Shaped by

- knkCS/blueprinthub#312: created
