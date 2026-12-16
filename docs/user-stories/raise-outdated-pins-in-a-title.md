# Raise outdated Pins in a Title

As an Author, I want outdated Pins marked and raised in the form, so that the Title stays current.

## Context

The reference Adapter's optional `outdatedPins` tells which of a Manipulation Tree's Pins have a newer Release, and proposes one for each. The field asks it in batches, once for each distinct Content and Pin; a Gap has no Pin to ask about. It marks the nodes named and counts them in the toolbar. "Raise all" re-pins them in the form, and nothing is saved until the Author saves.

## Acceptance Criteria

1. When the Adapter offers `outdatedPins`, each node it names shows a "newer Release" mark, and the toolbar shows how many there are.
2. "Raise all" sets each named node's Pin to the Pin the Adapter proposed, as an unsaved change of the form.
3. Without `outdatedPins`, no mark and no toolbar action appear.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). Every test named below passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274).

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx` "marks the nodes the Adapter names, and shows their count", the two named nodes carry the "Newer release" mark and the toolbar shows "2 with a newer release". Each Pin was asked once, and the Gap was never asked. "marks them and counts them in read mode, with no action" passed as well. The `Edit` story shows the same marks and count.
  ![Nodes with a newer Release marked, the count above the tree and Raise all](assets/raise-outdated-pins-in-a-title/ac1-newer-release.png)
- AC2: In "raises every named Pin in the form value, and the marks go", "Raise all" sets the named nodes' `pin` to the proposed Pins (`author-1-r3`, `article-2-r2`) in the form's value and leaves every other node as it was. The marks and the button go, and `validateValue` accepts the result. Nothing is saved by it: the field only writes the form's value.
- AC3: "shows neither marks nor the action without outdatedPins" finds no `data-mark="outdated"`, no "Raise all" and no "with a newer release". "offers no outdated counter without outdatedPins" passed too.

## Shaped by

- knkCS/fieldkit#482: created
