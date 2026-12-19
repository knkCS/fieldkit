# Write a Template Text

As an author of Blueprints, I want to compose a field's value from other fields with a Go template, so that a name built from several fields needs no field typed by hand.

## Context

A Template Text is the core Field Type `computed_text`. Its one setting, `template`, is a Go `text/template` source. Go's `Compute` renders it over the Content's own data whenever a Consumer saves, so no one types its value in (ADR-0034). Only Go's `ValidateSpec` checks the template's rules, because TS has no Go-template parser. Each fault is an `invalid_template` at `<the Field's path>/settings/template`, with a `reason` param and the template's `line` and `column`. TS's `validateSpec` checks only that `template` is a non-empty string. The form, read mode and table never show the Field. The opt-in subpath `@knkcs/fieldkit/template` puts knkeditor's template field editor into the Field's settings. Without that subpath, the settings show a text area.

## Acceptance Criteria

1. fieldkit's Catalogue lists a Field Type `computed_text` whose only setting is `template`, a string, available at the `root` Position only.
2. `ValidateSpec` refuses a `computed_text` Field below the top level of a Spec, naming its path.
3. `ValidateSpec` refuses a `computed_text` whose template does not parse, naming the Field and the template's line and column.
4. `ValidateSpec` refuses a template that calls a function other than `plain`, `label`, `date`, `join` and `text/template`'s built-ins.
5. `ValidateSpec` refuses a template whose path read at the root or as `$.…` names no Field of the Spec, naming the path; a path inside a `with` or `range` body is not refused.
6. `ValidateSpec` refuses a template whose path passes through a list Field (blocks, repeater, table) other than by `range` or `join`.
7. `ValidateSpec` refuses `plain` on a Field that is not `rich_text`, `text` or `textarea`, `label` on a Field without Options, `date` on a Field that is not `date` or `datetime`, and `join` on a Field that is not a list, when the argument is a path.
8. `ValidateSpec` refuses a template that reads a `computed_text` Field, its own or another.
9. Rules 2 to 8 hold for the Go `ValidateSpec`; TS `validateSpec` refuses only an empty or non-string `template`.
10. The rendered form, read mode and table show no control, value or column for a `computed_text` Field, whatever its `config.hidden` and `config.read_only` say.
11. With `@knkcs/fieldkit/template` imported, the settings of a `computed_text` Field show knkeditor's template field editor, and typing `{{` offers the Spec's top-level Field paths and paths through single-record containers, without any `computed_text` Field.
12. A template outside the editor's placeholder subset (one using `with`, `if` or a pipe) is shown and kept as plain text, unchanged on save.
13. Without the `/template` subpath, the settings of a `computed_text` Field show a plain text area.

## Evidence

Checked at commit `b4a58580c613269dbbcf7a19b42343a7ad930533`. The TS half ran locally: `npx vitest run --testTimeout=60000 --retry=1` over the files named below passed, with 7 files and 197 tests passing. The Go module cannot build in the verification sandbox, because it cannot fetch `github.com/knkcms/knkeditor/go`. So the Go half rests on CI's `check` job, which passed on this commit (job 155817154934). That job runs `npm run test` and `npm run verify:go`, which includes `go test` with the conformance runner.

- AC1: `go/catalogue.json` holds `{"id":"computed_text","since":"0.18.0","settings_schema":{"type":"object","properties":{"template":{"type":"string","minLength":1}},"required":["template"],"additionalProperties":false},"positions":["root"],…}`. Go's `TestComputedTypesAreInTheCatalogueAtTheRootOnly` passed in CI. TS's `computed-text.test.ts` ("is a built-in type at the root only") passed locally.
- AC2: Fixture `validate-spec/computed-text.json` expects `invalid_position` at `/authors/children/in_group`, `/info/children/in_fieldset`, `/rows/children/in_row`, `/content/settings/allowed_blocks/0/fields/in_block` and `/related/settings/spec/in_reference`. It passed in both runners: `conformance.test.ts` locally, and `go/conformance_test.go` in CI.
- AC3: Fixture `computed-text-template-syntax.json` (Go) expects `invalid_template` at each Field's `/…/settings/template`. Go's `TestValidateSpecReportsEachTemplateFaultWithItsReasonAndPosition` passed in CI. It checks reason and position, for example `"ab\n  {{.court"` → `syntax 2:3` and `"{{if .court}}x"` → `syntax 1:15`.
- AC4: Fixture `computed-text-template-unknown-function.json` refuses `upper`, `lower` in a pipe, and the internal `_fieldkit_text`. It accepts `and`, `eq`, `not`, `printf`, `len`, `index` and `print`. The Go unit test case "an unknown function" gives `unknown_function 1:14`, and `TestValidateSpecNamesWhatATemplateFaultIsAbout` names `function: upper`. Both passed in CI.
- AC5: Fixture `computed-text-template-unknown-field.json` refuses `.nope`, `.info.nope`, `.court.x`, `with .nope`, `$.nope` inside a `with`, and `.nope` in an `if` body. It accepts `{{with .info}}{{.nope}}{{end}}{{range .authors}}{{.nope}}{{end}}`. The Go unit test names the path (`field: .info.nope`, `$.other`) and its position (`unknown_field 2:3`). Both passed in CI.
- AC6: Fixture `computed-text-template-through-list.json` refuses `.authors.name` (Group rows), `.content.quote` (Blocks), `.aliases.x` (a list), `$.authors.name`, and `join ", " .authors.name`. It accepts `range .authors` and `join ", " .aliases`. Go's rules treat a Virtual Table's rows the same way (`rowLists` in `go/template_rules.go`). The fixture passed in CI.
- AC7: Fixture `computed-text-template-wrong-type.json` refuses `plain .decided`, `.year | plain`, `label .court`, `date "2006" .court`, `.court | join ", "`, `join ", " .authors` (Group rows), and `date` on a text in a range row. It accepts `plain` on `rich_text`, `text` and `textarea`, `label` on `select` and `checkboxes`, `date` on `date`, and `join` on a list. The Catalogue has no separate `datetime` type: a date-time is a `date` value with a time, which `date` reads. The fixture passed in CI.
- AC8: Fixture `computed-text-template-reads-computed.json` refuses `{{.first}}` (another Template Text), `{{with .itself}}` (its own), and `{{$.first}}` inside a range. The Go unit test gives `reads_computed 1:3` and `1:8`. Both passed in CI.
- AC9: The six `computed-text-template-*` fault fixtures mark `validateSpec` `goOnly`. They passed in Go in CI. TS's `computed-text.test.ts` ("computed_text's template rules are Go's") passed locally and shows that TS's `validateSpec` accepts every one of them. Fixture `computed-text.json` passed in both runners: an absent, empty or numeric `template` is `invalid_setting`.
- AC10: `src/renderer/spec-form/__tests__/spec-form-computed-text.test.tsx` passed locally. It uses a `computed_text` with `hidden: false, read_only: false, required: true`. The form shows no label or control and the field search does not offer it. The form still submits. Read mode shows neither its label nor its value (`BayVBl 2026/14`). The table's columns are `["journal", "issue", "notes"]`.
- AC11: `src/template/__tests__/template-text-settings.test.tsx` passed locally. With `knkTemplateTextPlugin`, the config panel mounts knkeditor's editor and shows `{{ .title }}` as a chip. Typing `{{` lists exactly `.title`, `.issued` and `.meta.author` (a Fieldset's child). The other `computed_text` and the Group's rows are not offered. `template-roots.test.ts` passed too.
- AC12: The same test file's "keeps a template beyond the chip subset as plain text, unchanged" passed. `{{with .title}}{{.}}{{end}} – {{.issued | printf "%v"}}` shows as that text, the settings stay equal to it, and an edit writes it back verbatim.
- AC13: `src/editor/__tests__/computed-text-settings.test.tsx` passed locally. The core plugin's settings component is `ComputedTextSettingsEditor`, a `TEXTAREA` labelled "Template" that edits the template verbatim, multi-line included.

## Shaped by

- knkCS/blueprinthub#312: created
