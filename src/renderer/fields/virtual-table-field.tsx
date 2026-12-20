import { Button, Flex, IconButton, Stack, Text } from "@chakra-ui/react";
import { FormField } from "@knkcs/anker/forms";
import { type ColumnDef, flexRender } from "@tanstack/react-table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import {
	useFieldArray,
	useFormContext,
	useFormState,
	useWatch,
} from "react-hook-form";
import type { VirtualTableSettings } from "../../schema/field-types/virtual-table";
import type { FieldProps } from "../../schema/plugin";
import { mintId } from "../../schema/row-ids";
import type { Field as FieldDef } from "../../schema/types";
import { ReferenceCellRowContext } from "../../table/cells/reference-cell-popover";
import { useFieldTypeLabels } from "../field-type-labels";
import {
	DEFAULT_VIRTUAL_TABLE_LABELS,
	rowActionLabel,
	type VirtualTableLabels,
} from "./virtual-table-labels";
import { VirtualTableRowDrawer } from "./virtual-table-row-drawer";
import { pageCount, rowErrorMessages } from "./virtual-table-rows";
import {
	rowsOf,
	useResolvedRowSpec,
	useRowPaging,
	useRowSpecColumns,
	VirtualTableDataTable,
} from "./virtual-table-table";

/** Which row the drawer is editing: a position in the array, or `null` for a
 * row being added — one that has no position until it is saved. */
type RowDraft = { index: number | null };

/**
 * `virtual_table` — the repeating table type, edited as a table.
 *
 * Its columns are the resolved Row Spec's Fields, self-resolved for display
 * when the Consumer skipped `resolveSpec()` (`useResolvedRowSpec`). The table,
 * its columns and its paging are the ones read mode draws too
 * (`virtual-table-table.tsx`), so the two modes cannot drift.
 *
 * Rows are added and edited in a drawer, never inline: a Row Spec column is a
 * Field with its own control, its own validation and its own drawer of its own
 * (a media picker), and a table cell is one row of height.
 */
export function VirtualTableField({
	field,
	readOnly,
}: FieldProps<VirtualTableSettings>) {
	const { config } = field;
	const { rowSpec, statusLine } = useResolvedRowSpec(field);

	return (
		<FormField
			name={config.api_accessor}
			label={config.name}
			helperText={config.instructions || undefined}
			required={config.required}
			readOnly={readOnly}
		>
			{() =>
				statusLine ?? (
					<VirtualTableEditor
						field={field}
						rowSpec={rowSpec}
						readOnly={readOnly}
					/>
				)
			}
		</FormField>
	);
}
VirtualTableField.displayName = "VirtualTableField";

interface VirtualTableEditorProps {
	field: FieldDef<VirtualTableSettings>;
	/** The resolved Row Spec, hidden columns already dropped. */
	rowSpec: FieldDef[];
	readOnly?: boolean;
}

/**
 * The table itself, once there is a Row Spec to draw it from.
 *
 * Everything it shows comes out of the Field's own array value in the form the
 * Consumer owns — no adapter fetch, no page request — so paging is a slice and
 * every edit is a write into that array.
 */
function VirtualTableEditor({
	field,
	rowSpec,
	readOnly,
}: VirtualTableEditorProps) {
	const { control, trigger } = useFormContext();
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);
	const accessor = field.config.api_accessor;
	const settings = field.settings;

	// `useFieldArray` for the writes, `useWatch` for the values: the array's
	// own `fields` carry a react-hook-form key that is not part of a row, and
	// a row here is exactly what the Consumer stores.
	const { append, move, remove, update } = useFieldArray({
		control,
		name: accessor,
	});
	const watched = useWatch({ control, name: accessor });
	const rows = rowsOf(watched);

	const { errors, isSubmitted } = useFormState({ control, name: accessor });

	const paging = useRowPaging(rows, settings?.max_records_per_page);
	const { pageSize, setRequestedPage, rowIndexOf } = paging;

	const [draft, setDraft] = useState<RowDraft | null>(null);

	const messagesFor = useCallback(
		(index: number) => rowErrorMessages(errors, accessor, index),
		[errors, accessor],
	);

	const hasRowErrors = rows.some(
		(_row, index) => Object.keys(messagesFor(index)).length > 0,
	);

	const rowFieldNames = useMemo(() => {
		const names = new Map<string, string>();
		for (const rowField of rowSpec) {
			names.set(rowField.config.api_accessor, rowField.config.name);
		}
		return names;
	}, [rowSpec]);

	const canAdd =
		!readOnly &&
		(settings?.max_items === undefined || rows.length < settings.max_items);
	const canRemove =
		!readOnly &&
		(settings?.min_items === undefined || rows.length > settings.min_items);

	// A write leaves the form's errors describing the row as it was. Only a
	// form that has already been submitted has errors worth re-running: doing
	// it on an untouched one would report every empty required column before
	// the Author ever tried to save.
	const revalidate = useCallback(() => {
		if (isSubmitted) void trigger(accessor);
	}, [isSubmitted, trigger, accessor]);

	const saveDraft = useCallback(
		(values: Record<string, unknown>) => {
			if (draft?.index == null) {
				// A new row gets its `_id` here (ADR-0023): the drawer edits the
				// Row Spec's columns, and `_id` is none of them. An edited row
				// keeps the one it came with — the drawer saves over it.
				append({ ...values, _id: mintId() });
				// A row appended to a full page lands on the next one. Following
				// it there is the difference between adding a row and watching a
				// table not change.
				setRequestedPage(pageCount(rows.length + 1, pageSize));
			} else {
				update(draft.index, values);
			}
			setDraft(null);
			revalidate();
		},
		[
			draft,
			append,
			update,
			revalidate,
			rows.length,
			pageSize,
			setRequestedPage,
		],
	);

	const deleteRow = useCallback(
		(index: number) => {
			remove(index);
			revalidate();
		},
		[remove, revalidate],
	);

	/**
	 * A row dragged to a new place in the table, written into the array.
	 *
	 * anker reports both indices against the `data` it was handed, which here
	 * is one page of the array — so each one is translated back to its place in
	 * the whole before the move is applied. A drag cannot leave the page it
	 * started on (anker documents the limit), so both translations use the same
	 * page and the move stays inside it.
	 */
	const reorderRow = useCallback(
		(fromIndexOnPage: number, toIndexOnPage: number) => {
			const from = rowIndexOf(fromIndexOnPage);
			const to = rowIndexOf(toIndexOnPage);
			if (from === to) return;
			move(from, to);
			// The messages standing against the rows are keyed by position, and
			// two of those positions now hold different rows.
			revalidate();
		},
		[rowIndexOf, move, revalidate],
	);

	const rowSpecColumns = useRowSpecColumns(rowSpec);
	// Each cell is told how to open its row, so a Reference cell's popover
	// offers "Edit" (name-references-in-a-table AC8): the row's drawer, where
	// its References are changed as ever. Read-only gives no such way, and its
	// popovers no "Edit".
	//
	// A memo of its own, apart from `columns` below: anker renders a column's
	// `cell` as a component, so a new wrapper is a new component type and
	// remounts every cell under it — an open popover closes, a cell's state
	// goes. `columns` is rebuilt on every change of the form's errors; these
	// only when the Row Spec, the page or `readOnly` changes.
	const dataColumns = useMemo(
		(): ColumnDef<Record<string, unknown>>[] =>
			readOnly
				? rowSpecColumns
				: rowSpecColumns.map((column) => ({
						...column,
						cell: (context) => (
							<RowActionsProvider
								index={rowIndexOf(context.row.index)}
								onEdit={setDraft}
							>
								{flexRender(column.cell, context)}
							</RowActionsProvider>
						),
					})),
		[rowSpecColumns, rowIndexOf, readOnly],
	);
	const columns = useMemo((): ColumnDef<Record<string, unknown>>[] => {
		const cols: ColumnDef<Record<string, unknown>>[] = [...dataColumns];

		if (hasRowErrors) {
			// Underscored, as anker underscores its own `_select`: a Row Spec
			// Accessor is a backend field name, which these cannot collide with.
			cols.unshift({
				id: "_row_error",
				header: labels.issueHeader,
				enableSorting: false,
				cell: ({ row }) => {
					const messages = messagesFor(rowIndexOf(row.index));
					const text = Object.entries(messages)
						.map(([accessor, message]) =>
							accessor === ""
								? message
								: `${rowFieldNames.get(accessor) ?? accessor}: ${message}`,
						)
						.join("; ");
					if (text === "") return null;
					return (
						<Text
							fontSize="xs"
							color="fg.error"
							data-testid="virtual-table-row-error"
						>
							{text}
						</Text>
					);
				},
			});
		}

		if (!readOnly) {
			cols.push({
				id: "_actions",
				header: labels.actionsHeader,
				enableSorting: false,
				cell: ({ row }) => {
					const index = rowIndexOf(row.index);
					return (
						<Flex gap="1" justify="flex-end">
							<IconButton
								aria-label={rowActionLabel(labels.editRowAction, index)}
								size="xs"
								variant="ghost"
								onClick={() => setDraft({ index })}
							>
								<Pencil size={14} aria-hidden="true" />
							</IconButton>
							{canRemove && (
								<IconButton
									aria-label={rowActionLabel(labels.deleteRowAction, index)}
									size="xs"
									variant="ghost"
									onClick={() => deleteRow(index)}
								>
									<Trash2 size={14} aria-hidden="true" />
								</IconButton>
							)}
						</Flex>
					);
				},
			});
		}

		return cols;
	}, [
		dataColumns,
		hasRowErrors,
		messagesFor,
		rowIndexOf,
		rowFieldNames,
		readOnly,
		canRemove,
		deleteRow,
		labels,
	]);

	const draftErrors = useMemo(
		() => (draft?.index == null ? undefined : messagesFor(draft.index)),
		[draft, messagesFor],
	);

	return (
		<Stack gap="2" data-testid="virtual-table">
			{canAdd && (
				<Flex justify="flex-end">
					<Button
						size="sm"
						variant="outline"
						onClick={() => setDraft({ index: null })}
					>
						<Plus size={16} aria-hidden="true" />
						{labels.addRow}
					</Button>
				</Flex>
			)}

			<VirtualTableDataTable
				field={field}
				rowSpec={rowSpec}
				columns={columns}
				paging={paging}
				// Read-only offers no handle at all: the column is injected
				// only when this callback is set.
				onRowReorder={readOnly ? undefined : reorderRow}
			/>

			{draft && (
				<VirtualTableRowDrawer
					rowSpec={rowSpec}
					initialValues={draft.index == null ? undefined : rows[draft.index]}
					initialErrors={draftErrors}
					title={draft.index == null ? labels.addRowTitle : labels.editRowTitle}
					onSave={saveDraft}
					onCancel={() => setDraft(null)}
				/>
			)}
		</Stack>
	);
}
VirtualTableEditor.displayName = "VirtualTableEditor";

interface RowActionsProviderProps {
	/** The row's position in the whole array, not on its page. */
	index: number;
	onEdit: (draft: RowDraft) => void;
	children: ReactNode;
}

/** Tells a row's cells how to open it — the edit drawer, as the row's pencil
 * does. Memoised per row, so a cell does not re-render for a new object
 * that says the same thing. */
function RowActionsProvider({
	index,
	onEdit,
	children,
}: RowActionsProviderProps) {
	const actions = useMemo(
		() => ({ editRow: () => onEdit({ index }) }),
		[index, onEdit],
	);
	return (
		<ReferenceCellRowContext.Provider value={actions}>
			{children}
		</ReferenceCellRowContext.Provider>
	);
}
RowActionsProvider.displayName = "RowActionsProvider";
