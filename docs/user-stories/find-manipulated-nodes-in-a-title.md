# Find manipulated nodes in a Title

As an Author, I want to see and filter what a Title manipulates, so that I keep track in a large Title.

## Context

Above a Manipulation Tree, counters show how many nodes are left out, replaced, annotated, a Gap, or (when the Adapter offers `outdatedPins`) outdated. A counter filters the tree to the nodes it counts and their ancestors. While the tree is filtered, nodes cannot be dragged or inserted. Find, the Reference Tree's search in the label row, locates a node by the name its row shows and reveals it (Reveal), also within a filtered tree.

## Acceptance Criteria

1. The tree shows counters for left-out, replaced, annotated, Gap and outdated nodes.
2. Clicking a counter shows only the nodes it counts and their ancestors; clicking it again shows the whole tree.
3. Find locates a node by its Content's name and reveals it.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). Every test named below passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274).

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx` "counts each kind of manipulated node", for both edit and read mode, the counters read "2 left out", "1 replaced", "1 annotated", "1 with a Gap" and "1 with a newer release". The `Edit` story shows the counter row.
  ![The counters above the tree](assets/find-manipulated-nodes-in-a-title/ac1-counters.png)
- AC2: In "filters to the counted nodes and their ancestors, and back", for both edit and read mode, "left out" shows only `[Cats of the world, Dogs of the world, Kittens]` and the counter is `aria-pressed`. Another counter swaps the filter, and clicking the same counter again restores all 8 rows. `filteredManipulationRows` in `src/publishing/fields/__tests__/manipulation-tree-model.test.ts` ("keeps the counted rows and their ancestors, in tree order") passed too.
- AC3: In "finds a node by name in a folded tree and reveals it", typing "Content 27" into Find opens the folds above that row and marks it `data-revealed="true"`. "finds a node by name inside a filtered tree, among what it shows" passed as well.

## Shaped by

- knkCS/fieldkit#482: created
