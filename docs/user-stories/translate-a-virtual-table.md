# Translate a Virtual Table

As a Consumer of fieldkit, I want every string of the Virtual Table and of the Reference cells taken from SpecForm's labels, so that the form speaks the Consumer's language.

## Context

A Consumer hands `SpecForm` its strings through `labels.fieldTypes`, keyed by field-type id. The Virtual Table reads its strings under `virtual_table` (`VirtualTableLabels`). The `reference` and `single_reference` cells, and the popover of a count, read theirs under their own type ids (`ReferenceCellLabels`). Any key left out falls back to English, which stays in fieldkit. This closes fieldkit#306.

## Acceptance Criteria

1. Every string a `virtual_table` Field shows in either mode is taken from `labels.fieldTypes.virtual_table` and falls back to English when a key is absent. That covers its row count, its empty-state line, "Add row", the drawer titles "Add row", "Edit row" and "View row", the "Actions" and "Issue" column headers, and the row actions' accessible names.
2. The count words of the `reference` and `single_reference` cells and the popover's "Edit" are taken from those types' field-type labels, with English fallbacks.

## Evidence

Checked at commit `9e1c957d54bf8fa5ad31a062d888401c5d6e4e44`. `npm run test:gate` ran the whole suite. `src/renderer/fields/__tests__/virtual-table-labels.test.tsx` (9), `virtual-table-read.test.tsx` (12), `src/table/cells/__tests__/reference-cell-labels.test.tsx` (5) and `reference-cell-popover.test.tsx` (10) passed. A QA test file outside the worktree, run with the repository's Vitest, checked the popover's "Edit" label.

- AC1: In edit mode, German labels gave "Keine Zeilen.", "Zeile hinzufügen", "Aktionen", "Zeile 2 bearbeiten", "Zeile 1 löschen", the drawer titles "Zeile bearbeiten" and "Neue Zeile", and the "Problem" header after a failed submit. The cell counted "2 Zeilen". In read mode, labels gave "Keine Zeilen", "Aktionen", "Zeile 1 ansehen" and the drawer heading "Zeile ansehen". "keeps the English where a key is not given" passed ("Add row", "Actions", "Edit row 1", "Delete row 1" beside a German `empty`), and "shows the English without labels, in both modes" passed ("No rows yet.", "View row 1").
- AC2: "word the count in a SpecDataTable under a provider, each under its own type" passed: "3 Referenzen" and "1 Verweis". "word the count inside SpecForm, in a Virtual Table's column" passed, and so did "keep the English outside any provider" and "keep the English for a key not given". The QA check found that `labels.fieldTypes.reference` `{edit: "Bearbeiten", countPlural: "Referenzen"}` gives a "2 Referenzen" button whose popover offers "Bearbeiten". Without labels the popover offers "Edit".

## Shaped by

- knkCS/contenthub#967: created
