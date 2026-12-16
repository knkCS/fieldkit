# Annotate a node of a Title

As an Author, I want to fill in Reference Spec values on a law and annotation values on its parts, so that per-product data lives on the Title.

## Context

A top-level node of a Manipulation Tree is a law the Title holds. Its `values` follow the Reference Spec its target's Blueprint chooses (embedded, or a linked Blueprint Release such as the Verlegerdaten). A node below the top level can be given editorial details, such as a redaktioneller Titel, through the Field's node-level Reference Spec `annotation_spec`. This sets the Intent `annotate` (ADR-0033).

## Acceptance Criteria

1. A top-level node offers editing its Reference Spec values (the one its target's Blueprint chooses) in a drawer; saved values are stored in the node's `values`.
2. A node below a top-level node offers "editorial details" when the Field has an `annotation_spec`; saving at least one value sets the node to `annotate` with those values; clearing all sets it back to `include`.
3. An annotated node shows a mark, and read mode shows its annotation beside the Content's name.
4. Without an `annotation_spec`, the editorial details action is not offered.

## Evidence

Checked at commit `9c57c660c56c551929528980af8ad7ce53b964b6`. Tests were run with Vitest from a scratch copy of that commit (the sandbox cannot fetch the `@knkcms/knkeditor-*` devDependencies of the opt-in `/rich-text` subpath, ADR-0026). Every test named below passed there, and the full suite passed in CI's `check` job on the same commit (job 152937365274).

- AC1: In `src/publishing/fields/__tests__/manipulation-tree-field.test.tsx` "edits a top-level node's Reference Spec values into its values", "Edit values" opens the values drawer. Typing "Beck" into Verlag stores `values: {verlag: "Beck"}`, which `validateValue` accepts. In "labels the values action after the linked Reference Spec", a Blueprint whose linked Reference Spec is the Verlegerdaten offers "Edit Verlegerdaten" and stores into `values`.
- AC2: In "annotates a node with editorial details, and clearing them includes it again", "Editorial details" opens the annotation drawer. Saving "Vorwort" stores `intent: "annotate", values: {redtitel: "Vorwort"}`, and clearing it and saving gives back `intent: "include"` with no `values`. "annotates nothing on a default it was never given, and clears past a required Field" passed too.
- AC3: The same test shows the "Annotated" mark and the annotation "Vorwort" in the row. In "shows the annotation beside the name in read mode", read mode shows "Annotated" and "Vorwort · Einleitung" in the row of the Content's name.
- AC4: In "offers editorial details below the top level only, and none without annotation_spec", "Editorial details" is offered below the top level with an `annotation_spec`, not on a top-level node, and not at all without one.

## Shaped by

- knkCS/fieldkit#482: created
