// @knkcs/fieldkit/table — Spec-driven data table

// The Reference cells' strings under `labels.fieldTypes.reference` /
// `single_reference` (also exported from `/renderer`).
export {
	DEFAULT_REFERENCE_CELL_LABELS,
	type ReferenceCellLabels,
} from "./cells/reference-cell-labels";
export type { EditDrawerProps } from "./edit-drawer";
export { EditDrawer } from "./edit-drawer";
export { getCellForFieldType } from "./get-cell-for-type";
export type { SpecDataTableProps } from "./spec-data-table";
export { SpecDataTable } from "./spec-data-table";
