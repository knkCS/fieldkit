// src/renderer/fields/virtual-table-labels.ts

/**
 * Every string a Virtual Table shows, so a Consumer supplies its own — German,
 * say — through SpecForm's labels:
 * `labels={{ fieldTypes: { virtual_table: { empty: "Keine Zeilen." } } }}`
 * (fieldkit#306). Read with `useFieldTypeLabels("virtual_table", …)` by the
 * Field, its row drawer and its cell.
 *
 * `{index}` is a row's place in the whole table, counted from 1.
 *
 * This file imports nothing, so `/schema` can re-export the type without
 * reaching React.
 */
export interface VirtualTableLabels {
	/** The cell's count word for one row: "1 row". anker's `CountCell` puts
	 * the number before it. */
	rowSingular?: string;
	/** The cell's count word for several rows: "3 rows". */
	rowPlural?: string;
	/** The table's empty-state line. */
	empty?: string;
	/** The button above the table that adds a row. */
	addRow?: string;
	/** The drawer's title while it adds a row. */
	addRowTitle?: string;
	/** The drawer's title while it edits a row. */
	editRowTitle?: string;
	/** The title of the drawer read mode's "View row" action opens. */
	viewRow?: string;
	/** The accessible name of a row's edit action; `{index}`. */
	editRowAction?: string;
	/** The accessible name of a row's delete action; `{index}`. */
	deleteRowAction?: string;
	/** The accessible name of a read-mode row's "View row" action; `{index}`. */
	viewRowAction?: string;
	/** The header of the row actions' column. */
	actionsHeader?: string;
	/** The header of the column that shows a row's errors. */
	issueHeader?: string;
	/** The drawer's save button. */
	save?: string;
	/** The drawer's cancel button. */
	cancel?: string;
	/** The close button of read mode's "View row" drawer, which has no Save. */
	close?: string;
	/** What a row drawer says when it has no Field to show: the Row Spec has
	 * none, or — in read mode's "View row" — every one is hidden in that row. */
	noRowSpecFields?: string;
	/** Shown in place of the table while a linked Row Spec is fetched. */
	loadingRowSpec?: string;
	/** Shown in place of the table when a linked Row Spec failed to load. */
	rowSpecLoadFailed?: string;
	/** Shown in place of the table when a linked Row Spec needs the Blueprint
	 * Adapter and none was given. */
	blueprintAdapterMissing?: string;
}

/** The English every `VirtualTableLabels` key falls back to — the strings the
 * Virtual Table showed before they were translatable, save `noRowSpecFields`,
 * reworded to hold for a View row whose every Field is hidden too (#607). */
export const DEFAULT_VIRTUAL_TABLE_LABELS: Required<VirtualTableLabels> = {
	rowSingular: "row",
	rowPlural: "rows",
	empty: "No rows yet.",
	addRow: "Add row",
	addRowTitle: "Add row",
	editRowTitle: "Edit row",
	viewRow: "View row",
	editRowAction: "Edit row {index}",
	deleteRowAction: "Delete row {index}",
	viewRowAction: "View row {index}",
	actionsHeader: "Actions",
	issueHeader: "Issue",
	save: "Save",
	cancel: "Cancel",
	close: "Close",
	noRowSpecFields: "This row has no fields to show.",
	loadingRowSpec: "Loading table schema...",
	rowSpecLoadFailed: "Failed to load schema",
	blueprintAdapterMissing: "Blueprint adapter not configured",
};

/** A row action's accessible name: `{index}` is the row's place, from 1. */
export function rowActionLabel(template: string, index: number): string {
	return template.replace(/\{index\}/g, String(index + 1));
}
