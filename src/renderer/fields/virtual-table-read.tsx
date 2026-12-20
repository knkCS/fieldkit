// src/renderer/fields/virtual-table-read.tsx

import { Flex, IconButton, Stack } from "@chakra-ui/react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye } from "lucide-react";
import { useMemo, useState } from "react";
import type { VirtualTableSettings } from "../../schema/field-types/virtual-table";
import type { ReadProps } from "../../schema/plugin";
import { useFieldTypeLabels } from "../field-type-labels";
import {
	DEFAULT_VIRTUAL_TABLE_LABELS,
	rowActionLabel,
	type VirtualTableLabels,
} from "./virtual-table-labels";
import { VirtualTableRowViewDrawer } from "./virtual-table-row-drawer";
import {
	rowsOf,
	useResolvedRowSpec,
	useRowPaging,
	useRowSpecColumns,
	VirtualTableDataTable,
} from "./virtual-table-table";

/**
 * A Virtual Table in read mode: the table it is edited in, read only
 * (read-a-virtual-table). The same Row Spec — self-resolved for display when
 * the Consumer skipped `resolveSpec()`, with the same loading and error
 * lines — the same columns and cells, the same paging and the same
 * empty-state line, all drawn through `virtual-table-table.tsx`, which the
 * edit Field draws through too.
 *
 * It reads the value it is handed: read mode has no form (ADR-0030), as
 * `GroupReadValue` and `FieldsetReadValue` read theirs. The plugin declares
 * `readsUnset`, so a table with no rows reaches here as `undefined` and shows
 * its empty-state line, not the em dash.
 *
 * What edit mode adds is left out: no Add row, no drag handle, no edit or
 * delete. A row's one action is "View row", which opens the row read in a
 * drawer, every value in full where its cell has one line of height. Nor
 * does a Reference cell's popover offer "Edit": only the edit table tells
 * its cells how to open their row.
 */
export function VirtualTableReadValue({
	field,
	value,
	renderChild,
}: ReadProps<VirtualTableSettings>) {
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);
	const { rowSpec, statusLine } = useResolvedRowSpec(field);
	const rows = rowsOf(value);
	const paging = useRowPaging(rows, field.settings?.max_records_per_page);
	const { rowIndexOf } = paging;
	const rowSpecColumns = useRowSpecColumns(rowSpec);

	// A position in the whole array, so the drawer reads the row that was
	// clicked whichever page it is on.
	const [viewing, setViewing] = useState<number | null>(null);

	const columns = useMemo(
		(): ColumnDef<Record<string, unknown>>[] => [
			...rowSpecColumns,
			{
				id: "_actions",
				header: labels.actionsHeader,
				enableSorting: false,
				cell: ({ row }) => {
					const index = rowIndexOf(row.index);
					return (
						<Flex justify="flex-end">
							<IconButton
								aria-label={rowActionLabel(labels.viewRowAction, index)}
								size="xs"
								variant="ghost"
								onClick={() => setViewing(index)}
							>
								<Eye size={14} aria-hidden="true" />
							</IconButton>
						</Flex>
					);
				},
			},
		],
		[rowSpecColumns, rowIndexOf, labels],
	);

	if (statusLine) return statusLine;

	const viewedRow = viewing === null ? undefined : rows[viewing];

	return (
		<Stack gap="2" data-testid="virtual-table-read">
			<VirtualTableDataTable
				field={field}
				rowSpec={rowSpec}
				columns={columns}
				paging={paging}
			/>
			{viewedRow && (
				<VirtualTableRowViewDrawer
					rowSpec={rowSpec}
					row={viewedRow}
					renderChild={renderChild}
					onClose={() => setViewing(null)}
				/>
			)}
		</Stack>
	);
}
VirtualTableReadValue.displayName = "VirtualTableReadValue";
