# Migrating to 0.18

The migration section of the 0.18 release notes. 0.18 ships first as
`0.18.0-rc.N` release candidates; 0.18.0 itself, which freezes the data
contract, comes with blueprinthub's first real Blueprint Release (ADR-0024,
#223 D1). taskhub and mediahub stay on 0.17.x until then.

Each item names the ticket that made the change; the notes were collected on
the release ticket, #223. The per-type mappings for core's publishing types
are in [`knkcms-core-parity.md`](knkcms-core-parity.md), "Migrating core's
publishing types (0.18.0)", and are summarised here, not repeated.

Items still being built for 0.18 are marked **(open: #N)** — the decision is
taken, the code has not landed.

## Spec changes

Settings are strict (ADR-0018): a key a type does not declare is
`unknown_setting`, so each rename or removal below is a Spec migration.

- **`rich_text`:** `editor_spec` is `unknown_setting`; it becomes `text_type`,
  a Text Type Release Pin (#216). Rename the key and point it at a Text Type
  Release. See also [Deprecations](#deprecations).
- **`reference`:** `blueprints: ["x"]` becomes `[{blueprint: "x"}]`, the
  `attributes` setting becomes `spec`, and `pin_mode: "version"` is removed —
  migrate it to `none` or `release`. Reference settings are strict (#215).
- **`virtual_table`:** `always_latest` is removed; a Pin always names a fixed
  Release (ADR-0020, #212).
- **`date`:** core's `min`, `max`, `enable`, `locale` and `validity_role` are
  `unknown_setting` (#207). `validity_role` is in production data (Boorberg
  legal_norm, [parity B3](knkcms-core-parity.md#b3-date--different-names-and-two-core-only-concepts));
  fieldkit keeps rejecting it and contenthub's cutover converts it (#223 D13,
  knkCS/contenthub#49).
- **`section`:** core's `render_card` is `unknown_setting` (#207); a card is
  the `card` marker (ADR-0006).
- **First frozen settings shapes** (#205): the `group` caps are non-negative
  integers, and `number.step` is positive. A stored Spec outside them is
  `invalid_setting`.
- **Positions:** `positions` gains `block_type` on every Catalogue type
  (#209).
- **`reference` may be a Virtual Table column** (ADR-0017, amended; #599):
  the built-in `reference` lists the `row` Position, so a Row Spec holding a
  `reference` Field, which was `invalid_position` at
  `/<table>/children/<column>`, now validates in TS and Go. Its cell names or
  counts the tree (#587), and the row drawer edits it. A type minted with
  `createReferencePlugin` still defaults to `root` and `block_type`; pass
  `positions` with `row` to opt in. Nothing to migrate: only more Specs
  validate.
- **New core type `computed_text`, the Template Text** (ADR-0034, #564): its
  one setting, `template`, a Go `text/template` source, is required and
  non-empty; its value is that template rendered over the Content's data by
  Go's `Compute`, never typed in. It sits at the Spec's top level only — in
  a root Group's or Fieldset's children too it is `invalid_position`. It is
  hidden, read-only and never required by its type, whatever `config` says:
  the form, read mode, the field search and the table show nothing of it,
  and `isComputedField` (`/schema`) tells such a Field. Its text is its value
  (`texts`, `Texts`), and Compare reads it as any Field. It is not the
  publishing type `template_text`, which is unchanged. The template's own
  rules are Go's `ValidateSpec`'s (#565): a template that does not parse,
  calls a function other than `plain`, `label`, `date`, `join` and
  `text/template`'s built-ins, reads a path naming no Field, passes through a
  list other than by `range`, hands a helper a Field of the wrong type or
  reads a `computed_text` is `invalid_template` at
  `/<field>/settings/template`, its `reason`, `line` and `column` in
  `params`. TS checks only the setting (ADR-0034, departing from ADR-0018).
- **Conditions are checked** (ADR-0032, #463): a `config.condition` naming no
  sibling, a Marker or a container, or its own Field, with an operator outside
  `eq`, `neq`, `in`, `not_in` and `exists`, a `value` that does not fit the
  operator, or closing a cycle is `invalid_condition`, its `reason` param
  saying which. A stored Spec carrying one fails `validateSpec`, and Go's
  `ValidateSpec` (#464).
- **`blocks`** gains `min_items` and `max_items`, Group's caps (ADR-0032,
  #463): optional, nothing to migrate.
- **Validations per type** (#313): a Catalogue entry lists the validations
  its type honours (`validations`), and any other is
  `inapplicable_validation`, at the key. `validation.min_length` and
  `max_length` stay on `text`, `textarea`, `code` and `markdown`;
  `validation.pattern` (with `pattern_message`) on `text`; `config.unique:
  true` on `text`, `email`, `url`, `slug` and `number`. Everywhere else they
  were silently ignored — a `min_length` on a date — so drop them: a date's
  limits are `settings.min_date`/`max_date`, a number's `settings.min`/`max`.
  `unique: false` and Unset validation declare nothing and stay valid. Hosts
  re-validate on save, not on read, so a stored Spec still loads; its next
  save is refused until the key is dropped, and the editor shows it in the
  Validation tab so the author can.
- **Choice options are an ordered list** (ADR-0028, #363, **breaking between
  release candidates**): `select`, `radio` and `checkboxes` store
  `options: [{ key, label }, …]`, list order being display order, where they
  stored a `{ [key]: label }` map whose order `jsonb` and JavaScript lost. The
  map is `invalid_setting` at `options`; no reader of it is kept. A Key
  matches `^[a-z0-9][a-z0-9_-]{0,63}$` (`invalid_setting` at the Key) and is
  unique within its Field (`duplicate_option_key` at each repeat's Key); a
  Label is non-empty (`invalid_setting` at the Label). An empty list is valid
  in a Spec and refused in a Resolved Spec (`missing_setting` at `options`).
  To migrate: `{"low": "Low", "high": "High"}` becomes
  `[{"key": "low", "label": "Low"}, {"key": "high", "label": "High"}]`, in the
  order the Author meant — every option key in core's data already fits the
  pattern. Content values are unchanged and still not checked against the
  Options.
- **A Release needs what a draft may lack** (#366, ADR-0028, blueprinthub
  ADR 0009): `validateSpec` with `resolved: true` (Go `ValidateResolvedSpec`),
  which a Release is checked with, reports `missing_setting` at the setting
  for a `select`, `radio` or `checkboxes` with no Options and a `lookup` with
  no `source` — Unset, so absent, `""`, `[]` or `{}` alike. `validateSpec` on an
  authored Spec still accepts both, so a draft can be saved before they are
  filled in; fill them in before cutting the Release.
- **Blueprint ids are Release ids:** the blueprint adapter's ids are Blueprint
  **Release** ids, and a Pin is a single opaque Release id string (#212).
- **Publishing package** (#219, #220, #221):
  - `outline_tree`: core's `text_type_id` becomes `text_type` (a Text Type
    Release Pin), `blueprint` becomes a Blueprint Release Pin inlined as
    `children`, and `levels` is dropped (`unknown_setting`).
  - `manipulation_tree`: a Reference Field's settings, plus
    `replacement_blueprints` and `annotation_spec`; core's `always_latest` and
    frontend-only keys are `unknown_setting`.
  - `template_text`: `context_blueprints` is its only setting.

## Value changes

- **A Condition is evaluated** (ADR-0032, #463): a Field whose Condition does
  not hold is treated as a hidden one — never `required`, nor anything inside
  it, its value still type-checked and kept — and yields no search text unless
  its own `search` is set. A `required` conditional Field used to be required
  whatever its Condition said, so this only accepts more. Go's `ValidateValue`
  and `Texts` answer alike (#464).
  - **`specToZodSchema`'s `overrides`:** a Consumer's `overrides` entry is
    no longer applied to a Field while that Field's Condition does not hold,
    as it never was to a hidden Field. An override is a rule for a Field the
    form shows; it applies again once the Condition holds.

- **Forms submit canonical values:** Unset keys are stripped, and EditDrawer
  keeps a cleared field cleared (#210, ADR-0021).
- **`array`'s dynamic pairs** accept a missing `key` or `value`; a blank half
  is stored as absent. This slightly widens what the form accepts (#210).
- **Rows and nodes carry an `_id`** (ADR-0023, #211). Legacy rows get ids
  minted into the form's defaults (TS `mintMissingIds`); Go importers call
  `MintIDs`.
- **Value depth cap:** 128 levels over fieldkit's structure only (#223 D5,
  #280); #211 shipped 32 (TS `VALUE_CAPS.maxDepth`, Go `MaxDepth`, code
  `too_deep`). A rich-text document's inner depth is knkeditor's to limit
  (knkcms/knkeditor#689). The item and byte caps still count everything,
  documents included.
- **Unset stops at the rich-text document;** inside it, knkeditor's rules apply
  (ADR-0025, #223 D2b, #280): `attrs: null` or `attributes: {}` inside a
  document is valid and isn't stripped, in forms, EditDrawer and Go alike. A
  rich_text Field whose value is `{}`, `null` or absent is still Unset. The
  public TS `canonicalValue()` knows no Spec and still strips inside documents
  (#295).
- **`reference`:** `attributes` becomes `values`, `_id` is required on every
  node, and `pin` is a string only (no `null`). Go importers map `attributes`
  → `values` and call `MintIDs` (#215).
- **`outline_tree`:** a node is `{_id, values?, children?}` — every key but
  `children` moves into `values` (#220). Nodes are strict, and carry three
  optional keys for TOC generation (#286): core's `generated: true/false`
  becomes `origin: generated/manual` (absent stays absent); `overridden: true`
  stays `true` (write it only when true: `false` is a value and would compare
  as a change); `source`, the Content id a node was generated from, is copied
  as it is (`null` → absent). Mapping in `docs/knkcms-core-parity.md`.
- **`manipulation_tree`:** a node is `{_id, id, intent, pin?, values?, with?,
  mode?, covers?, origin?, moved?, children?}`, with intent `include |
  exclude | replace | annotate`. Converting core's stored `{includes,
  manipulations, nodes, events}` is contenthub's cutover job (#219). The
  node grew four optional keys (ADR-0033, #484), so a node without them reads
  as before: `mode` (`itemWithChildren`, the default, `itemOnly`,
  `childrenOnly`) on an `exclude` or `replace` only — a `childrenOnly` one
  counts as included, may hold its target's Reference Spec `values` and
  yields an `include` edge; `covers` on a `replace` only, the `_id`s of the
  run of `exclude`s (`itemWithChildren`) it stands for, in reading order with no visible node
  between and none covered twice; `origin` (`toc` or `manual`); and `moved`
  (`true` only — write it only when true). Each is `invalid_value` at its key
  where it breaks a rule (a `mode` or `origin` that is no string
  `invalid_type`), and Compare and Merge treat all four as fields of a node;
  a merge whose `covers` no longer holds is a Conflict at `<_id>/covers`. TS
  exports `MANIPULATION_MODES` and `MANIPULATION_ORIGINS`, Go
  `publishing.Mode*` and `publishing.Origin*`.
- **`ti_overlay`:** drop `published`/`drafts`/`status`/`label`/
  `base_revision_id`/`oasys_response`, rename `id` → `_id`, convert anchors to
  `{node, offset, before, after}` at the Cutover, and store empty values as
  absent (#221). Entries get a required `content` (the Content
  the anchor is in) and an optional `pin` (#223 D3, #281): the cutover fills
  `content` from the Content core anchored into. blueprinthub owns the TI Set Release format;
  fieldkit reads `{instructions: [{code}]}` only (#223 D9,
  knkCS/blueprinthub#2).

### Content Graph edges and search text

What a value yields to contenthub's Content Graph and to search changes too:

- **Hidden Fields hold data** (#223 D4, #282). `hidden` is a UI flag: the
  form still skips a hidden Field (`specToZodSchema`, `getDefaultValues`), but
  stored data is read whole, at every depth:
  - `Edges` / `edges()` ignore `hidden`: a hidden Field's References and
    Assets yield their edges, so the Content Graph stays complete.
  - `ValidateValue` / `validateValue()` check a hidden Field's value when it
    is present, but never report it `required` — no form can fill it — and
    the same holds for every Field inside a hidden one (a hidden group's
    rows). A hidden Field holding an invalid value is an error.
  - `Texts` / `texts()` skip a hidden Field — and every Field inside one —
    unless its own `config.search` is set; then it weighs that (`off` still
    yields none).

  #214 first shipped all three skipping hidden Fields: no edges, no text,
  and no check of their values.
- **Choice types' option labels are searchable** (#223 D6, #283): `select`,
  `radio` and `checkboxes` have `has_text`; their text is the labels of the
  selected keys, one per line, and a key without a label yields none.
  `config.search` is now valid on them. Since #363 the labels follow the
  Options' order (ADR-0028) whatever order the value holds the keys in; #283
  shipped them in selection order. Table cells list them the same way.
- **`reference_filter` yields `exclude` edges** (#223 D8, #285), one per
  distinct id (an id listed twice is one edge, as a media Field's Asset is),
  at the Field inside the Reference's `values`, target `{content}` with no
  Pin (Go `EdgeExclude`, TS `EXCLUDE_EDGE_KIND`); #218 shipped none.
- **`ti_overlay` entries yield `anchor` edges** (#223 D3, #281), one per entry,
  target `{content, pin?, anchor: node}`;
  #221 shipped none.
- **Confirmed as shipped** (#214): media edges sit at the Field's path, and a
  duplicate Asset gives one edge; a keyed Array's text orders its keys by
  UTF-16 code units.

## TS API breaks

- **Removed** (#209): `FieldContext`, `availableIn`, `getByContext`,
  `VIRTUAL_TABLE_ROW_FIELD_TYPES` and `isVirtualTableRowFieldType`.
  `createReferencePlugin` no longer takes `availableIn`.
- **Renamed** (#209): the editor's `context` prop is now `consumer`. Plugins
  declare `consumers` and `positions`, and containers
  `childrenPosition`/`heldSpecs`.
- **`resolveSpec`** returns the envelope `{catalogue, vocabulary, fields,
  parts}` and rejects with `ResolveSpecError`. It now reaches Block Types and
  the Reference Spec (#212).
- **SpecEditor's `onCommit`** receives canonical settings (#210).
- **Reference** (#215):
  - `PinMode`/`PinningMode` lose `"version"`
  - `ReferenceSettings`/`SingleReferenceSettings` change shape
  - `ReferenceTree` props: `attributeSpec` → `referenceSpec`,
    `onOpenAttributes` → `onOpenValues`
  - test ids `reference-values-*`, `reference-read-value`, `reference-spec-*`
  - `useResolvedContentNames` also returns `blueprints`
  - the reference `max_items` cap reports `too_many_items`
- **The `textType` adapter speaks Text Type Releases** (#278): its
  `getEditorSpec(id)`, `getGlobalSettings()` and `listEditorSpecs()` become
  `get(releaseId)` — a resolved Text Type, the same `PartFetcher` that
  `resolveSpec()` takes as `parts.text_type` — and, for the config panel's
  picker, `search`/`resolve` (see the next entry). The Editor
  Settings move to their own optional adapter, `editorSettings: { get() }`.
  `EditorSpecData` and `EditorSpecGlobalSettings` are removed from
  `/renderer`; import `TextTypeSummary` instead. To migrate: pass your Text
  Type Release fetcher as both `adapters.textType.get` and
  `resolveSpec`'s `parts.text_type`, and replace `listEditorSpecs` with
  `search`/`resolve`.
- **Pickers search through the Adapter; `list()` is removed** (ADR-0027,
  knkCS/contenthub#301). The `blueprint` Adapter's optional `list()` becomes
  `search({ query, cursor, purpose, signal })`, answering one page
  `{ items: [{ id, name }], nextCursor }`, and `resolve({ ids, signal })`,
  answering `[{ id, name, archived? }]` with archived ones included. `purpose`
  is the setting asking — `reference_target` (a Reference's targets),
  `fieldset` (a Fieldset's Blueprint, a linked Reference Spec), `row_spec` (a
  linked Virtual Table) — so one Adapter filters per setting. The `textType`
  Adapter's `list()` becomes the same pair without `purpose`. New types:
  `BlueprintPurpose`, `BlueprintSearchQuery`, `PickerSearchQuery`,
  `PickerPage`, `PickerResolveQuery`, `ResolvedChoice`. The pickers render
  through anker's `LookupSelect`. **The id text box is gone:** without
  `search` a setting says the application has no source for it, and a failed
  search shows a retry. The pickers' test ids changed with it
  (`*-blueprint-input`, `*-blueprints-input`, `rich-text-text-type-input` →
  `fieldset-blueprint`, `reference-blueprints`, `single-reference-blueprints`,
  `virtual-table-blueprint`, `rich-text-text-type`, each with `-failed`,
  `-retry` and `-unavailable`). To migrate: implement `search` and `resolve`
  over your listing, paging with a cursor of your own, and drop `list`; drop
  any per-picker Adapter you mounted to tell settings apart.
- **A type you cannot serve is hidden** (ADR-0027, knkCS/contenthub#304).
  A Field Type declares the Adapter capabilities its settings need,
  `requiresAdapters`: `reference`, `single_reference`, a type minted with
  `createReferencePlugin` and `fieldset` need `blueprint.search` (for a purpose since #399, below); `rich_text`
  needs `textType.search`. The type picker — every one, a bare `TypePicker`
  included, reading the `FieldKitProvider`'s Adapters, or its own `adapters`
  prop (outside a provider and without one it has none) — offers such a type only where they are provided, and a Virtual
  Table offers its linked Row Spec only with `blueprint.search`. A Spec already
  holding such a Field stays valid, renders, and its setting says the
  application has no source for it. To keep offering these types, implement
  `search`; to drop them, implement nothing. `servedByAdapters(plugin,
  adapters)` (from `/schema`) answers the same question for your own pickers.
- **The `blueprint` Adapter may declare the purposes it serves** (ADR-0027,
  amended, #399). `purposes?: BlueprintPurpose[]` on `adapters.blueprint`;
  **absent means every purpose**, so nothing changes unless you declare it.
  The built-in types now require a purpose-specific capability —
  `reference`, `single_reference` and `createReferencePlugin` types
  `blueprint.search:reference_target`, `fieldset`
  `blueprint.search:fieldset` — and a Virtual Table's linked Row Spec needs
  `row_spec`, a reference Field's linked Reference Spec (`spec_blueprint`)
  `fieldset`. A setting whose purpose you leave out is hidden; a stored value
  of it stays readable. The bare `blueprint.search` capability remains for
  your own types. New exports from `/schema`: `BlueprintPurpose` (still
  exported from `/renderer` too), `BLUEPRINT_PURPOSES`, `blueprintSearchFor`,
  `declinesBlueprintPurpose`. To migrate: nothing, unless your publish refuses
  some purposes — then declare the ones it serves (taskhub:
  `purposes: ["reference_target"]`).
- **A type whose value you cannot fill is hidden too** (ADR-0027, amended,
  #356). Three new capabilities: `reference.search` (the `reference`
  adapter's `search`, the value picker), `media` (the `media` adapter's
  `upload`) and `lookup` (at least one Source on `adapters.lookup` that
  searches). `reference`, `single_reference` and `createReferencePlugin` types
  now require `reference.search` beside their Blueprint capability, `media`
  requires `media`, `lookup` requires `lookup`. A Consumer with
  `blueprint.search` but no `reference` adapter is no longer offered the
  reference types. A stored Field of such a type renders its label, the
  existing "… not configured" / "not registered" note, and its stored value as
  read mode shows it, with no input. The bare `blueprint.search` capability is
  kept, unchanged, for your own types. To migrate: nothing if you provide
  every adapter (contenthub); otherwise provide the adapters for the types you
  mean to offer. **An editor whose Specs another application fills**
  (blueprinthub, which has no Content or assets of its own) declares the value
  capabilities that application provides instead —
  `valuesFilledElsewhere: ["reference.search", "media"]` on its adapters
  (#433) — and its pickers offer those types again; until rc.11 it lost them.
- **The `select` field renders through anker's `BaseSelectField`** (#314),
  single and multiple alike, where it was a native `<select>` (anker's
  deprecated `SelectField`, and a raw `<select multiple>`). That raises the
  `@knkcs/anker` peer floor to **`^5.5.0`**, the first anker shipping
  `BaseSelectField` — install it alongside this release. The stored value is
  unchanged (a key, or an array of keys); a cleared single select now holds
  `null` in the form rather than `""`, which `selectPlugin.toZodType` reads as
  the same Unset (ADR-0021), so a submitted form still omits it. Tests that
  drove the native control (`getByRole("listbox")`, `<option>` elements) now
  find a `combobox` and open its menu.
- **Choice options** (ADR-0028, #363): `SelectSettings`, `RadioSettings` and
  `CheckboxesSettings` hold `options: ChoiceOption[]` (`{ key, label }`), and
  the `select()` builder takes the list too. The three types have a settings
  editor now (`settingsComponent`): an Author adds, relabels and removes
  Options, a new Option's Key is suggested from its Label, select has its
  Multiple toggle, and invalid rows are shown inline. Its strings are new
  `EditorLabels` keys, `choiceOptions`… `choiceOptionErrorDuplicateKey`
  (`spec-editor.mdx`).
  Given the latest Release's Spec as `SpecEditor`'s optional `releasedSpec`
  (#365), the editor makes a released Option's Key read-only, explained by
  the `choiceOptionKeyReleased` label.
- **The media field names and picks** (ADR-0029, knkCS/taskhub#505). The
  `media` Adapter's `browse` is **optional** now — it is the capability for a
  picker that searches existing assets, called with `{ query, mime_types }`
  (the Field's `accept`) when somebody opens it, and **never on mount**. A
  Field whose Adapter has no `browse` offers upload only. New, optional
  `resolve(ids)` names stored ids by file name, type and size, answering
  `ResolvedMediaItem`s (`deleted: true` for an asset the Consumer no longer
  holds, still listed and removable); without it a stored id shows as
  itself, and the table cell counts files as before. `upload(file, context)`
  receives `{ field }` (`MediaUploadContext`) so the Consumer decides where a
  file is stored. An existing Adapter keeps working unchanged; code that
  *calls* `adapters.media.browse` itself now needs `?.`. A failed upload says
  "Upload failed" and is reported through `onError`. The cell names its files
  through `resolve` where one is given. The picker is anker's `LookupSelect`,
  a `combobox`. To migrate: add `resolve` over your asset store's get-by-ids,
  and use `context.field` in `upload` if uploads should land per Field.
- **The core renderer's `rich_text` field is read-only** (#278, ADR-0026): it
  shows the document's text and says it can't be edited there, where it was a
  JSON textarea. It never writes the value. Editing needs
  `@knkcs/fieldkit/rich-text` (below).
- **Read mode lays a Tab out as the form does** (#418, ADR-0030): each Field
  is its label above its value, inside the same Cards and at the form's
  spacing, where it was a label-left anker `DescriptionList`. Nothing in the
  API changes — `data-field-row` stays the field search's target, and each
  Tab's or Card's run of Fields is `data-testid="read-fields"` — but a
  Consumer test that queried read mode's `dl`/`dt`/`dd` rows now finds none.
- **The Blueprint editor's canvas lays its Tabs out through the one
  `TabShell`** (#416, ADR-0030): a vertical first Section puts its Tab list
  in the column with the field search above it, as the form does, where the
  canvas drew its own horizontal header. No API change.
- **A vertical Tab panel takes the remaining width beside its list** (#435):
  in the form, read mode and the Blueprint editor's canvas the panel is
  `flex: 1` with `min-width: 0`, where Chakra's tabs recipe sized it
  `width: 100%` plus its start padding and it overflowed its column into a
  rail beside it. Fixed in rc.11; no API change.
- **Read mode lets the values lead** (contenthub#640): a read Field's label
  keeps the form label's size and position in the muted text token; a
  Reference's linked name — in read mode, the form's Reference Tree and beside
  a Single Reference's select alike, one `ReferenceName` — is in the accent
  colour, underlined on hover only, where it was body colour with a faint
  underline. A Group's rows read like top-level Fields: each row a framed
  block (`data-testid="group-read-row"`), each child Field its label above its
  value through the same read field, where each row was a label-left anker
  `DescriptionList`. Hidden children stay hidden, and a value that is not a
  list of rows and an empty child both read as the em dash. Only top-level
  Fields carry `data-field-row`, so the field search never lands on a Group's
  child. No API change, but a Consumer test that queried a Group's
  `dl`/`dt`/`dd` rows in read mode now finds none.
- **A Fieldset's record and each Block read like a Group's rows** (ADR-0032,
  #472): read mode lays out a resolved Fieldset's record
  (`data-testid="fieldset-read-record"`) and every Block, headed by its Block
  Type's name (`data-testid="blocks-read-block"`), Field by Field through the
  same read field, so a child whose Condition does not hold against its own
  record is not shown. They read through the plugins' new `readComponent`s
  (`FieldsetReadValue`, `BlocksReadValue`), where they read through their
  table cells: a resolved Fieldset no longer reads as a one-line summary of
  its values, nor a Blocks Field as "2 blocks (…)". An unresolved Fieldset
  still reads as that summary, and `SpecDataTable`'s cells are unchanged. No
  API change.
- **A Field's label row carries its actions; a Reference tree's controls
  move there** (knkCS/contenthub#641): in the form and in read mode, a Field's
  own actions sit at the right end of its label row. The Reference Field is
  the first user: every non-empty tree, read or editable, at any size, shows
  **Expand all** (new) and **Collapse all** as icon buttons there, each with
  an accessible name and a tooltip, and its label counts every Reference at
  every level ("Teile · 9"). Collapse all now folds every branch to the top
  level, where it returned a tree to the fold set it opened in.
  `REFERENCE_TREE_COLLAPSE_THRESHOLD` (20) now decides only whether a tree
  *opens* folded. A Consumer test that looked for Collapse all only
  past 20 References, or matched a Reference Field's label exactly, needs
  updating; read mode's label now sits in a row beside an actions slot
  (`data-field-label-actions`, empty for a Field without actions). A
  `ReferenceTree` rendered outside a label row draws both buttons above its
  rows. No API change.
- **Find moves into the label row, on every non-empty tree**
  (knkCS/contenthub#642): anker's `IconSearch` (anker ^5.11.1, the new floor)
  replaces the standing Find box, first of the tree's label-row controls. It
  opens on a click or on `/` while the Field has focus; typing Reveals the
  first match in tree order without moving focus, and a counter ("2 of 3")
  with previous and next steps through every match, uncapped. Escape or clear
  empty and close it; blur closes it only while empty. A Consumer test that
  queried the `combobox` named "Find a Reference", its option list or its
  "N matches" lines now finds a `button` and, once open, a `searchbox` of
  that name and a counter. `ReferenceTree`'s `reveal` takes an optional
  `focus` (default `true`), and `ReferenceTree` gains `labelActions`, drawn
  first in the label row.

**Additive:** `validateValue` from `/schema` (#210); `specPins`,
`RESOLVE_CAPS`, `CATALOGUE_VERSION` and `validateSpec`'s `resolved` option
(#212); `mintMissingIds`, `copyRows`, `toIdPath` (#211); `ValueContext`,
`settingsRules`, `referenceSpecFor`, `referenceBlueprintIds` (#215);
`FieldKitProvider`'s `parts` prop — the Resolved Spec's `parts`, where a
Field finds what it pins (#278).
`ChoiceOption`, `choiceOptions`, `optionKeyFromLabel`, `OPTION_KEY_PATTERN`
and `OPTION_KEY_MAX_LENGTH` from `/schema` (#363): the Options' shape, a
lenient reader, the Key a Label suggests, and the Key rule.
`accessorFromName` and `ACCESSOR_MAX_LENGTH` from `/schema` (#312): the
Accessor a name suggests, which the editor now derives through. It spells out
German letters (`Straßenname` → `strassenname`, where it was `straenname`),
strips other accents, cuts at 64 characters and derives nothing for a name
starting with a digit. Only Accessors derived from now on change: a stored
one is never re-derived.
`formDefaults` from `/schema` (#332): a form's seed — the stored value over
the spec defaults, missing row `_id`s minted — so a form that outlives
`SpecForm` is clean and valid without it mounted; `EditDrawer` seeds through
it. `SpecForm`'s `recordKey` prop (#339). `SpecForm` now remembers, per form
and record, the open section and the failed save it has jumped for, so a
Consumer that unmounts it and keeps its form (a Save in the page header,
anker ADR 0004) gets both back on a remount (#333, #334); see "A
Consumer-owned Save across unmounting tabs" in `spec-form.mdx`.
The `reference` Adapter's optional, synchronous `hrefFor(id)` (#417,
ADR-0031): a Reference's name renders as a real link — in read mode, the
form's Reference Tree and beside a Single Reference's select — wherever it
answers an address; without it, or for `undefined`/`null`/`""`, the name stays
text. See "Linking a reference to its content" in the README.
The `reference` Adapter's optional `toc(contentId)` (#486, ADR-0033): a
Content and its whole table of contents as a tree of `TocNode`s
(`{id, pin?, children?}`), pinned by the host — what a Manipulation Tree
expands an added Content into, every node `include` with `origin: toc`, a
node without a Pin a Gap. Without it a Content is added as one node.
The `reference` Adapter's optional `previewReplacement({with, covers})`
(#489, ADR-0033): the text a host renders for a replacement — `with` the
Content replacing, `covers` the Contents it stands for in reading order, each
a `PinnedContent` (`{id, pin?}`; the request is `ReplacementPreviewRequest`)
— shown as the Manipulation Tree's replace drawer's preview; without it the
drawer has no preview step. `ReferenceSearchQuery` gains an optional
`generatedOnly` (#489), sent `true` when that drawer picks the one Content
replacing a run of nodes: a host that can tell generated Contents offers only
those, one that cannot ignores it.
The `reference` Adapter's optional `outdatedPins(targets)` (#492, ADR-0033):
asked with each distinct Content and Pin a Manipulation Tree holds
(`ContentPin`, `{id, pin}`; never a Gap), in batches of fieldkit's size
(the names' provisional batch size), it
answers the outdated ones with the newer Pin the host proposes
(`OutdatedPin`, `{id, pin, proposed}`; contenthub serves it from
`ListOutdatedPins`). Each node holding a named pair shows a *Newer release*
mark, and the editor's toolbar counts them and offers *Raise all*, which
writes the proposed Pins into the form value as an unsaved change. Without it
no mark and no action appear.
`SpecForm`'s `labels.fieldTypes` (#486): a field type's own strings, keyed by
its id (`{ manipulation_tree: { gap: "Lücke" } }`), read by a plugin's
component with `useFieldTypeLabels` from `/renderer`. `ReferenceTree`'s
`ReferenceRowContext` gains `remove()`, `ReferenceTree` a `reorderable`
prop (default `true`; `false` hides the grips) and an `insertAdopts` prop
(default `true`; `false` keeps every row under its parent, as
`projectInsertDepth`'s new `adopting: false` does), and an insert request's
`commit` keeps a Reference's `children` as its branch.

The built-in `virtual_table`, `reference` and `single_reference` read their
strings from `labels.fieldTypes` too (#585, fieldkit#306), with today's
English as the default; a key left out keeps it. `virtual_table`
(`VirtualTableLabels`, `DEFAULT_VIRTUAL_TABLE_LABELS`): `rowSingular`,
`rowPlural`, `empty`, `addRow`, `addRowTitle`, `editRowTitle`, `viewRow`,
`editRowAction`, `deleteRowAction`, `viewRowAction` (`{index}`, the row's
place from 1), `actionsHeader`, `issueHeader`, `save`, `cancel`,
`noRowSpecFields`, `loadingRowSpec`, `rowSpecLoadFailed` and
`blueprintAdapterMissing`. `noRowSpecFields` alone is reworded, to "This row
has no fields to show.", since View row shows it for a row whose every Field
is hidden too, where "This table's Row Spec has no fields." was untrue (#607).
`reference` and `single_reference`, each under its own id
(`ReferenceCellLabels`, `DEFAULT_REFERENCE_CELL_LABELS`):
`countSingular`, `countPlural`, `edit` and `popover`. `viewRow`,
`viewRowAction`, `edit` and `popover` are declared ahead of the read-mode
table and the Reference cells' popover that show them (contenthub#967). The
types are exported from `/schema` and `/renderer`, the defaults from
`/renderer` (and the Reference cells' from `/table`). A `SpecDataTable`
outside SpecForm takes them from a `FieldTypeLabelsProvider` around it.
`FieldTypeLabelsProvider` now merges its labels over those of a provider
above it, key by key, rather than replacing them, so a SpecForm nested in
one — `SpecDataTable`'s row drawer — keeps the Consumer's strings.
`referenceCountProps`, internal to the cells, became the hook
`useReferenceCountProps(typeId, count)`. Additive; nothing to migrate.

SpecForm's read mode draws a `virtual_table` as its table, read only, with a
"View row" drawer (#586), where it showed the cell's "N rows". For it,
`FieldTypePlugin` gains an optional `readsUnset`: read mode hands an Unset
value to the plugin's `readComponent` as `undefined` instead of drawing the
em dash, so an empty Virtual Table reads as its empty-state line.
`VirtualTableLabels` gains `close` (`Close`), the View row drawer's button.
Additive; nothing to migrate.

### The Reference cells name their Content (#587)

Inside a `FieldKitProvider` whose reference adapter has `fetch`,
`SingleReferenceCell` and `ReferenceCell` no longer only count (ADR-0008,
amended). A set Single Reference, and a Reference Field holding exactly one
Reference, show the Content's name, linked where `hrefFor` answers an address;
a Reference Field holding several shows its count — over every level — as a
button opening a popover of every name, nested as stored. While `fetch` is
pending the cells count, an id it leaves out shows as the id, and a failure
goes to `onError` under the column's Field and degrades to ids. Their
signatures are unchanged.

What a Consumer sees changes: a table under a provider with a reference
adapter now calls `fetch` for its Reference cells, one call per cell for now
(a Virtual Table will batch its page; contenthub#967), and shows names where
it showed "1 reference". Without a reference adapter, or outside a provider,
the cells count exactly as before. Nothing to migrate; a test that asserted a
cell never fetches, or read "1 reference" under such a provider, now sees the
name.

### `@knkcs/fieldkit/publishing`: the Manipulation Tree is editable (#486)

`manipulation_tree` no longer shows its value as JSON: its `fieldComponent` is
`ManipulationTreeField`, an editable tree on the Reference Tree's control, and
read mode draws `ManipulationTreeRead`. Adding a Content (the Add control, or
an insertion strip at that place and depth) offers Contents of the Field's
`blueprints` that are not already at the top level, and expands it through
the Adapter's `toc` where it has one. Each node shows its Intent and mode,
*Moved* and *Gap* marks, and its Pin's label from `listPinTargets` (asked for
`"release"`), which it changes. A top-level or `origin: manual` node can be
deleted — confirmed when nodes below are left out, replaced or annotated —
and a `toc` node cannot. An insert never adopts a node already in the
tree: it would move a `toc` node without `moved`. Since #487 rows are moved
by drag, by pointer and keyboard, and a `toc` node a drop moves carries
`moved: true`.
Since #488 a node below the top level is left out from its row menu in three
modes — *Leave out* (`exclude`, `itemWithChildren`), *Leave out this node
only* (`itemOnly`, its children marked moved up) and *Leave out its children*
(`childrenOnly`, the node itself printed) — and *Bring back* makes it an
`include` again, `mode` removed. A left-out node stays in the tree, greyed out
with its mode. Nodes selected by their boxes are left out, with their
branches, in one action; leaving out a node that holds `values` asks first.
The *As printed* switch shows the tree as the Title prints it, left-out nodes
hidden and an `itemOnly` node's children in its place — a view only, nothing
is edited while it is on. Nothing to migrate: the value is ADR-0033's, as
#484 grew it.
Since #490 a document root edits its Reference Spec values — the Spec its
target's Blueprint chooses — in the Reference Tree's values drawer, into the
node's `values`. Where the Field has an `annotation_spec`, a node below the
top level offers *Editorial details*: saved with a value it is an `annotate`
holding them, cleared it is an `include` again; an annotated node shows its
annotation beside its name, in read mode too. Without an `annotation_spec`
the action is not offered. Nothing to migrate: a Blueprint author who wants
editorial details adds an `annotation_spec` to the Field's settings.
Since #491, where the Adapter offers `toc`, a document root offers *Re-read
table of contents* and the toolbar re-reads every root. Nothing changes
until a dialog lists what would — new, removed, moved and re-pinned nodes and
every Intent losing its target — and is confirmed; Cancel leaves the value as
it was. Matched nodes keep their `_id`, Intent, `mode`, `values`, `covers`
and `moved` and take the new Pin; new nodes arrive `include` with
`origin: toc`; vanished ones are dropped, also from any `covers`. Nothing to
migrate: a Consumer whose Adapter has no `toc` sees no action, and one that
implemented `toc` for #486 gets Re-Expansion with it.
Since #489 a node, or a contiguous selection of nodes, is replaced through a
drawer: a Content from the Field's `replacement_blueprints` (Save disabled
until one is chosen), a mode for one node with children, and — a run — one
`replace` with `covers` and the others `exclude`/`itemWithChildren`. A
replacement is edited (its Content swapped, its run extended or shrunk by the
neighbouring row, also across a parent's end) and undone after a confirmation.
Since #492 a node whose Pin the Adapter's `outdatedPins` names is marked
*Newer release*, in the editor and read mode, and the editor's toolbar counts
them and raises them all to the proposed Pins in the form.
Since #493 `ReferenceTree` (from `/renderer`) takes an optional `opensFolded`
prop (default `true`, the behaviour so far; `false` opens every branch of a
tree past the collapse threshold, read once at mount), which the Manipulation
Tree's counter filter passes so the rows it narrowed to are not folded away.
Additive; nothing to migrate.
Since #545 `ReferenceTree` takes an optional `strings` prop
(`ReferenceTreeStrings`: `reorder`, `remove`, `values` and `adopting`, each a
function of what it names, each defaulting to today's English), and the
Manipulation Tree passes its own through five new optional labels —
`reorder`, `remove`, `valuesBadge`, `adopting` and `adoptingOne`. The scroll
box's name was already `tree` (`fallbackLabel`). A plain Reference Field
passes none and renders as before. Additive; nothing to migrate.
Since #554 `ReferenceTreeStrings` also takes `expand`, `collapse`,
`expandAll`, `collapseAll`, `revealed` and `insert` (`InsertStrings`, from
`/renderer`: `asRoot`, `asChild`, `asSibling` — the opening of the insertion
strip's sentence; its adoption clause stays English). The Manipulation Tree
passes its own through ten new optional labels — `expand`, `collapse`,
`expandAll`, `collapseAll`, `revealed`, `insertAsRoot`, `insertAsChild`,
`insertAsSibling`, `find` and `findPlaceholder` — in the editor and, now, read
mode. All default to today's English. Additive; nothing to migrate.
A Consumer that attached its own `fieldComponent` keeps it; `UnportedField`
stays exported for the types still without a UI. Strings come through
`labels.fieldTypes.manipulation_tree` (`DEFAULT_MANIPULATION_TREE_LABELS`).
Its settings editor's strings, the Reference settings' it shares and the
Blueprint picker's defaults are new, optional `EditorLabels` keys (#522):
`reference*`, `manipulationTree*` and `blueprintPicker*` (`spec-editor.mdx`);
nothing to migrate, the English stays the default. So is `settingLocked`
(#544), the accessible name of the padlock beside a setting locked without a
`reason`, in every settings editor; `SettingLockProvider` takes it as its
optional `lockedLabel` (default `"Locked"`).

### `@knkcs/fieldkit/rich-text` (#278)

A new, opt-in subpath (ADR-0026): the knkeditor-backed `rich_text` field.
`knkRichTextPlugin` is `{ ...richTextPlugin, fieldComponent:
KnkRichTextField, readComponent: KnkRichTextRead }`; pass it in place of the
built-in plugin and hand `resolveSpec(...).parts` to `FieldKitProvider`. Its
optional peers are `@knkcms/knkeditor-editor` `^4.0.0` and
`@knkcms/knkeditor-vocabulary` `>=0.10.1 <0.11.0` (see "knkeditor 3" and
"knkeditor 4" below), plus the peers knkeditor-editor
declares (TipTap 3, i18next, react-i18next, react-icons, emotion, its
extension packages). No other subpath imports them. Details in
[`knkeditor-reference.md`](knkeditor-reference.md).

Since rc.11 (#436, ADR-0026 amended) the edit field and the read view render
knkeditor inside its own Chakra system, Chakra's default theme scoped to a
`fieldkit-knkeditor` wrapper, so its toolbar looks as in knkcms core instead
of being restyled by anker's recipes; no reset, global rule or token reaches
the Consumer's page. The editor grows with its document (no height cap), keeps
its toolbar fixed at the top while editing, and lays out an A4 page. No API
change.

**Comments in a working document** (knkboor/general#2224,
knkCS/fieldkit#458): a new optional peer, `@knkcms/knkeditor-extension-comment`
`^0.1.0` — **install it** beside knkeditor-editor: `/rich-text` imports it,
whether or not a form takes Comments. New
exports `RichTextCommentsProvider` and its types `RichTextComments`,
`AddCommentRequest` and `CommentClick`. Wrap a working document's form — a
contenthub Branch's — in `<RichTextCommentsProvider comments={…}>`: its
rich-text Fields register knkeditor's comment extension, call
`onAddComment({ fieldPath, text, anchor })` from the Comment button — create
the thread, then `anchor(threadId)` — and `onCommentClick({ fieldPath,
threadIds })`, and hide the anchors of `resolvedThreadIds`, which may change
at runtime without remounting. Outside the provider nothing changes and no
comment extension is registered. Details in
[`knkeditor-reference.md`](knkeditor-reference.md#comments-in-a-working-document).

**knkeditor 3** (contenthub#632, **breaking for a Consumer's install**): the
peers move to `@knkcms/knkeditor-editor` `^3.2.0` and
`@knkcms/knkeditor-vocabulary` `>=0.10.1 <0.11.0` — editor 3.2.0 depends on
vocabulary 0.10.1, and an older copy beside it would judge Text Types
differently — and gain `@knkcms/knkeditor-extension-text-block`. Install
knkeditor 3.2.0 with the fieldkit release that carries this; fieldkit's own
API is unchanged.

- The scoped Chakra system is knkeditor's exported `KnkeditorScope`: its
  wrapper's class is now `knkeditor-scope` (`KNKEDITOR_SCOPE_CLASS`), not
  `fieldkit-knkeditor` — update a stylesheet or test that selects it.
  knkeditor's menus, dialogs and popovers now mount inside that element
  rather than on `document.body` (knkeditor#833).
- Inside a knkeditor `EditorHost` a rich-text field — edit field and read
  view — has no Inspector or view menu of its own; place knkeditor's
  `Inspector` and `ViewControl` on the page, and they follow the focused
  field (contenthub#628, contenthub ADR 0031). Outside a host nothing
  changes: the field keeps its docked Inspector. fieldkit passes nothing for
  either.
- Since rc.13 (contenthub#677, contenthub ADR 0033) the peer floor is
  `@knkcms/knkeditor-editor` `^3.3.0`, and inside an `EditorHost` each
  rich-text field carries its own view at the right end of its label row
  (knkeditor's `FieldView`), in the edit field and the read view. The view
  key is the Field's accessor — its form path — so a host seeds each Field's
  view with `initialView` and remembers it from `onViewChange` by that key.
  The page-level `ViewControl` still sets every field's view at once.
- Editor 3 drops `TextBlock` from its default extensions (knkeditor#907);
  documents imported into Content may hold `textBlock` nodes, so the field
  registers it (`[...defaultExtensions, TextBlock]`) and they keep loading,
  in the edit field and the read view. A text block is valid inside an
  Absatz (`paragraph > paragraphContent > textBlock`); directly under `doc`
  the vocabulary refuses it. Whether imported Content holds top-level text
  blocks is tracked as knkCS/contenthub#647. (Superseded by knkeditor 4,
  below: the editor's defaults bring the text block themselves.)

**knkeditor 4** (knkboor/general#2215, knkCS/fieldkit#457, **breaking for a
Consumer's install**): the peer moves to `@knkcms/knkeditor-editor` `^4.0.0`,
and `@knkcms/knkeditor-extension-text-block` is **no longer a peer** — the
editor depends on it itself. Install knkeditor-editor 4 with the fieldkit
release that carries this, and drop the text-block package from your own
dependencies unless you use it yourself. fieldkit's own API is unchanged.

- The field passes knkeditor's `defaultExtensions` unchanged; it no longer
  adds `TextBlock`. Editor 4's defaults load the whole vocabulary, the legacy
  text block among them, so a document holding one still opens in the edit
  field and the read view; it is offered in the menus only under a Text Type
  that enables it.
- A value holding a semantic mark of the kind model — `semanticMark` with
  `attrs.kind` — now opens and shows its text: the defaults register the kind
  model's mark, which takes its kinds (`marks.semanticMark.options.kinds`) from
  the field's Text Type. Per-key marks (`semanticMark_<key>`) no longer load;
  a Consumer whose stored values still hold them stays on a fieldkit release
  with knkeditor 3 until its content is converted.
- A Field without a `text_type` Pin opens an editor with no Text Type, and
  there editor 4 offers more: margin numbers, margin notes, page breaks,
  buttons and the collapsible heading, and the document takes blocks (a list,
  a table) at its top level. Pin a Text Type to offer less. A Field whose Pin
  cannot be loaded still shows its document read-only, as before.

### `@knkcs/fieldkit/template` (#566)

A new, opt-in subpath (ADR-0034), as `/rich-text` is (ADR-0026): knkeditor's
template field editor for the Template Text (`computed_text`).
`knkTemplateTextPlugin` is `{ ...computedTextPlugin, settingsComponent:
TemplateTextSettingsEditor }`; pass it in place of the built-in plugin among
the plugins. On `{{` the editor offers the paths `templateRoots(spec)` finds:
the Spec's top-level Fields and paths through single-record containers, never
a list or a `computed_text`. A template beyond the editor's placeholder
subset (`with`, `if`, a pipe) is shown and kept as plain text, unchanged on
save. Its one optional peer is `@knkcms/knkeditor-extension-template-field`
`^0.2.0`, plus the peers it declares (knkeditor's core, autocomplete and
undo-redo extensions, TipTap 3, emotion); no other subpath imports it
(`npm run verify-peers`). Without the subpath, the config panel edits
`template` in a plain text area — nothing to migrate.

For it, `SettingsProps` gains an optional `spec`, the whole draft Spec the
config panel edits, beside `field`: additive, and a settings editor mounted
outside the panel still renders without it.

Below a Fieldset a Blueprint Pin links, which a draft holds without
`children`, the editor offers the Release's Fields once it has resolved the
draft through the `blueprint` adapter of the surrounding `FieldKitProvider`,
as Preview does (#578). No new prop: a Consumer whose provider has no
`blueprint` adapter, or one whose Release fails to load (reported through
`onError`), sees nothing offered below that Fieldset, as before.

## Go API

- **New:** `MintIDs` (#211), `ValidateResolvedValue` (#216),
  `WithTargetBlueprints` (#215).
- **New: `Annotator`** (#392). `rich_text`'s `SchemaFields` Type also tells
  `AnnotationOnly` and `OpenSuggestion` — whether a change is only comment
  anchors and suggestion marks, and whether a value holds a suggestion — for
  contenthub's Annotation rules; `RichTextAnnotationOnly` and
  `RichTextOpenSuggestion` are the same on a bare value. TS: the plugin's
  `annotations` (`FieldAnnotations`), and `richTextAnnotationOnly` /
  `richTextOpenSuggestion` from `/schema`. See
  [`compare-and-merge.md`](compare-and-merge.md#annotations).
- **New: `Annotator.RemoveCommentAnchors`** (#395) — the value with its
  comment anchors taken out and its suggestions left, what contenthub
  publishes (contenthub#358); `AnnotationOnly(value, removed)` holds.
  `RichTextRemoveCommentAnchors` on a bare value. `Annotator` gains the
  method, so a type of your own implementing it implements this too. TS:
  `FieldAnnotations.removeCommentAnchors`, and `richTextRemoveCommentAnchors`
  from `/schema`.
- **New: `AdmitAnnotations()`** (#395), a `ValueOption`: validates a
  **working** value, whose rich text may hold Annotations — comment anchors
  and suggestions, knkeditor's `AdmitReviewState` (knkeditor#766) — as a
  contenthub Branch's saves do. `SchemaFields(resolved, opts...)` takes the
  same options now, and with it its Types merge rich text as a working value
  (knkeditor#768). The default stays strict, for a Release, Delivery and an
  import. TS: `ValueContext.admitAnnotations`, accepted but changing nothing,
  since TS checks a rich_text value's shape only.
- **knkeditor's Go module is `v0.8.0`** (was `v0.1.0`, #395). A rich_text
  value follows its vocabulary, which only widened in between: a description
  list item's term as a node (`descriptionListItemTerm`), a two-level table
  (`table` → `tableGroup`) with an optional `tableCaption`, a list starting or
  ending with an interjection, a paragraph of several parts, and `attributes`
  on `customSymbol` and `imageCaption`. Every value 0.1.0 accepted is still
  accepted; Texts read the new nodes' text as knkeditor does.
- **New: `Compute(resolved, data)`** and `(*Catalogue).Compute` (ADR-0034,
  #564): the data with every top-level `computed_text` set to its template
  rendered over it — `text/template` with the helpers `plain` (rich text's
  reading text, blocks separated by a space; a text's or textarea's value on
  one line), `label` (an Option Label), `date "<layout>"` and
  `join "<sep>"` — overwriting any value sent for it, and `[]Warning`. An
  Unset Field reads as empty and is false in `if`/`with`, never
  `<no value>`. A rendering past `ComputeTimeout` (100 ms) or
  `ComputeMaxLength` (1,000 characters), or one that fails, leaves the Field
  Unset with a `Warning{Path, Code, Message}` — `compute_timeout`,
  `compute_too_long`, `compute_failed` — and never fails the call. A
  Consumer calls it on every write that makes a Revision, before
  `ValidateValue`; a merge recomputes on the merged data. `ValidateValue`
  never reports a `computed_text` `required`.
- **`CodeMissingSetting`** (#366), reported by `ValidateResolvedSpec` only.
- **`CodeInvalidCondition`** (ADR-0032, #464): `ValidateSpec` and
  `ValidateResolvedSpec` check every `config.condition` as TS's
  `validateSpec` does, `Params["reason"]` naming the fault. `ValidateValue`,
  `ValidateResolvedValue` and `Texts` evaluate Conditions: a Field whose
  Condition does not hold is a hidden one there, and `Edges` is unchanged. A
  `blocks` value is held to `min_items`/`max_items` (`CodeTooSmall`,
  `CodeTooManyItems`), as a Group's rows are.
- **`CodeDuplicateOptionKey`** (#363). The Catalogue's settings schemas may
  use JSON Schema's `pattern`, read as RE2; `Schema.Pattern` holds it, and a
  Catalogue whose pattern RE2 cannot compile fails to decode.
- **`rich_text`** delegates validation, edges, text, Compare and Merge to
  knkeditor's Go module (#216, [`knkeditor-reference.md`](knkeditor-reference.md)).
  The TS/Go rich_text parity gap is accepted for 0.18 (#223 D12, #259).
- **The release runs `npm run verify:full`**, fuzzing each Go target for 60s
  (#222, [`releasing.md`](releasing.md)). The allocation budgets in
  `go/budget_test.go` depend on the Go toolchain and knkeditor versions, so a
  knkeditor bump may need a documented budget raise.

## New codes

Codes only ever grow (ADR-0019); these are new in 0.18.

| Area | Codes | Ticket |
|---|---|---|
| Spec | `invalid_setting` | #205 |
| Spec | `invalid_position` (was `virtual_table_row_field_type`), `reserved_accessor`, `invalid_config`, `search_without_text` | #209, #284 |
| Spec | `duplicate_blueprint` | #215 |
| Spec | `inapplicable_validation` | #313 |
| Spec | `duplicate_option_key` | #363 |
| Spec | `invalid_condition` — `reason` in `params` | #463 |
| Spec | `invalid_template` — `reason`, `line` and `column` in `params`; Go only | #565 |
| Resolved Spec | `missing_setting` — a choice Field's `options`, a `lookup`'s `source` | #366 |
| Resolve | `resolve_*` — cycle, fetch cap, depth cap, fetch failure, invalid Release | #212 |
| Value | `required`, `not_canonical`, `invalid_type`, `invalid_format`, `too_small`, `too_big`, `too_many_items`, `too_many_bytes`, `invalid_value` | #210, #284 |
| Value | `too_deep`, `missing_id`, `duplicate_id` | #211 |
| Value | `invalid_rich_text` — at the Field path plus knkeditor's pointer, knkeditor's code in `params.code` | #216 |
| Value | `unknown_command`, `invalid_ti_set` | #221 |
| Compute | `compute_timeout`, `compute_too_long`, `compute_failed` — a `Warning`'s `Code`, never an error | #564 |

`invalid_position` and `too_many_bytes` are the names #223 D7 settled on:
#209 and #210 shipped them as `position` and `too_large`, and #284 renamed
them before the freeze.

## Deprecations

### `@knkcs/fieldkit/rich-text-spec` — removed in 0.19

Every export of the subpath — `EditorSpec`, `EditorNodePlugin`,
`EditorNodeCategory`, `NodeOptions`, `EditorSpecEditor` and its props, and
`builtInEditorPlugins`/`builtInNodePlugins`/`builtInMarkPlugins` — is
`@deprecated` in 0.18 and is removed in 0.19 (ADR-0026, #223 D2a, #279).

It configured an editor in a way Text Types have replaced. **What replaces
it:**

- **The `text_type` setting.** A `rich_text` Field pins a **Text Type
  Release** in `settings.text_type` (#216); the Text Type itself is fetched
  once per resolution and carried in the Resolved Spec's `parts.text_type`.
  An `EditorSpec`'s `nodes` and `marks` have no counterpart on the Field —
  what a document may hold is the Text Type's.
- **knkeditor's vocabulary.** knkeditor owns the node and mark vocabulary that
  `EditorNodePlugin` and the built-in plugin arrays mirrored.
- **Generated option forms.** knkeditor generates the option forms that
  `EditorSpecEditor` and `EditorNodePlugin.settingsSpec` drew, and blueprinthub
  owns the Text Type Releases they edit.
- **`@knkcs/fieldkit/rich-text`** (#278), an opt-in subpath with a
  knkeditor-backed `rich_text` field that reads its Text Type from the
  Resolved Spec's `parts`. A Consumer opts in with `knkRichTextPlugin`
  (see [above](#knkcsfieldkitrich-text-278)); without it, the core
  renderer's `rich_text` field is read-only.

To migrate: stop authoring `EditorSpec`s, point each `rich_text` Field's
`text_type` at a Text Type Release that allows what the old `EditorSpec`
enabled, and drop the `/rich-text-spec` import.
