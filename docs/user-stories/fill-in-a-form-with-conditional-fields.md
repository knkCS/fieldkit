# Fill in a form with conditional Fields

As a person filling in a form rendered from a Spec, I want a Field to show only while its Condition holds, so that I see and must fill only what applies.

## Context

A Field's Condition (`config.condition`) reads the value of one sibling in the same record: the data's root, a Group or Virtual Table row, a Block, a Fieldset's record or a Reference's values. The operators are `eq`, `neq`, `in`, `not_in` and `exists` (ADR-0032). `SpecForm` treats a Field whose Condition does not hold as it treats a `hidden` Field: it does not render it and does not require it. Whatever was typed into it stays in the form's state and in the submitted value. Read mode answers the same question from the Content's values.

## Acceptance Criteria

1. A Field whose Condition does not hold is not shown in `SpecForm`. When the controlling Field changes so that it holds, the Field appears without a reload. It disappears again once the Condition no longer holds.
2. A `required` Field whose Condition does not hold, left empty, does not block submitting the form. While its Condition holds, leaving it empty blocks submit with the required error at that Field.
3. A value typed into a conditional Field is shown again after its Condition stops holding and then holds again. It is part of the submitted value in between.
4. A Field whose controlling Field is hidden, by `hidden` or by its own Condition not holding, is not shown.
5. Each operator behaves as fieldkit ADR-0032's table states:
   - `eq`, `neq`, `in`, `not_in` and `exists` against a `select`;
   - `in` against a `checkboxes` controlling Field holding several Options;
   - every operator against an Unset controlling Field.
6. A Condition inside a Group row, a Block and a Fieldset reads its sibling in that row, Block or record. Two rows of one Group can therefore show different Fields.
7. Read mode shows a Field with a Condition only while the Condition holds against the Content's values.

## Evidence

Checked at commit `1ef63e48f61ec11a1c7a326a87260fd4a0c32426`. The screenshots come from the Storybook story `Renderer/SpecForm › Conditional Fields`, served on loopback and driven in headless Chromium: a `select` "Genre", a required "Abstract" with `eq article`, "Reviewed work" with `in [review]`, and "Note on the abstract" with `exists` on Abstract. The tests named below are in `src/renderer/spec-form/__tests__/spec-form-conditions.test.tsx`. They passed in a local Vitest run and in CI's `check` job on the same commit.

- AC1: Before a Genre is chosen, only Genre shows. After choosing Article, Abstract appears. After choosing Review, Abstract is gone and Reviewed work shows. Test: "hides an `eq` Field until its Option is chosen, and hides it again on another".
  ![Before choosing a Genre, only Genre shows](assets/fill-in-a-form-with-conditional-fields/ac1-before-choosing.png)
  ![With Article chosen, the required Abstract shows](assets/fill-in-a-form-with-conditional-fields/ac1-article-chosen.png)
  ![With Review chosen, Abstract is gone and Reviewed work shows](assets/fill-in-a-form-with-conditional-fields/ac1-review-chosen.png)
- AC2: Test "does not block submit with a required Field while hidden, and does while shown". With Review chosen, submit calls `onValid` with Abstract empty. With Article chosen, submit marks Abstract `aria-invalid` and `onValid` is not called again.
- AC3: In the browser, "Kept text" was typed into Abstract. Genre was switched to Letter, which hid Abstract, and then back to Article. Abstract showed "Kept text" again. Test "keeps a typed value while hidden, submits it, and shows it again" submits `{kind: "letter", abstract: "Kept text"}` while Abstract is hidden.
  ![After switching to Letter and back to Article, Abstract still holds "Kept text"](assets/fill-in-a-form-with-conditional-fields/ac3-value-kept.png)
- AC4: The chained "Note on the abstract" shows once Abstract shows and holds text, and it is gone while Abstract is hidden (browser run). Tests "hides a Field whose controlling Field is `hidden`" and "hides a Field whose controlling Field's own Condition does not hold".
  ![The chained note shows while Abstract shows and holds text](assets/fill-in-a-form-with-conditional-fields/ac4-chained-note.png)
- AC5: The suite "each operator in the form (ADR-0032's table)" has 14 cases for `eq`, `neq`, `in`, `not_in` and `exists` against a `select` holding a matching Option, another Option, or nothing (Unset). Unset makes `eq`, `in` and `exists` hide the Field and `neq` and `not_in` show it. Two more cases cover `in` against `checkboxes`: it holds once one of several checked Options is listed, and it does not hold for an empty selection.
- AC6: Tests "two rows of one Group show different Fields", "a Group row's Field does not read a root sibling of the same Accessor", "a Block's Field reads its Block's sibling" and "a Fieldset's Field reads its record's sibling".
- AC7: Tests "shows a conditional Field only while its Condition holds" and "reads a Group row's Condition against that row" (read mode). A left-behind value is not shown while its Condition does not hold. `src/renderer/spec-form/__tests__/reference-read.test.tsx` checks the same for a Reference's values.

## Shaped by

- knkCS/agent-control-plane#1421: created
