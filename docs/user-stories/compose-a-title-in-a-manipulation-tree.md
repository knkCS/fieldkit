# Compose a Title in a Manipulation Tree

As an Author of a Title, I want to add, insert, move and remove the Contents of a Title's Manipulation Tree, so that I compose the Title without core.

## Context

A Title's composition is held in a `manipulation_tree` Field, part of the opt-in publishing package. The field renders through `SpecForm` once a Consumer passes `publishingFieldTypes` among its plugins. It is built on the Reference Tree's renderer: folds, Find, insert strips, drag by pointer and keyboard, and windowed rows. Every node is pinned and carries an Intent (ADR-0033). A node expanded from a law's table of contents (`origin: toc`) is left out, never deleted. The reference Adapter's optional `toc` expands an added Content, and `listPinTargets` offers the Releases a node can be pinned to.

## Acceptance Criteria

1. A `manipulation_tree` Field rendered through `SpecForm` with the publishing field types shows an editable tree, not the value as JSON.
2. Adding a Content through the picker offers only Contents of the Field's `blueprints` and no Content already at the top level of the tree.
3. When the reference Adapter offers `toc`, an added Content arrives with its whole table of contents as children, each node with the Pin the Adapter returned, `intent: include` and `origin: toc`; without `toc`, it arrives as a single node.
4. A node the Adapter returned without a Pin is marked as a Gap in the tree.
5. Inserting between two rows places the new node at exactly that place and depth, not at the end of its parent.
6. Top-level nodes and nodes added by hand can be reordered by pointer and by keyboard; a node added by hand inside a law carries `origin: manual`.
7. A node with `origin: toc` can be moved to another place, also under another top-level node; it then carries `moved: true` and shows a "moved" mark; the action "back to original place" removes `moved`.
8. A node with `origin: toc` offers no delete action; a top-level node and a node with `origin: manual` can be deleted, after a confirmation when nodes below carry an `exclude`, `replace` or `annotate`.
9. Each node shows the label of its Pin from `listPinTargets` and offers to change it to another target.
10. Read mode shows the tree with every mark (mode, moved, Gap, replacement, annotation) and no editing action.
11. With a tree of 10,000 nodes, only the visible rows are in the DOM, and the first render stays within the budget the Task's test fixes.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest (`--testTimeout=30000 --retry=1`) from a scratch copy of that commit: `npm ci` cannot fetch the `@knkcms/knkeditor-*` devDependencies from GitHub Packages in the verification sandbox, and those serve only the opt-in `/rich-text` subpath (ADR-0026). All 66 tests of `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx` passed, as did the full suite in CI's `check` job on the same commit (job 152937365274). Screenshots come from the Storybook stories `Publishing/Manipulation Tree` (built from the same commit) in headless Chromium.

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx`, the test "shows the value as a tree, not as JSON" renders rows at depths 0/1/1/0 and finds no textbox. In the `Edit` story, the tree has grips, row menus, Pin choices and "Add content".
  ![A Manipulation Tree in SpecForm: an editable tree with marks, counters and actions](assets/compose-a-title-in-a-manipulation-tree/ac1-editable-tree.png)
- AC2: In "offers only the Field's Blueprints and none of the top-level Contents", the picker lists a Content that sits below a law and leaves out the top-level ones. The Adapter's search was asked with `blueprintIds: ["article"]` and `excludeIds` naming the top-level Contents.
- AC3: In "adds a Content with its table of contents when the Adapter offers toc", the stored root is `include` with the Adapter's Pin, and its children are `include`, `origin: toc`, with the Pins returned (none where none was returned) and distinct `_id`s. In "adds a single node when the Adapter offers no toc", the value is exactly `{_id, id, intent: "include"}`. `src/publishing/fields/__tests__/manipulation-tree-model.test.ts` "expands a table of contents…" also passed.
- AC4: "marks a node without a Pin as a Gap" shows "Gap" on the pin-less row only. The screenshot for AC1 shows the Gap mark on "Catalogues explained".
- AC5: "inserts between two rows at exactly that place and depth" uses the insert strip between a law's two paragraphs: the new node lands second among them, `include`, `origin: manual`. "inserts a Content with its table of contents at the place and depth chosen" and "never re-parents a toc node…" passed too.
- AC6: For the keyboard, "reorders top-level nodes by keyboard" passed, and so did "moves a manual node without marking it" (a manual node reordered by keyboard inside its law). For the pointer, in the `Edit` story, a pointer drag over Chrome DevTools (mouse pressed on Grace Hopper's grip, moved above Cats of the world, released) changed the row order from `[Cats of the world, Dogs…, Catalogues…, Ada Lovelace, Grace Hopper]` to `[Grace Hopper, Cats of the world, …]`, and the form shows the unsaved-change dot. The insert test for AC5 shows that a node added by hand inside a law carries `origin: manual`, as does `src/publishing/fields/__tests__/manipulation-tree-model.test.ts` "is manual where an Author placed it below the top level".
  ![After a pointer drag, Grace Hopper is the first top-level node](assets/compose-a-title-in-a-manipulation-tree/ac6-pointer-reorder.png)
- AC7: "marks a toc node moved within its law, and shows the mark", "moves a toc node under another law, marking it moved" (`moved: true` under the second law) and "sends a moved node back to its original place, removing the mark" (the "Back to original place" menu item takes `moved` off and the mark goes) all passed.
- AC8: In "offers delete on a top-level and a manual node, and none on a toc node", a toc node's menu has "Leave out" and no "Delete", and deleting a manual node and a top-level node removes them. In "confirms a delete when manipulations hang below", a dialog says nodes below are "left out, replaced or annotated": Cancel keeps the value, and confirming deletes.
- AC9: In "shows each node's Pin label and changes it through listPinTargets", the Release button reads "Spring release", `listPinTargets` was asked `{contentId: "article-1", mode: "release"}`, and choosing "Launch" stores pin `article-1-r1`.
- AC10: "shows the marks in read mode, and no action" shows "Left out · this node only", "Moved", "Annotated", "Gap" and "Replaced", with no "Actions for", "Release of" or "Reorder" button and no "Add content". The `Read` story, which holds no moved node, shows the other marks ("Left out · this node only", "Gap", "Annotated", "Replaced", plus "Newer release") and none of those actions. Only the test shows the "Moved" mark in read mode.
  ![Read mode: the mode, Gap, annotation and replacement marks (no moved node in this story), and no grips, menus or Add content](assets/compose-a-title-in-a-manipulation-tree/ac10-read-mode-marks.png)
- AC11: "ManipulationTreeField with 10,000 nodes › mounts only the visible rows and renders within the budget" passed (9.1 s in this run): it mounts at most 60 rows and stays under the test's 15,000 ms first-render budget.

## Shaped by

- knkCS/fieldkit#482: created
