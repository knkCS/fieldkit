// src/renderer/fields/fieldset-read.tsx
import { Box } from "@chakra-ui/react";
import type { FieldsetSettings } from "../../schema/field-types/fieldset";
import type { ReadProps } from "../../schema/plugin";
import { FieldsetCell } from "../../table/cells/fieldset-cell";
import { ReadRecordFields } from "./group-read";

/**
 * A Fieldset in read mode: its one record framed as the form frames it, its
 * Fields laid out as a Group row's are — so a child whose Condition does not
 * hold against the record is not shown (ADR-0032), as the form would not
 * show it.
 *
 * Unresolved (no `children`), read mode has no Fields to lay the record out
 * by: the form self-resolves through the blueprint Adapter, but read mode
 * reads the stored value and fetches nothing. The table cell's one-line
 * summary of the record's values stays the honest answer there.
 */
export function FieldsetReadValue({
	field,
	value,
	renderChild,
}: ReadProps<FieldsetSettings>) {
	if (field.children == null)
		return <FieldsetCell field={field} value={value} />;
	return (
		// FieldsetField's RecordFrame, so the record ends where it ends in both
		// modes.
		<Box
			borderWidth="1px"
			borderColor="border"
			borderRadius="md"
			p={4}
			data-testid="fieldset-read-record"
		>
			<ReadRecordFields
				fields={field.children}
				record={value}
				renderChild={renderChild}
			/>
		</Box>
	);
}
FieldsetReadValue.displayName = "FieldsetReadValue";
