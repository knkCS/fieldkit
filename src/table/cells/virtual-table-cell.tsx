import { CountCell } from "@knkcs/anker/components";
import { useFieldTypeLabels } from "../../renderer/field-type-labels";
import {
	DEFAULT_VIRTUAL_TABLE_LABELS,
	type VirtualTableLabels,
} from "../../renderer/fields/virtual-table-labels";
import type { CellProps } from "../../schema/plugin";

/**
 * A Virtual Table at table density: how many rows it holds, in the words of
 * `labels.fieldTypes.virtual_table` — SpecForm's inside SpecForm (its read
 * mode draws this cell), a `FieldTypeLabelsProvider`'s around a
 * `SpecDataTable`, English outside both.
 */
export function VirtualTableCell({ value }: CellProps) {
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);
	return (
		<CountCell
			value={Array.isArray(value) ? value : null}
			singular={labels.rowSingular}
			plural={labels.rowPlural}
		/>
	);
}
VirtualTableCell.displayName = "VirtualTableCell";
