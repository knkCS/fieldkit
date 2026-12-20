# Name References in a table

As an editor, I want a Reference in a table cell shown by the Content it points to, so that I see what a row points to without opening it.

## Context

`single_reference` and `reference` Fields are drawn in tables by their cells: in a `SpecDataTable`, and in a Virtual Table's columns in both modes. Inside a `FieldKitProvider` whose `reference` Adapter has `fetch`, a cell names the Content it points to. Its optional `hrefFor` hook links that name (fieldkit ADR-0008, amended; ADR-0031). Several References read as a count that opens a popover of their names. A Virtual Table resolves its current page's names in one batched lookup. Without an Adapter the cells count, as they did before.

## Acceptance Criteria

1. Inside a `FieldKitProvider` whose `reference` Adapter has `fetch`, a `single_reference` cell that is set shows the name `fetch` returns for its id. An unset one shows the empty cell.
2. In the same setting, a `reference` cell whose tree holds exactly one Reference shows that Reference's name.
3. A `reference` cell whose tree holds more than one Reference, counted over every level (a root with one child counts 2), shows its count as a button, such as "3 references". One holding none shows the empty cell.
4. A name in a cell links to the href the `hrefFor` hook returns for its id, and is plain text when the hook is absent or returns none.
5. While `fetch` is pending a cell shows its count, and an id `fetch` leaves out is shown as the id itself.
6. Without a `reference` Adapter, or outside a `FieldKitProvider`, both cells show the count as before.
7. Clicking the count opens a popover listing every Reference of the tree by name, in stored order, each child indented under its parent, each name linked as in AC4.
8. In a Virtual Table in edit mode the popover offers "Edit", which opens that row's drawer. In read mode, and in a table outside a Virtual Table, the popover offers no "Edit".
9. A Virtual Table page whose Reference cells hold N distinct ids calls `reference.fetch` once per batch for all of them, not once per cell, and once more when another page is shown.

## Evidence

Checked at commit `9e1c957d54bf8fa5ad31a062d888401c5d6e4e44`. `npm run test:gate` ran the whole suite. These files passed: `src/table/cells/__tests__/single-reference-cell.test.tsx` (14), `reference-cell.test.tsx` (19), `reference-cell-popover.test.tsx` (10) and `src/renderer/fields/__tests__/virtual-table-references.test.tsx` (16, each case in read and in edit mode). Six unrelated tests timed out under load on that run, and passed when their files were rerun alone. The tests use the fake Reference Adapter (`src/test/fake-reference-adapter.ts`). The screenshots come from a Storybook built from this commit (`Fields/Virtual Table`), opened in headless Chromium.

- AC1: "names the referenced Content in a SpecDataTable" passed: "Cats of the world", not "1 reference". "shows the empty cell for an unset value, and asks for nothing" passed too: "—" and no `fetch`. A QA check showed the same for one set and one unset row in a `SpecDataTable`. ![Author named, Sources named or counted](assets/name-references-in-a-table/ac1-named-cells.png)
- AC2: "names one Reference in a SpecDataTable" passed: "Cats of the world", and no "1 reference". The Cover row in the screenshot above names its one Source, "Catalogues explained".
- AC3: "shows a root with one child as a count of two, as a button" passed: a button named "2 references". "shows the empty cell for no References, and asks for nothing" passed: "—". The Binding row in the screenshot shows "3 references", two roots and a child.
- AC4: "links that name to hrefFor's href" passed (`href="/contents/article-1"`) for both cells. "names it as plain text where hrefFor answers none" and "names it as plain text without hrefFor" passed: no link.
- AC5: "counts while fetch is pending" passed for both cells: "1 reference" until the held `fetch` is released, then the name. "shows an id fetch leaves out as the id itself" passed: "gone-1".
- AC6: the "without a reference Adapter" suites of both cells passed: "1 reference" and "2 references" outside any provider, and inside a `FieldKitProvider` without a `reference` Adapter. "counts, and fetches nothing, without a Reference Adapter" passed in a Virtual Table in both modes.
- AC7: "lists every name in stored order" passed (Dogs of the world, Cats of the world, Ada Lovelace, gone-1). "nests each child under its parent" passed, and so did "links each name to hrefFor's href" and "leaves each name plain text without hrefFor". ![The popover in read mode](assets/name-references-in-a-table/ac7-popover-read.png)
- AC8: "opens that row's drawer from Edit in edit mode" passed: the drawer "Edit row" for the second row, with its References removable. "offers no Edit in read mode" and "offers no Edit outside a Virtual Table" passed. ![The popover in edit mode offers Edit](assets/name-references-in-a-table/ac8-popover-edit.png) The read-mode popover above has no Edit.
- AC9: "resolves the page's ids in one fetch, not one per cell" passed in both modes: one `fetch` for all six distinct ids of three rows, with `article-1` asked once. "resolves another page's ids when it is shown" passed: with `max_records_per_page: 2`, "Next page" makes a second `fetch` of `["article-1"]`.

## Shaped by

- knkCS/contenthub#967: created
