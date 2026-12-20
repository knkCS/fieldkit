# Read a Virtual Table

As an editor reading a Spec's values, I want a Virtual Table shown as the table it is edited in, read only, so that I see what its rows hold.

## Context

A Consumer shows a Content's values with `SpecForm` in `mode="read"`. That mode needs no form (ADR-0030). A `virtual_table` Field holds rows shaped by its Row Spec, which is either embedded in the Field's `children` or linked to a Blueprint Release (ADR-0017). In read mode it draws the same table as in edit mode: the same columns, cells and paging, and the same empty-state line. It offers nothing that edits. A linked Row Spec that the Consumer did not resolve beforehand is fetched through the Blueprint Adapter, as the edit Field fetches it.

## Acceptance Criteria

1. SpecForm in `mode="read"` shows a `virtual_table` Field as a table with one column per visible Field of its Row Spec, embedded or linked, and one row per stored row, each value drawn by its column's cell, not as a count such as "1 row".
2. The read table offers no Add row button, no drag handle, and no edit or delete action on any row.
3. The read table shows `max_records_per_page` rows per page, the default when unset, with paging controls when there are more rows.
4. A Field with no rows shows the table's empty-state line.
5. Each row of the read table offers a "View row" action that opens a drawer showing every visible Field of that row in read mode, values in full and without inputs. Closing it returns to the table.

## Evidence

Checked at commit `9e1c957d54bf8fa5ad31a062d888401c5d6e4e44`. `npm run test:gate` ran the whole suite. `src/renderer/fields/__tests__/virtual-table-read.test.tsx` (12 tests) passed. Six tests of other areas (choice settings, the generic settings form, the Manipulation Tree, submit jump, the rich-text field view) timed out under load on that run (a Storybook build ran beside it). All 147 tests of those five files passed when rerun alone. None of them covers this story. The screenshots come from a Storybook built from this commit (`Fields/Virtual Table`), opened in headless Chromium.

- AC1: "shows one column per visible Row Spec Field and one row per stored row" passed: it finds the columns Description and Quantity, no hidden "Internal note", a header row plus one row per stored row, and no "2 rows". "draws a linked Row Spec the Consumer resolved beforehand" and "resolves an unresolved linked Row Spec through the Blueprint Adapter" passed too. A QA check run from outside the worktree read a linked Row Spec through a `blueprint` Adapter and showed its row. ![Read mode draws the table with its cells](assets/read-a-virtual-table/ac1-read-table.png)
- AC2: "offers no Add row, no drag handle and no edit or delete action" passed. It finds no button named /add row/, /reorder/, /edit row/ or /delete row/, and no textbox. The screenshot above has no Add row button and no grip; each row's only action is the eye ("View row").
- AC3: "pages by max_records_per_page as edit mode does" passed: with `max_records_per_page: 2` and three rows, page 1 shows two, and "Next page" shows the third. A QA check with the setting unset and 30 rows showed 25 rows on page 1 (the default, `DEFAULT_MAX_RECORDS_PER_PAGE`), and "Next page" showed row 30. The screenshot above (`max_records_per_page: 3`, five rows) shows pages 1 and 2.
- AC4: "shows the empty-state line for no rows and for an absent value" passed: "No rows yet." for `[]` and for an absent value, and no em dash. ![An empty Virtual Table read](assets/read-a-virtual-table/ac4-empty-line.png)
- AC5: "opens a row read, every visible Field in full and without inputs, and closes back to the table" passed. "View row 2" opens the drawer, titled "View row", which shows a 379-character description in full, `7` and "Yes", no hidden Field, no textbox or spinbutton, and no Save. Close removes the drawer, and the table is still there. ![The View row drawer](assets/read-a-virtual-table/ac5-view-row-drawer.png)

## Shaped by

- knkCS/contenthub#967: created
