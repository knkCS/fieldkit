# A Virtual Table's Row Spec is linked or embedded, and an embedded one lives in `children`

A `virtual_table` Field declares its **Row Spec** in exactly one of two ways:

- **Linked:** `settings.blueprint` names a Blueprint, resolved through the blueprint adapter as Fieldset's is (ADR-0003), so several Virtual Table Fields can share one Row Spec.
- **Embedded:** the Field's own `children` hold the Row Spec, as Group's do (ADR-0007).

`validateSpec()` refuses a Field with both or neither. Resolution turns a linked Row Spec into `children`, so the renderer, the table cell and every validator see one shape: a Resolved Spec (ADR-0004).

The type is available in every context (blueprint, task, form). The editor offers "linked" only where the Consumer registers a blueprint adapter. A Consumer without Blueprints (taskhub) accepts only embedded Row Specs and refuses a linked one when a Spec is published, rather than publishing a Field that renders "Blueprint adapter not configured".

## Why not the alternatives

- **The embedded Row Spec is not kept in `settings.fields`,** the shape knkCMS core used for code-emitted system specs. Settings are private to the plugin, like a Blocks Field's Block Types (ADR-0007), so `resolveSpec()`, `validateSpec()`, the editor's nested authoring and a Consumer's value validation could not reach the columns. No stored data used `settings.fields`, so core moves its one emitter to `children` and the key is removed rather than aliased.
- **The embedded Virtual Table does not become a Group.** Both store an array of equally shaped records, but a Group is edited inline as stacked forms with its own `children` only. A Virtual Table is edited as a table (paging, a row drawer, reordering) and can share its Row Spec. Merging them would need a migration of every stored `virtual_table` and would lose the linked option.

## Consequences

- **A Row Spec holds only value fields without children:** text-like, number, date, time, boolean, the choice types, lookup, and media or single references where the Consumer supports them. No markers and no containers, because each column must fit a cell and a drawer, and a Consumer's row validation stays one level deep. `reference` is the one exception ([amended](#amended-a-reference-tree-may-be-a-column-fieldkit599)).
- **The plugin's renderer becomes a full editor** on anker's `DataTable`. Row reordering is added to that component rather than wrapped around it here, which puts an anker release in front of this one (ADR-0014).

## Amended: a Reference Tree may be a column (fieldkit#599)

The Operator decided on 2026-12-20, on fieldkit#599, that the rule "a Row Spec holds only value fields without children" has one exception: **`reference`**. A Reference Field's value is a tree, but its cell does not draw the tree. It shows one Reference by its Content's name, and several as a count whose popover lists them (ADR-0008, amended on knkCS/contenthub#967). The row drawer edits the tree as it does at the root, never inline in the table. So the column fits a cell and a drawer, which is what the rule protects. The built-in `reference` plugin lists the `row` Position, and the Catalogue carries it, so Go's `ValidateSpec` follows without code of its own (ADR-0022).

The exception is the built-in type's alone. A reference-shaped type a Consumer mints with `createReferencePlugin` (ADR-0010) still defaults to the root and a Block Type, and lists `row` itself if it wants a column. Nothing else changes: markers and containers stay out of a Row Spec, and a Reference Spec still may not hold a `reference`.

### Why not the alternatives

- **Keeping the rejection.** contenthub#967 built the column's cell, its popover and its "Edit" into the row drawer for exactly this case, and its Consumers author such columns. Keeping the rejection would have left the cells' Reference behaviour useful only to `single_reference`. Accepting more Specs is a growth of the data contract that ADR-0019 allows, and no stored value changes shape.
- **Giving every minted type `row` by default.** A Consumer's reference-shaped type may carry a cell or a control of its own (`toc_reference`, the publishing types) that was never made for a table column; widening its Positions silently would let Specs validate that it cannot draw. It opts in by listing `row`.
