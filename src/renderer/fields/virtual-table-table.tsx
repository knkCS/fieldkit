// src/renderer/fields/virtual-table-table.tsx

import { Box, Text } from "@chakra-ui/react";
import { DataTable } from "@knkcs/anker/components";
import type { ColumnDef } from "@tanstack/react-table";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { linkedBlueprintId } from "../../schema/blueprint-link";
import type { VirtualTableSettings } from "../../schema/field-types/virtual-table";
import type { Field as FieldDef } from "../../schema/types";
import { getCellForFieldType } from "../../table/get-cell-for-type";
import { useFieldTypeLabels } from "../field-type-labels";
import { useFieldKit } from "../provider";
import {
	DEFAULT_VIRTUAL_TABLE_LABELS,
	type VirtualTableLabels,
} from "./virtual-table-labels";
import { VirtualTableReferenceNames } from "./virtual-table-reference-names";
import {
	absoluteRowIndex,
	clampPage,
	pageOfRows,
	rowsPerPage,
} from "./virtual-table-rows";

/**
 * What a Virtual Table draws the same way whether it is edited or read: the
 * Row Spec it resolves, the columns it builds from it, the page it shows and
 * the table with its empty state. The edit Field (`virtual-table-field.tsx`)
 * and the read component (`virtual-table-read.tsx`) both draw through these,
 * so the two modes cannot drift apart (read-a-virtual-table, ADR-0030). Each
 * mode adds only its own: edit its Add row, drag handles, row actions and
 * errors; read its "View row".
 */

/** One empty array for every Field whose value is not one yet, so a table with
 * nothing stored does not hand `DataTable` a new `data` array each render. */
export const NO_ROWS: Record<string, unknown>[] = [];

/** A Virtual Table's value as rows: anything but an array is no rows. */
export function rowsOf(value: unknown): Record<string, unknown>[] {
	return Array.isArray(value) ? value : NO_ROWS;
}

/** "ready" covers both "nothing to fetch" and "the fetch came back". */
type ResolveStatus = "ready" | "loading" | "error";

export interface ResolvedRowSpec {
	/** The resolved Row Spec, hidden columns already dropped. */
	rowSpec: FieldDef[];
	/** The line shown in place of the table while there is no Row Spec to
	 * draw it from — the Blueprint Adapter missing, the fetch pending or
	 * failed — or `null` once there is one. */
	statusLine: ReactNode;
}

/**
 * The Row Spec a Virtual Table draws its columns from.
 *
 * Its columns are the resolved Row Spec's Fields: `field.children`, whether
 * they were authored there (an **embedded** Row Spec) or put there by
 * `resolveSpec()` from the Blueprint the Field links (ADR-0017). One shape,
 * whichever way the Author declared it — the same thing the Schema builder and
 * the table cell read.
 *
 * A Consumer who skipped `resolveSpec()` gets the Fieldset degrade path: a
 * linked Row Spec is self-resolved here **for display only**, so the table has
 * columns even though the Schema was built before those Fields existed.
 */
export function useResolvedRowSpec(
	field: FieldDef<VirtualTableSettings>,
): ResolvedRowSpec {
	const { adapters } = useFieldKit();
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);
	const blueprintAdapter = adapters.blueprint;
	const blueprintId = linkedBlueprintId(field);

	// Presence, not length, exactly as a Fieldset reads it: `resolveSpec()`
	// attaches an EMPTY array for a Blueprint with no Fields, and that is a
	// resolved Row Spec — re-fetching it would be the double round-trip
	// resolving exists to avoid.
	const isResolved = field.children != null;
	const needsFetch = !isResolved && !!blueprintAdapter && !!blueprintId;

	const [fetched, setFetched] = useState<FieldDef[] | null>(null);
	// Seeded rather than defaulted to "ready", so the empty-Row-Spec table does
	// not flash before the first effect runs.
	const [status, setStatus] = useState<ResolveStatus>(() =>
		needsFetch ? "loading" : "ready",
	);

	useEffect(() => {
		// Nothing to fetch — and that includes a Blueprint the Author has just
		// cleared, so the columns and the status from the previous one go with
		// it rather than sitting on screen under a Field that no longer names
		// it.
		if (isResolved || !blueprintAdapter || !blueprintId) {
			setFetched(null);
			setStatus("ready");
			return;
		}

		let cancelled = false;
		setStatus("loading");
		blueprintAdapter
			.getSchema(blueprintId)
			.then((fields) => {
				if (cancelled) return;
				setFetched(fields);
				setStatus("ready");
			})
			.catch((error) => {
				if (cancelled) return;
				console.error("Blueprint schema fetch failed:", error);
				setFetched(null);
				setStatus("error");
			});

		// A Blueprint swapped mid-flight must not be overwritten by the
		// previous Blueprint's fields arriving late.
		return () => {
			cancelled = true;
		};
	}, [isResolved, blueprintAdapter, blueprintId]);

	const resolvedChildren = field.children;
	const rowSpec = useMemo(
		() =>
			(isResolved ? (resolvedChildren ?? []) : (fetched ?? [])).filter(
				(column) => !column.config.hidden,
			),
		[isResolved, resolvedChildren, fetched],
	);

	let statusText: string | null = null;
	if (!isResolved && blueprintId && !blueprintAdapter) {
		statusText = labels.blueprintAdapterMissing;
	} else if (status === "loading") {
		statusText = labels.loadingRowSpec;
	} else if (status === "error") {
		statusText = labels.rowSpecLoadFailed;
	}

	return {
		rowSpec,
		statusLine:
			statusText === null ? null : <StatusText>{statusText}</StatusText>,
	};
}

/**
 * The Row Spec's columns, each drawn by its Field Type's cell.
 *
 * Sorting is off on every column: the rows are a stored, ordered array — a
 * Consumer reads row 3 as the third line of the order — and a header that
 * reordered what is on screen would say otherwise without changing anything.
 * The order is changed by dragging a row, which anker only reports correctly
 * on an unsorted table.
 */
export function useRowSpecColumns(
	rowSpec: FieldDef[],
): ColumnDef<Record<string, unknown>>[] {
	const { getAllPlugins } = useFieldKit();
	return useMemo(
		() =>
			getCellForFieldType(rowSpec, getAllPlugins()).map((col) => ({
				...col,
				enableSorting: false,
			})),
		[rowSpec, getAllPlugins],
	);
}

export interface RowPaging {
	/** The page shown, clamped to the rows there are now. */
	page: number;
	pageSize: number;
	pageRows: Record<string, unknown>[];
	/** How many rows there are in all, on every page. */
	total: number;
	/** Ask for a page; the shown one is clamped from it. */
	setRequestedPage: (page: number) => void;
	/** Position in the whole array of the row shown at `indexOnPage`. */
	rowIndexOf: (indexOnPage: number) => number;
}

/**
 * Paging over the array the Field already holds — no adapter, no page
 * request — by `max_records_per_page`, the default when unset.
 */
export function useRowPaging(
	rows: Record<string, unknown>[],
	maxRecordsPerPage: number | undefined,
): RowPaging {
	const pageSize = rowsPerPage(maxRecordsPerPage);
	const [requestedPage, setRequestedPage] = useState(1);
	const page = clampPage(requestedPage, rows.length, pageSize);
	const pageRows = useMemo(
		() => pageOfRows(rows, page, pageSize),
		[rows, page, pageSize],
	);
	const rowIndexOf = useCallback(
		(indexOnPage: number) =>
			absoluteRowIndex(indexOnPage, page, pageSize, rows.length),
		[page, pageSize, rows.length],
	);
	return {
		page,
		pageSize,
		pageRows,
		total: rows.length,
		setRequestedPage,
		rowIndexOf,
	};
}

export interface VirtualTableDataTableProps {
	/** The Virtual Table Field — a failed name lookup is reported against
	 * it. */
	field: FieldDef;
	/** The resolved Row Spec the columns were built from. */
	rowSpec: FieldDef[];
	columns: ColumnDef<Record<string, unknown>>[];
	paging: RowPaging;
	/** Set only by a table that can be reordered: anker injects the drag
	 * handle column only when it is. */
	onRowReorder?: (fromIndexOnPage: number, toIndexOnPage: number) => void;
}

/** anker's `DataTable` as a Virtual Table draws it: one page of its rows, the
 * paging controls, and the empty-state line from the labels — with the
 * page's Reference names resolved at once for its cells
 * (`VirtualTableReferenceNames`). */
export function VirtualTableDataTable({
	field,
	rowSpec,
	columns,
	paging,
	onRowReorder,
}: VirtualTableDataTableProps) {
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);
	return (
		<VirtualTableReferenceNames
			field={field}
			rowSpec={rowSpec}
			pageRows={paging.pageRows}
		>
			<Box>
				<DataTable
					columns={columns}
					data={paging.pageRows}
					variant="line"
					emptyState={
						<Text fontSize="sm" color="fg.muted">
							{labels.empty}
						</Text>
					}
					total={paging.total}
					page={paging.page}
					pageSize={paging.pageSize}
					onPageChange={paging.setRequestedPage}
					onRowReorder={onRowReorder}
				/>
			</Box>
		</VirtualTableReferenceNames>
	);
}
VirtualTableDataTable.displayName = "VirtualTableDataTable";

function StatusText({ children }: { children: ReactNode }) {
	return (
		<Text color="fg.muted" fontSize="sm">
			{children}
		</Text>
	);
}
StatusText.displayName = "StatusText";
