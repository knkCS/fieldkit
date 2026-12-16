# Replace parts of a Title

As an Author, I want to replace a node or a run of nodes by another Content, so that a Title shows an alternative or an NA-Vermerk.

## Context

A node of a Manipulation Tree is replaced by giving it the Intent `replace`, a mode and `with`, the pinned Content that stands in its place (ADR-0033). One `replace` can stand for a contiguous run of nodes: it lists the others' `_id`s in `covers`, and each covered node is itself `exclude`/`itemWithChildren`, so a reader that ignores `covers` still leaves them out. The replace drawer picks from the Field's `replacement_blueprints`. The reference Adapter's optional `previewReplacement` lets it show what will be printed.

## Acceptance Criteria

1. "Replace" on a node opens a drawer whose picker offers only Contents of the Field's `replacement_blueprints`, with a Pin chosen from `listPinTargets`.
2. For a node with children, the drawer offers the modes `itemOnly`, `itemWithChildren` and `childrenOnly`; the saved node holds `intent: replace`, the mode and `with`.
3. Replacing a contiguous selection of nodes saves the first as `replace` with `covers` listing the others' `_id`s in reading order, and each other as `exclude` with `itemWithChildren`.
4. Editing a replacement can swap its Content and extend or shrink its coverage by the neighbouring node above or below, also across a parent's end.
5. "Undo replacement" asks for confirmation and then sets the replaced node and every covered node back to `include`.
6. When the Adapter offers `previewReplacement`, the drawer shows its rendered result for the chosen Content and coverage; without it, no preview step appears.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). Every test named below passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274).

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx` "offers only the replacement Blueprints, Save disabled until a Content is chosen", "Replace" opens the replace drawer. Its picker's search was asked with `blueprintIds: ["author"]` (the Field's `replacement_blueprints`), and the Pin step offers the Releases from `listPinTargets` ("Spring release"). Save stays disabled until a Content is chosen, and the saved node is `replace` with `with: {id, pin}`.
- AC2: In "offers the three modes on a node with children, and saves the one chosen", the drawer offers "This node and its children", "This node only" and "Its children only". Choosing the last stores `intent: "replace", mode: "childrenOnly", with: {...}`. For a leaf no mode is offered.
- AC3: In "replaces a contiguous selection as one replace with covers", two adjacent selected nodes (across a parent's end) give "Replace 2 selected". The first is saved as `replace` with `covers: ["n-author-2"]` and the second as `exclude`/`itemWithChildren`, and `validateValue` reports nothing. "offers no run replace for a selection that is not contiguous" passed too.
- AC4: "edits a replacement: swaps its Content and extends and shrinks what it covers" passed. "Edit replacement" extends below past the end of the parent, swaps the Content to Grace Hopper (stored `with` and `covers`), then shrinks from below, which brings the covered node back to `include` and drops `covers`. Extending above and shrinking at either end are covered by `src/publishing/fields/__tests__/manipulation-tree-model.test.ts` "extends by the neighbouring row, also past a parent's end" and "shrinks by the first or last node, never to nothing".
- AC5: In "undoes a replacement after a confirmation", Cancel leaves the value unchanged. Confirming "Undo replacement" sets the replaced node and the covered node to `include`, without `mode`, `with` or `covers`.
- AC6: In "shows the Adapter's preview of the replacement, and no preview step without it", the drawer shows "NA: author-2" from `previewReplacement`, which was called with `{with: {id: "author-1", pin: "author-1-r2"}, covers: [{id: "author-2", pin: "r"}]}`. Without the method, no "Preview" appears.

## Shaped by

- knkCS/fieldkit#482: created
