// src/renderer/fields/virtual-table-row-drawer.tsx

import { Box, Stack, Text } from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { DrawerRoot } from "@knkcs/anker/components";
import { useEffect, useMemo, useRef } from "react";
import { FormProvider, useForm } from "react-hook-form";
import type { RenderReadValue } from "../../schema/plugin";
import type { Field } from "../../schema/types";
import { getDefaultValues, specToZodSchema } from "../../schema/zod-builder";
import { FormConditionRecord, shownInRecord } from "../condition-record";
import { FieldRenderer } from "../field-renderer";
import { useFieldTypeLabels } from "../field-type-labels";
import { useFieldKit } from "../provider";
import { ReadRecordFields } from "../spec-form/read-fields";
import {
	DEFAULT_VIRTUAL_TABLE_LABELS,
	type VirtualTableLabels,
} from "./virtual-table-labels";

export interface VirtualTableRowDrawerProps {
	/** The resolved Row Spec — the columns, rendered here as a form. */
	rowSpec: Field[];
	/** The row being edited, or undefined for a row being added. */
	initialValues?: Record<string, unknown>;
	/** Messages the Consumer's own form already holds against this row, keyed
	 * by column Accessor, so an invalid row opens with its errors showing
	 * rather than looking clean until the first save attempt. */
	initialErrors?: Record<string, string>;
	title: string;
	onSave: (values: Record<string, unknown>) => void;
	onCancel: () => void;
}

/**
 * One row of a Virtual Table, edited in a drawer.
 *
 * The Row Spec is rendered by fieldkit's own renderer, so every column brings
 * the control, the Zod type and the error message its Field Type already
 * defines — this drawer has no case for any of them.
 *
 * It edits a **draft**: its own form, seeded from the row, validated by the
 * Row Spec's own Schema. Cancelling drops the draft and writes nothing; only
 * saving hands values back, which is what makes cancel a discard rather than
 * an undo the Consumer's form would have to implement.
 *
 * Mounted only while open, so each open starts from the row it was given and
 * there is no stale draft to reset.
 */
export function VirtualTableRowDrawer({
	rowSpec,
	initialValues,
	initialErrors,
	title,
	onSave,
	onCancel,
}: VirtualTableRowDrawerProps) {
	const { getAllPlugins } = useFieldKit();
	const plugins = getAllPlugins();
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);

	const resolver = useMemo(
		() => zodResolver(specToZodSchema(rowSpec, plugins)),
		[rowSpec, plugins],
	);

	const defaults = useMemo(
		() => ({ ...getDefaultValues(rowSpec, plugins), ...initialValues }),
		[rowSpec, plugins, initialValues],
	);

	const methods = useForm({ resolver, defaultValues: defaults });
	const { setError } = methods;

	// The messages the row already carried, put back on the Fields they came
	// from. Set after the form exists rather than passed as state, because
	// react-hook-form owns the error store the renderer reads.
	//
	// Once, on open: the drawer is mounted only while open, and re-applying
	// them would put an error back on a Field the Author has since corrected.
	const errorsOnOpen = useRef(initialErrors);
	useEffect(() => {
		for (const [accessor, message] of Object.entries(
			errorsOnOpen.current ?? {},
		)) {
			if (accessor === "") continue;
			setError(accessor, { type: "server", message });
		}
	}, [setError]);

	const rowLevelError = initialErrors?.[""];

	const submit = methods.handleSubmit((values) => {
		// The Row Spec describes what a row *edits*, not everything a row
		// holds: a stored row carries keys no column names (a backend id), and
		// the row array's Zod type passes them through for exactly that reason.
		// So the edited row goes back on top of the one that came in.
		onSave({ ...initialValues, ...values });
	});

	return (
		<DrawerRoot
			open
			onClose={onCancel}
			title={title}
			onSave={submit}
			saveLabel={labels.save}
			closeLabel={labels.cancel}
		>
			<Stack gap="4" data-testid="virtual-table-row-drawer">
				{rowLevelError !== undefined && (
					<Text fontSize="sm" color="fg.error">
						{rowLevelError}
					</Text>
				)}
				{rowSpec.length === 0 ? (
					<Text fontSize="sm" color="fg.muted">
						{labels.noRowSpecFields}
					</Text>
				) : (
					<FormProvider {...methods}>
						{/* The row is its own record (ADR-0032), in a form of its
						    own: the record around the Virtual Table is not it. */}
						<FormConditionRecord fields={rowSpec}>
							<FieldRenderer schema={rowSpec} />
						</FormConditionRecord>
					</FormProvider>
				)}
			</Stack>
		</DrawerRoot>
	);
}
VirtualTableRowDrawer.displayName = "VirtualTableRowDrawer";

export interface VirtualTableRowViewDrawerProps {
	/** The resolved Row Spec, hidden columns already dropped. */
	rowSpec: Field[];
	/** The row being read. */
	row: Record<string, unknown>;
	/** Read mode's own value rendering, as `ReadProps` hands it over: the
	 * plugin's `readComponent`, else its cell. */
	renderChild: RenderReadValue;
	onClose: () => void;
}

/**
 * One row of a Virtual Table, read in a drawer — read mode's "View row".
 *
 * Its Fields are laid out as read mode lays out any record's (a Group row's, a
 * Fieldset's), through `ReadRecordFields` and the `renderChild` read mode
 * handed the table: each value in full, where its cell had one line of
 * height, and no input anywhere. A Field whose Condition does not hold in
 * this row is left out, as the edit drawer would not show it (ADR-0032).
 *
 * When no Field is left to show — a Row Spec without Fields, or one whose
 * every Field's Condition fails in this row — the drawer says so with the
 * `noRowSpecFields` line rather than opening on an empty body, which reads
 * as a failure to load (#598). Asked of `shownInRecord`, the rule
 * `ReadRecordFields` lays the row out by, so the two cannot disagree.
 * The edit drawer above still asks only whether the Row Spec has Fields; #598
 * changed read mode's drawer alone.
 *
 * No Save: there is nothing to save. Only the close button, which returns to
 * the table.
 */
export function VirtualTableRowViewDrawer({
	rowSpec,
	row,
	renderChild,
	onClose,
}: VirtualTableRowViewDrawerProps) {
	const labels = useFieldTypeLabels<VirtualTableLabels>(
		"virtual_table",
		DEFAULT_VIRTUAL_TABLE_LABELS,
	);
	const nothingShown = useMemo(
		() => shownInRecord(rowSpec, row).length === 0,
		[rowSpec, row],
	);
	return (
		<DrawerRoot
			open
			onClose={onClose}
			title={labels.viewRow}
			closeLabel={labels.close}
		>
			<Box data-testid="virtual-table-row-view">
				{nothingShown ? (
					<Text fontSize="sm" color="fg.muted">
						{labels.noRowSpecFields}
					</Text>
				) : (
					<ReadRecordFields
						fields={rowSpec}
						record={row}
						renderChild={renderChild}
					/>
				)}
			</Box>
		</DrawerRoot>
	);
}
VirtualTableRowViewDrawer.displayName = "VirtualTableRowViewDrawer";
