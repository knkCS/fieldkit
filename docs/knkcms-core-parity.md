# Parity with knkCMS core field types

Where fieldkit's catalogue stands against the field types knkCMS core registers, and what each divergence would cost to close. Several ADRs argue from what core does — 0002, 0005, 0008, 0010 — and this is the table behind those arguments.

**Read on 2026-08-04** against fieldkit `6166953` (v0.14.0) and core at `internal/model/`, `pkg/model/`, `web/src/components/field-types/`. Read from source, never from documentation. Re-verify before acting; both repos move.

## How to re-verify

| What | Where |
|---|---|
| core registry | `internal/model/*/` — one `RegisterFieldType(X{})` per type; the id is each type's `ID()` |
| core settings the **backend** interprets | `type *Settings struct` in the same file |
| core settings the **frontend** interprets | `web/src/components/field-types/field-type-*/`, via `name="settings.<key>"` |
| fieldkit registry and settings | `src/schema/field-types/*.ts` |

Core stores `settings` as free-form JSON. A missing Go `Settings` struct does **not** mean "no settings" — it means Go ignores them and React reads them, so both columns matter. Two types below have settings in one place only.

**Counts: core 27, fieldkit 28, 21 ids shared** — `toc_reference` left fieldkit on 2026-08-04 (ADR-0010), taking a shared id with it, and `single_reference` arrived to keep the total at 27. `lookup` then arrived (ADR-0015) and is fieldkit-only: it has no core counterpart, and none is implied — a Source is whatever a Consumer registers, so core would register its own rather than gain a field type.

## A. Compatible — no work

| id | Settings |
|---|---|
| `boolean` `time` | none either side |
| `checkboxes` `radio` | `options` — an ordered `[{key, label}]` in fieldkit (ADR-0028); converting core's renames `value` to `label` |
| `select` | `options` as above, `multiple` — identical |
| `media` | `accept`, `max_items` — identical |
| `fieldset` | `blueprint`, `collapsible` — identical (ADR-0003) |
| `list` | `max_items_per_page` — identical (ADR-0005) |
| `virtual_table` | `blueprint`, `always_latest`, `max_records_per_page` — identical; fieldkit adds `min_items`/`max_items` and an embedded Row Spec (ADR-0017) |
| `code` `color` `markdown` | core free-form; fieldkit adds `language` / `default_color` / `placeholder` |
| `text` | `placeholder`, `prepend`, `append` — identical |

`virtual_table` is worth a note: core's Go struct also carries `fields`, an inline row schema. It is code-emitted only, core's config UI cannot edit it, and the derivation pipeline is instructed never to produce it. Fieldkit's editable surface has since grown past those three keys: ADR-0017 made a Row Spec either linked (`settings.blueprint`, as before) or **embedded** in the Field's own `children`, and the Spec editor authors both — so an embedded Row Spec is the shape core emits but cannot edit, and a spec authored in fieldkit may carry one. The caps `min_items`/`max_items` are fieldkit's too, shared with `group` (`row-array.ts`).

`media`, `select` and `virtual_table` matched from the start; `fieldset` and `list` were then built to match deliberately, both citing "so seeded specs migrate without a rewrite". That is the established pattern, and section B is worth holding to it.

## B. Divergent — candidates for change

Ranked by seeded data affected.

### B1. `rich_text` — two divergences, both blocking

| | core | fieldkit |
|---|---|---|
| editor config key | `settings.text_type` | `settings.editor_spec` |
| view mode values | `"default"` \| `"minimal"` | `"full"` \| `"compact"` |

**88 `rich_text` fields** across the two Boorberg derivations. In seeded SQL `view_mode` appears 32 times — 18 `"default"`, 14 `"minimal"`. **Neither value is legal in fieldkit.** Every seeded rich-text field needs a fieldkit change or a data migration.

A third spelling exists: core's `outline_tree` reads `settings.text_type_id`, and `title_scope` reads `settings.text_type`. fieldkit's `outline_tree` (publishing package, #220) spells it `text_type`, a Text Type Release Pin like `rich_text`'s.

### B2. `reference` — the settings nearly match; the value does not

| | core | fieldkit |
|---|---|---|
| settings | `blueprints`, `always_latest`, `max_items`, `max_depth`, `attributes`, **`max_items_per_page`**, **`children`** | `blueprints`, `max_items`, `max_depth`, **`pin_mode`**, `attributes` (a `Field[]` Spec, not a `string[]`) |
| value | flat `ContentReferenceFlat[]` with `ancestor_ids`, `parent_id`, `index`; attributes positional | nested `{ id, pin?, attributes?, children? }`; attributes keyed by Accessor |

The value divergence is settled, not open: **ADR-0008** chose fieldkit's nested shape because it makes an orphan unrepresentable, and core maps at its own save/load boundary. It is recorded here because a settings-only comparison makes `reference` look identical when the shapes behind it are not.

The settings row moved after the reading above. #63 rebuilt the plugin: `always_latest` is gone, and `attributes` is gone as a `string[]` — it returns as an Attribute Spec, `Field[]`, not a list of keys. `max_items` is now a pure cap that never changes the value's shape (ADR-0005). #65 then made the value genuinely nest — drag-and-drop, collapse, and a recursive Schema that keeps a branch through a parse — so `max_depth` now has depths to cap; #66 then enforced both caps, in the generated Schema and in the UI. #68 added `pin_mode`, which is what supersedes `always_latest`: core's boolean said "always latest" where fieldkit's three-valued setting says which *kind* of target a Pin points at, `"none"` being what the boolean's `true` meant. A mapper reads it to decide which of core's two columns to write. #67 then landed `attributes` as an Attribute Spec: typed Fields rather than core's bare strings, with values keyed by Accessor rather than positionally aligned to the settings array — so a mapper has to pair core's array positions with fieldkit's Accessors in both directions, and core's untyped string values have to be read as whatever type the Attribute Field declares.

**`max_depth` counts levels in both codebases**, which was verified from core's source rather than assumed: `web/src/components/field-types/field-type-reference/hooks/use-reference-field.ts` clamps its drag to `maxDepthSetting - 1 - relativeSubtreeHeight` over 0-based depths, and `add-reference-item.tsx` does the same. So `max_depth: 1` is a flat list on both sides and a stored Spec means the same thing after a migration. Fieldkit converts once, in `referenceDepthCeiling()`. Two divergences remain, both in core reading a cap with a falsy check: `maxDepthSetting ? … : …` makes core treat `max_depth: 0` as unset, and `(state?.items?.length ?? 0) >= (field?.settings?.max_items ?? 0)` disables core's add affordance on a field that set no `max_items` at all. Fieldkit reads both through `referenceItemCap()` / `referenceDepthCeiling()`, which keep unset, `null` and `0` apart.

Open: core's two extra settings keys. **46 `reference` fields** in the derivations.

### B3. `date` — different names, and two core-only concepts

| core | fieldkit |
|---|---|
| `min`, `max` | `min_date`, `max_date` |
| `enable` | `enable_range` |
| `locale`, `validity_role` | — |

`validity_role` is **in production data** — `published_date` ×2, `valid_from`, `valid_until` in the Boorberg legal_norm seed. It drives temporal validity, so it cannot simply be dropped: fieldkit needs it, or the concept needs relocating.

### B4. `section` — same id, opposite purpose

core declares `SectionSettings{ render_card bool }`; fieldkit has `orientation`. fieldkit's `section` is a layout marker whose `fieldComponent` returns `null`, and it expresses core's card intent as a separate `card` type (**ADR-0006**).

One finding worth acting on independently: `render_card` appears **only** in core's Go struct. No frontend code writes or reads it. It may be dead.

### B5. `group` — same id, different cardinality

fieldkit's `group` is repeatable (`min_items`/`max_items`, rows validated at `authors.1.name`). core's has no settings in either place and is a plain container. Confirm core's intent before assuming fieldkit is the odd one out.

### B6. `number` and `array` — fieldkit has settings, core has none

core has no Go struct and no `settings.*` reads for either. fieldkit offers `min`/`max`/`step`/`prepend`/`append` and `mode`/`keys`. Additive rather than conflicting, so nothing breaks — but core cannot author them.

### B7. `textarea`

fieldkit adds `rows`; core has `placeholder` only. Additive.

### B8. `FieldConfig` — core's is a strict subset

core: `name`, `api_accessor`, `required`, `instructions`. fieldkit adds `default_value`, `unique`, `localizable`, `hidden`, `read_only`, `condition` — and **ADR-0011** adds `locked_settings`.

Being a subset means core's stored specs load into fieldkit unchanged, which is what makes the preview in the [`blueprint-review` skill](https://github.com/knkCS/skills/tree/main/blueprint-review) work. It also means core cannot author the six extra keys, and `locked_settings` needs core to populate it for `pin_mode` to be safely frozen.

## C. core-only — not in fieldkit

| core type | Used in the 2 derivations | Settings |
|---|---|---|
| `title_data` | 0 (used in `migration/legal_norm/`) | `blueprint`, `title_blueprint`, `allow_default` |
| `title_scope` | 0 (used in `boorberg_conware_erfassung`) | `target_fields`, `text_type` |
| `ti_overlay` | 0 (whole `typesetting_instructions` track) | — (since 0.18.0 fieldkit's publishing package: `ti_set`, see below) |
| `outline_tree` | 0 | `blueprint`, `text_type_id` (`levels` retired from core) |
| `manipulation_tree` | 0 | `blueprints`, `replacement_blueprints`, `always_latest`, `max_items`, plus frontend-only `enable_validity_filtering`, `latest_release_strategy`, `max_items_per_page` |
| `template_text` | 0 (restricted to `generated_content` Blueprints) | `context_blueprints` |
| `toc_reference` | 0 | none the backend interprets, and no config UI — core addresses the type *by id* to expand a publication subtree |

**None has derivation-level demand.** All of them are knkCMS publishing machinery. **ADR-0002** first gave them to the Consumer; its amendment moves `manipulation_tree`, `outline_tree`, `ti_overlay` and `template_text` into fieldkit's opt-in publishing package after all, because blueprinthub and contenthub both need their Go side — `outline_tree` and `template_text` are there since #220, `manipulation_tree` since #219 and `ti_overlay` since #221 (see *Migrating core's publishing types* below), and `title_data` and `title_scope` go. For the rest, and **ADR-0010** established the corollary: fieldkit exports the parts to assemble a domain type rather than leaving each Consumer to build one from nothing.

`toc_reference` joined this list on 2026-08-04, and is the corollary's first user: core mints it with `createReferencePlugin({ id: "toc_reference", name: …, maxPerSpec: 1, availableIn: ["blueprint"] })` (since 0.18.0 `consumers: ["blueprint"]`, ADR-0022) and gets fieldkit's Reference Tree, browse drawer, count cell, settings editor and Zod schema. The other five still have to be written by hand.

### Migrating core's publishing types (0.18.0)

The publishing package's types keep core's type ids but not always its shapes. What a mapper does at core's save/load boundary, per type — each a Spec or data migration, since the settings are strict (ADR-0018) and the data contract only grows (ADR-0019):

**`outline_tree`** (#220)

| | core | fieldkit |
|---|---|---|
| settings | `blueprint` (a Blueprint id), `text_type_id` (a Text Type id); older Specs `levels` | `blueprint` — a **Blueprint Release** Pin, inlined as the Field's `children` by Resolve; `text_type` — a **Text Type Release** Pin, stored in the Resolved Spec's `parts` (ADR-0020). `levels` and `text_type_id` are `unknown_setting` |
| value | nested nodes `{kind, …fields, source?, generated?, overridden?, children?}`, a node's Fields spread onto the node itself | nested nodes `{_id, values?, origin?, overridden?, source?, children?}`: an `_id` unique across the whole tree (ADR-0023), the node's Fields — `kind` among them — keyed by Accessor in `values`, the TOC-generation keys beside them (#286), the branch in `children`. The node is strict: any other key is `invalid_value` |

Migrating a Spec: point `blueprint` at a Release of the outline Blueprint, rename `text_type_id` to `text_type` and point it at a Text Type Release, and drop `levels` (the node types live in the Blueprint's `kind` select now). Migrating a value: move every key but `children` and the three TOC-generation keys into `values`, map those three as below, and mint an `_id` per node (TS `mintMissingIds` on load, Go `MintIDs` for importers — deterministically, through `outline_tree`'s `TypeCode.MintIDs`).

core's TOC-generation keys are reserved scaffolding for a generator core never built (a Blueprint may not declare them; nothing in core reads them). contenthub keeps the generation logic; fieldkit holds the keys on the node, compares and merges each as a field of it, and reads none:

| core | fieldkit | mapping |
|---|---|---|
| `generated: true` | `origin: "generated"` | the generator produced the node |
| `generated: false` | `origin: "manual"` | the node was not generated — authored or imported |
| `generated` absent | `origin` absent | nothing said |
| `overridden: true` | `overridden: true` | an editor changed a generated node, so regenerating keeps it |
| `overridden: false` or absent | `overridden` absent | not overridden. `false` is a value (ADR-0021), not Unset, so fieldkit stores it as written rather than canonicalising it away — but it means what absent means and would show as a change beside an absent one, so a mapper writes `overridden` only when it is `true` |
| `source: "<content id>"` | `source: "<content id>"`, unchanged | the Content the node stands for — core's importer fills it from the legacy XML's back-references (`refIdTemplate`), and generation will derive a node from it. It is a provenance link, not a kind of origin, so it keeps its own key. A bare id: fieldkit yields no Content Graph edge for it |
| `source: null` or absent | `source` absent | Unset (ADR-0021) |

Why `text_type` is a Pin rather than a bare id: the export service stamps the outline's rich text with it, so a Blueprint Release must carry the Text Type it was cut with, not follow a moving one — the same reasoning that made `rich_text.text_type` a Release Pin (#216). The node Fields sit in the `reference_spec` Position — a node is filled in a drawer, as a Reference's values are — so a node holds no container, no Marker and no tree of its own.

**`manipulation_tree`** (#219)

| | core | fieldkit |
|---|---|---|
| settings | `blueprints` (Blueprint ids), `replacement_blueprints`, `always_latest`, `max_items`; frontend-only `enable_validity_filtering`, `latest_release_strategy`, `max_items_per_page` | a Reference Field's: `blueprints: [{blueprint, spec_blueprint?}]` (a linked Reference Spec per Blueprint, a Blueprint Release Pin), the embedded Reference Spec `spec`, `pin_mode` (`none` \| `release`); the tree's `max_items` (every node at every level) and `max_depth`; `replacement_blueprints` (Blueprint ids, picker advice for a replace's `with`); and `annotation_spec`, the node-level Reference Spec an `annotate` node's values follow. Everything else is `unknown_setting` |
| value | `{includes, manipulations, nodes, events}` — flat `nodes` with `parentId`/`position`, `contentRefId`, `releaseId` (null = latest), `nodeType` (`added` \| `original` \| `replaced`), and `manipulations` with `op` (`exclude` \| `add` \| `move` \| `replace`), `mode`, `status`, `targets`/`with` | a Reference Tree (ADR-0008, amended) whose nodes are `{_id, id, intent, pin?, values?, with?, mode?, covers?, origin?, moved?, children?}` (ADR-0033): `intent` one of `include`, `exclude`, `replace`, `annotate`; `with: {id, pin?}` on a `replace` only; `mode` — `itemWithChildren` (absent), `itemOnly`, `childrenOnly` — on an `exclude` or `replace` only; `values` on an `include` (against the Reference Spec its target's Blueprint chooses), a `childrenOnly` `exclude` or `replace` (the same Spec: the node counts as included) or an `annotate` (against `annotation_spec`) only; `covers` on a `replace` only, the `_id`s of the run's other nodes in reading order (depth-first), each an `exclude` with `itemWithChildren` after it with no visible node between, none covered twice; `origin` `toc` or `manual`; `moved` `true` only. Nesting is containment, as a Reference Tree's is |

Migrating a Spec: turn `blueprints` into `[{blueprint}]` entries (adding a `spec_blueprint` where a Blueprint has per-product data, contenthub ADR 0007), map `always_latest: true` to `pin_mode: "none"` and `false` to `"release"`, keep `replacement_blueprints` and `max_items`, and drop `always_latest` and the three frontend-only keys — they are `unknown_setting` now. A `redtitel`-style annotation becomes Fields of `annotation_spec`.

Migrating a value is contenthub's, at its cutover, because core stores the engine's *input* (includes and manipulations) beside its *output* (nodes), and fieldkit keeps one tree: nest `nodes` by `parentId`, ordered by `position`; each node's `contentRefId` becomes `id` and `releaseId` its `pin` (absent for null — but contenthub ADR 0009 pins every expanded node); an `original` or `added` node is an `include`, its `nodeType` becoming `origin` — `original` → `toc`, `added` → `manual`; each applied `exclude` manipulation marks its target node `exclude` with the manipulation's `mode` as it is (`itemWithChildren`, `itemOnly`, `childrenOnly` — the names are core's; a `childrenOnly` node keeps its Reference Spec values and its children stay as they are, the mode leaving them out); each `replace` marks the first of its `targets` `replace` with its `with` and `mode`, and a run — core's `targets` beyond the first, including those its import gathered past a parent's end with `levelsUp` — becomes that node's `covers`, the `_id`s of the other targets in reading order, each of them marked `exclude` (`itemWithChildren`) so that a reader ignoring `covers` still leaves them out; and `move`s are already reflected in the nodes' places — a moved `original` node carries `moved: true`. `events`, `status`, `appliedEffect`, `gapHint` and the import passthrough keys have no place in the value; an unresolved manipulation has no node to live on and stays with contenthub. Mint an `_id` per node — TS `mintMissingIds` on load, Go `MintIDs` for importers — since core's node `id` is a row id rather than fieldkit's, and one Content may appear twice.

**`template_text`** (#220)

| | core | fieldkit |
|---|---|---|
| settings | `context_blueprints` (Blueprint ids), maintained on the `template` Field and read through by its `template_two`/`template_many` siblings | `context_blueprints`, a list of non-blank Blueprint ids — not Pins: they steer an editor's placeholder picker, and nothing reading the Content needs them resolved. The sibling read-through stays core's |
| value | a Go `text/template` source string | the same string, unchanged. Whether it parses, and what it may name, is the rendering service's check (core's `ValidateTemplateText`), not fieldkit's |

No migration: core's Specs and values load as they are. It has no text — a template's source is not what a reader searches — and sits at the root only; that its Blueprint be a generated Content's is the Consumer's Policy.

**`ti_overlay`** (#221)

The value is **not core's**. Per contenthub ADR 0012 typesetting instructions are ordinary Title saves, so the value is flat: `{entries: [{_id, content, pin?, anchor, command, params?, source, notes?}]}`, and the Field pins a Typesetting Instruction Set Release in `settings.ti_set`, carried in the Resolved Spec's `parts.ti_set`. What a mapper does:

- **Removed keys.** `published`, `drafts`, and each revision's `label`, `base_revision_id`, `oasys_response`, `created_at`, `created_by` are gone, and so is each entry's stored `status` (active / unresolved / orphaned is found by resolving the anchor when reading). The value is a strict object, as is each entry: a leftover key is `invalid_value`. Keep the entries of `published`; drafts are Revisions on the Title's Branch, not part of the value.
- **`id` is `_id`.** An entry's id is its row `_id` (ADR-0023) — unique within the value, at most 64 UTF-16 code units — and there is no second id. Rename core's `id` to `_id`.
- **The anchor is knkeditor's inline anchor** `{node, offset, before?, after?}`: `node` the innermost text block's id, `offset` in Unicode code points, `before`/`after` at most 20 code points each and absent when empty (ADR-0021 — a host handing an anchor to knkeditor, whose decoder wants both strings, supplies `""`). Core's `{kind, content_id, block_id, char_offset_in_block, fingerprint, …}` is converted at the Cutover (knkcms/knkeditor#587); fieldkit validates the shape only, and resolving an anchor is knkeditor's.
- **`content` names the Content anchored into** (#281, decision D3 on #223). The anchor names a rich-text node, not the Content holding it, so every entry carries a **required** `content` — a Content id — and an optional `pin`, the Release of that Content it was placed in (absent: the Release In Force). Core keeps the Content in the anchor (`content_id`); the Cutover fills `content` from the Content core anchored into, and `pin` where core recorded a Release. An entry without `content` is `required`. Being required, the key could only be added before the data contract froze (ADR-0024).
- **`params`** is a record of strings, **`source`** `editor` or `oasys`, **`notes`** a string; empty ones are stored absent.
- **Commands** are codes of the pinned TI Set. Go's `ValidateResolvedValue` reports a code the Set does not offer as `unknown_command`; fieldkit reads only `instructions[].code` of a TI Set (`invalid_ti_set` otherwise), and whether a command's `params` fit it is left to the TI Set's owner.
- **One `anchor` edge per entry, no text.** As contenthub ADR 0012 has it, each entry is a Content Graph edge: kind `anchor` (Go `EdgeAnchor`, TS `ANCHOR_EDGE_KIND`), at the entry's path, its target contenthub ADR 0009's Anchor — `{content, pin?, anchor: node}`. An entry naming no Content or no node yields none.

## D. fieldkit-only

`blocks`, `card`, `email`, `lookup`, `slug`, `url` — unreachable from an xml-to-blueprint derivation today. `email`/`url`/`slug` are plausible future core additions; `card` is entangled with B4. `lookup` is different in kind: it is not a core type waiting to be matched, because what it points at is whatever Source a Consumer registers (**ADR-0015**), so core would register Sources rather than grow a field type.

## Decided — do not re-open

| Question | Decision |
|---|---|
| Should `fieldset` store its children? | No — adapter-backed, resolved via `resolveSpec()` (**ADR-0003**, **ADR-0004**) |
| Should `list` be an `array` mode? | No — separate type; one `field_type` must not span incompatible value shapes (**ADR-0005**) |
| Should `section` carry a `render_card` flag? | No — `card` is its own marker (**ADR-0006**) |
| Should fieldkit emit core's flat reference value? | No — nested shape; core maps at its boundary (**ADR-0008**) |
| Should the reference picker know about status/assignee? | No — the adapter describes its filters and columns as Specs (**ADR-0009**) |
| Should fieldkit keep `toc_reference`? | No — it moved to the Consumer on 2026-08-04; fieldkit exports `createReferencePlugin()` (**ADR-0010**) |
| Who decides a setting is unsafe to change? | The Consumer, via `locked_settings` (**ADR-0011**) |
| Should a pointer at another service's row be a Reference? | No — `lookup`, keyed by Source, storing a bare id (**ADR-0015**) |

## Pending decisions not yet in code

None outstanding — the last of them, `locked_settings`, landed on 2026-08-04.

**Landed since this was written:** `single_reference` (ADR-0008), which holds `Reference | null` and which core has no counterpart for; `toc_reference`'s removal (ADR-0010), which put shared at 21 and core-only at 6 exactly as predicted; and **`locked_settings`** (ADR-0011) on `FieldConfig` — the config panel disables each frozen control and shows the Consumer's reason beside it, and the write is dropped even when a settings component never checks the list. Core still has to populate it before `pin_mode` is frozen anywhere real.

## Two framing questions

1. **Which direction is authoritative?** Every divergence in B closes by changing fieldkit *or* by changing core plus migrating seeded data. B1 and B3 have live data behind them, so those cost money either way. Note that `fieldset` and `list` were both closed by fieldkit adopting core's keys — if that is the standing convention, most of B answers itself.
2. **How far does "generic" go?** With `list` and `fieldset` shipped and `toc_reference` gone, the boundary ADR-0002 drew is holding. The six in section C are the test of it: plugin extension point, or built-in types? `toc_reference` shows the extension point can be made cheap — but only because a reference tree was already there to export.

## Caveats

- Usage counts come from `boor/general/docs/blueprints/` only — the two xml-to-blueprint derivations. The hand-written tracks under `migration/` use more, notably `title_data` and `ti_overlay`. Count those before prioritising.
- `render_card` being dead (B4) is a finding, not a decision.
