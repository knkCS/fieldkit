// src/table/cells/reference-cell-labels.ts

/**
 * The strings a Reference shows in a table cell, read under the cell's own
 * type id — `labels.fieldTypes.reference` for the tree Field's cell,
 * `labels.fieldTypes.single_reference` for the Single Reference's — with
 * `useFieldTypeLabels`, so a Consumer translates them as it translates the
 * form (contenthub#967):
 * `labels={{ fieldTypes: { reference: { countPlural: "Referenzen" } } }}`.
 *
 * One shape for both types: their cells word a count alike, so a column of
 * one and a column of the other read alike (ADR-0008). `edit` and `popover`
 * belong to the popover a count of several References opens
 * (`ReferenceCellPopover`); "Edit" shows only where a Virtual Table's edit
 * mode says how to open the row. A Single Reference never holds several and
 * never shows them.
 *
 * This file imports nothing, so `/schema` can re-export the type without
 * reaching React.
 */
export interface ReferenceCellLabels {
	/** The count word for one Reference: "1 reference". anker's `CountCell`
	 * puts the number before it. */
	countSingular?: string;
	/** The count word for several References: "3 references". */
	countPlural?: string;
	/** The popover's action that opens the row's drawer to edit the
	 * References. */
	edit?: string;
	/** The accessible name of the popover listing a cell's References. */
	popover?: string;
}

/** The English every `ReferenceCellLabels` key falls back to. */
export const DEFAULT_REFERENCE_CELL_LABELS: Required<ReferenceCellLabels> = {
	countSingular: "reference",
	countPlural: "references",
	edit: "Edit",
	popover: "References",
};
