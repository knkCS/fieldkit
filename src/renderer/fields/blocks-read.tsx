// src/renderer/fields/blocks-read.tsx
import { Box, Stack } from "@chakra-ui/react";
import type { BlocksSettings } from "../../schema/field-types/blocks";
import type { ReadProps } from "../../schema/plugin";
import { ReadRecordFields } from "../spec-form/read-fields";
import { BlockFrame, BlockTitle } from "./blocks-field";
import { EmptyReadValue } from "./empty-value";

/**
 * A Blocks Field in read mode: every Block in the form's frame under the
 * form's heading, its Fields — its Block Type's — laid out as a Group row's
 * are. Each Block is its own record, so a Condition reads its sibling in that
 * Block (ADR-0032) and two Blocks of one Field can show different Fields.
 *
 * It bypasses `BlocksCell`, as GroupReadValue bypasses `GroupCell`: a cell
 * has one row of height and counts; read mode has the page and shows them.
 */
export function BlocksReadValue({
	field,
	value,
	renderChild,
}: ReadProps<BlocksSettings>) {
	if (!Array.isArray(value)) return <EmptyReadValue />;
	// Read leniently, as `records()` does: a stored Spec is not trusted to
	// hold a list here.
	const allowed = field.settings?.allowed_blocks;
	const blockTypes = Array.isArray(allowed) ? allowed : [];

	return (
		<Stack gap="2">
			{value.map((block, index) => {
				const record = (block ?? {}) as Record<string, unknown>;
				const type =
					typeof record._type === "string" ? record._type : undefined;
				const blockType = blockTypes.find((b) => b?.type === type);
				const fields = Array.isArray(blockType?.fields) ? blockType.fields : [];
				return (
					<BlockFrame
						// A Block's `_id` (ADR-0023); the position for one stored
						// without.
						key={
							typeof record._id === "string"
								? record._id
								: `${field.config.api_accessor}-${index}`
						}
						data-testid="blocks-read-block"
					>
						<Box mb={fields.length > 0 ? 2 : 0}>
							<BlockTitle name={blockType?.name} type={type} />
						</Box>
						{fields.length > 0 && (
							<ReadRecordFields
								fields={fields}
								record={block}
								renderChild={renderChild}
							/>
						)}
					</BlockFrame>
				);
			})}
		</Stack>
	);
}
BlocksReadValue.displayName = "BlocksReadValue";
