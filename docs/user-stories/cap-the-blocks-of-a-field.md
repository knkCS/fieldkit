# Cap the Blocks of a Field

As an Author, I want to set `min_items` and `max_items` on a Blocks Field, so that a Blueprint can say "at least" or "at most so many Blocks", "exactly one" among them.

## Context

A Blocks Field takes the two optional settings a Group and a Virtual Table have, `min_items` and `max_items`, with the same meaning and error codes (ADR-0032). The Catalogue lists them, so TS and Go validate them alike. `SpecForm` honours them: at `max_items` no Block can be added, and at `min_items` none can be removed. Setting both to 1 says "exactly one of these shapes".

## Acceptance Criteria

1. The Catalogue (`go/catalogue.json`) lists `min_items` and `max_items` as optional settings of `blocks`, each an integer of at least 0. `validateSpec` accepts them and reports a negative one as `invalid_setting`.
2. A Blocks value with fewer Blocks than `min_items` gives `too_small`, and one with more than `max_items` gives `too_many_items`. Both hold in TS and in Go, each covered by a conformance fixture.
3. In `SpecForm`, a Blocks Field holding `max_items` Blocks offers no way to add one, and one holding `min_items` Blocks offers no way to remove one.
4. The spec editor's Type settings of a Blocks Field offer `min_items` and `max_items`, as they are offered for a Group.

## Evidence

Checked at commit `1ef63e48f61ec11a1c7a326a87260fd4a0c32426`. Go's half rests on CI's `check` job, which passed on this commit (job 148882774347).

- AC1: `go/catalogue.json`'s `blocks` entry has `settings_schema.properties.min_items` and `max_items`, both `{"type":"integer","minimum":0}`, and neither is in a `required` list. In the TS probe, `validateSpec` gives `[]` for `min_items: 1, max_items: 1` and `invalid_setting` at `/bl/settings/min_items` for `min_items: -1`. Fixture `conformance/unreleased/validate-spec/blocks-caps.json` (negative and fractional caps) passed in both runners.
- AC2: In the TS probe, `max_items: 1` with two Blocks gives `too_many_items` at `/bl`. Fixture `conformance/unreleased/validate-value/blocks-caps.json` expects `too_small` at `/few` and `too_many_items` at `/many`. `src/schema/__tests__/conformance.test.ts` passed locally, and Go's `TestValidateValueCapsBlocks` and conformance runner passed in CI.
- AC3: The Storybook story `Fields/Blocks › Capped` (`min_items: 1`, `max_items: 1`, one Block) was rendered in headless Chromium. Its only buttons were the Block's own "Set string" controls and Submit: there was neither "Add block" nor a remove button. Tests in `src/renderer/fields/__tests__/blocks-field.test.tsx`, "capped by min_items and max_items (ADR-0032)": no add control at `max_items`, add offered again below it, no remove control at `min_items`, and the type picker closes once the last allowed Block is added.
  ![A Blocks Field capped at exactly one Block offers neither Add block nor remove](assets/cap-the-blocks-of-a-field/ac3-exactly-one-block.png)
- AC4: `src/editor/__tests__/blocks-settings.test.tsx` ("offer min_items and max_items for blocks/group, and save them") opens a Blocks Field's and a Group's Type settings in `SpecEditor`, types 1 into "Min items" and "Max items", saves, and gets `{min_items: 1, max_items: 1}` in the committed settings for both.

## Shaped by

- knkCS/agent-control-plane#1421: created
