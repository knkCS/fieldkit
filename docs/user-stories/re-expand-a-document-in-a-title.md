# Re-expand a document in a Title

As an Author, I want to re-read a law's table of contents into the Title, so that the Title follows the law's new Release.

## Context

Re-Expansion reads a document root's table of contents again, through the reference Adapter's optional `toc`, at the Pins the host chooses now. The result goes into a Manipulation Tree that already holds that root (ADR-0033). It is a pure function in the publishing schema layer (`reexpandManipulationTree`). Nodes are matched by Content id and occurrence within the law, and the function answers the new tree together with a diff. The field shows that diff in a dialog, and nothing changes until the Author confirms.

## Acceptance Criteria

1. A top-level node, when the Adapter offers `toc`, offers "re-read table of contents"; the toolbar offers it for every top-level node at once.
2. Before anything changes, a dialog lists the nodes that are new, removed, moved by the new table of contents, and re-pinned, and every manipulation that loses its target; cancelling leaves the value unchanged.
3. After confirming, matched nodes keep their `_id`, Intent, mode, `values`, `covers` and `moved`, and take the new Pin; new nodes are `include` with `origin: toc`; vanished nodes are gone and removed from any `covers`.
4. A node with `moved: true` keeps its current parent and position; when that parent is gone, it ends up at the end of its law.
5. A node with `origin: manual` inside the law stays under its parent when that parent still exists, else at the end of its law.
6. New children under a `childrenOnly` or `itemWithChildren` node show as left out without further action.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). Every test named below passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274). The 28 tests of `src/publishing/__tests__/manipulation-tree-reexpand.test.ts` (the pure function) passed as well.

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx`, "re-reads every law from the toolbar" uses "Re-read all tables of contents" to ask `toc` for both top-level Contents. "offers re-reading on a law only, not on a node below it" offers "Re-read table of contents" on a law's menu only, and "offers no re-reading without toc" shows neither the toolbar button nor the menu item without `toc`.
- AC2: In "shows the diff before anything changes; cancelling leaves the value", the dialog's sections list the added node (Ada Lovelace), the removed one (Dogs of the world), the moved one (Catalogues explained), the re-pinned one ("Grace Hopper: author-2-r1 → author-2-r9") and the lost manipulation ("Dogs of the world: Left out"). The value is unchanged while the dialog is open and after Cancel.
- AC3: "applies the re-expanded tree on confirming, and the result is valid" passed: the matched nodes keep their `_id`s with the new Pins, the new node is `origin: toc`, and `validateValue` reports nothing. In `src/publishing/__tests__/manipulation-tree-reexpand.test.ts`, these passed: "keeps a matched node's _id, Intent, mode, values, covers and moved, and takes the new Pin", "adds new nodes as include, origin toc, with the host's Pin", "removes vanished nodes and reports the manipulations they held as lost", "takes a vanished node out of every covers" and "drops covers when every covered node vanished".
- AC4: In `src/publishing/__tests__/manipulation-tree-reexpand.test.ts`, "keeps a moved node at its parent and position, though its table of contents puts it elsewhere", "keeps a moved node after the sibling before it" and "puts a moved node at the end of its law when its parent is gone" passed.
- AC5: In `src/publishing/__tests__/manipulation-tree-reexpand.test.ts`, "keeps a manual node under its parent while it exists, after the sibling before it" and "puts a manual node at the end of its law when its parent is gone" passed.
- AC6: In `src/publishing/__tests__/manipulation-tree-reexpand.test.ts`, "leaves a new child under a childrenOnly node to its parent's mode, untouched" and the same case for itemWithChildren passed: the new child is `include` under the left-out parent and drops out of `asPrinted`. `src/publishing/fields/__tests__/manipulation-tree-model.test.ts` "greys a left-out node and its branch" and the field test "greys a left-out node and its branch, with its mode" show such a child greyed as left out.

## Shaped by

- knkCS/fieldkit#482: created
