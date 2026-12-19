---
status: accepted
---

# Template Text (`computed_text`) is a computed Field, rendered in Go from a template in its settings

_Decided with the Operator on 2026-12-19 in the knkCS Planning Session that builds the platform part of knkboor/general#2645 (knkboor/general ADR 0075): every Content gets a name, and a name often composes several fields ("Gericht, Datum – Aktenzeichen"). blueprinthub ADR 0011 (the Label Field) and contenthub's ADR on the Display Name are its siblings. Departs from ADR-0018 for the template's rules (below)._

No Field Type has a value the server sets: `TypeCode.Value` only reports errors, and nothing in this module rewrites data except minting row ids for importers. A name composed of several fields would otherwise be typed by hand and drift from the fields it repeats.

## Decision

- **A new core Field Type, `computed_text`, called Template Text.** Its setting `template` holds a Go `text/template` source. Its value is a string: that template rendered over the Content's own data. It is not the publishing type `template_text`, whose *value* is a template source an author writes for generated content; that type stays as it is.
- **Top level only** (Position `root`). The template reads the whole data, nested fields included (`{{.schichtinfo.vom}}`), so `.` always means the root record. Deeper positions can be admitted later without breaking anything (ADR-0019, ADR-0024).
- **Helpers**, beside `text/template`'s built-ins: `plain` (a `rich_text`, `text` or `textarea` value as plain text, through knkeditor's `vocabulary.Text`), `label` (a choice field's Option Label), `date "<layout>"` (a `date` or `datetime` value formatted with a Go layout) and `join "<sep>"` (a list joined).
- **Go renders it: `(*Catalogue).Compute(resolved, data)`** returns the data with every `computed_text` set to its rendering, and warnings. A value a client or importer sent is overwritten. The Consumer calls it on every write that makes a Revision, before `ValidateValue`; a merge recomputes on the merged data rather than merging the value, so a `computed_text` never conflicts. TS renders nothing.
- **Missing values and failures never refuse a save.** An unset field renders as empty text and is false in `if`/`with`, never Go's `<no value>`. A render error (more than 100 ms for a field, more than 1,000 characters of output, `date` on a value that is no date) stores `""` and returns a warning naming the field and the reason.
- **Always read-only and hidden, by its type**, whatever `config` says: no form control in the form, read mode or table. Compare shows it like any Field, so a changed name shows with the data that changed it.
- **`ValidateSpec` refuses a template**, naming the Field and the position in the template, when:
  1. it does not parse, or calls a function other than the helpers and `text/template`'s built-ins;
  2. a path read at the root (outside a `with` or `range` body) or as `$.…` anywhere names no Field of the Spec, or passes through a list (blocks, repeater, table) other than by `range` or `join`; paths inside `with` and `range` bodies are not checked;
  3. a helper's argument is a checkable path to a Field of the wrong type;
  4. it reads a `computed_text`, its own or another, so no order among computations is needed.
- **The template's rules run in Go only.** TS checks only that `template` is a non-empty string. This departs from ADR-0018 (one definition, Go and TS) because no Go-template parser exists in TS, and porting the subset or bridging Go through WASM costs more than it buys: every Consumer that saves a Spec does so through a Go server, which refuses it and names the position. `template_text`'s template is likewise parsed only on a server.
- **Its settings editor is knkeditor's `TemplateFieldEditor`, in an opt-in subpath `@knkcs/fieldkit/template`**, as rich text is in `/rich-text` (ADR-0026): only Consumers that import it carry `@knkcms/knkeditor-extension-template-field` as a peer. On `{{` it offers the paths rule 2 admits, from the Spec around the Field, which `SettingsProps` gains as an optional `spec`. A template beyond its chip subset falls back to plain text. Without the subpath the core package shows a textarea.

## Considered Options

- **Name it `template_text` and rename the existing type.** Rejected: it breaks every generated_content Blueprint and core.
- **Reuse `template_text` with a mode.** Rejected: one id with two meanings of its value.
- **Each Consumer renders with its own `text/template`.** Rejected: the helpers and the empty-value semantics would drift, which ADR-0018 exists to prevent.
- **Refuse the save on a render error.** Rejected: one bad date would stop an import.
- **Each Consumer wires `TemplateFieldEditor` itself.** Rejected, as ADR-0026 rejected it for rich text.

## Consequences

- The Catalogue gains `computed_text` (`CATALOGUE_VERSION` moves); conformance fixtures under `conformance/unreleased/` cover the Spec rules, `Compute` and its warnings.
- `computed_text` has text (`Texts`): its rendered value, so Editor Search finds a Content by its name.
