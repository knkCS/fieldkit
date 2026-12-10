// src/renderer/fields/blocks-read.tsx
import { Box, Stack, Text } from "@chakra-ui/react";
import type { BlocksSettings } from "../../schema/field-types/blocks";
import type { ReadProps } from "../../schema/plugin";
import { EmptyReadValue } from "./empty-value";
import { ReadRecordFields } from "./group-read";

/**
 * A Blocks Field in read mode: every Block framed and headed by its Block
 * Type's name as the form frames it, its Fields — its Block Type's — laid out
 * as a Group row's are. Each Block is its own record, so a Condition reads its
 * sibling in that Block (ADR-0032) and two Blocks of one Field can show
 * different Fields.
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
	const allowed = field.settings?.allowed_blocks;
	const blockTypes = Array.isArray(allowed) ? allowed : [];

	return (
		<Stack gap="2">
			{value.map((block, index) => {
				const record =
					block !== null && typeof block === "object" && !Array.isArray(block)
						? (block as Record<string, unknown>)
						: {};
				const type = typeof record._type === "string" ? record._type : null;
				const blockType = type
					? blockTypes.find((b) => b?.type === type)
					: undefined;
				const fields = Array.isArray(blockType?.fields) ? blockType.fields : [];
				const id = typeof record._id === "string" ? record._id : null;
				return (
					// BlocksField's Block frame, so a Block ends where it ends in
					// both modes.
					<Box
						key={id ?? `${field.config.api_accessor}-${index}`}
						borderWidth="1px"
						borderColor="border"
						borderRadius="md"
						p={4}
						data-testid="blocks-read-block"
					>
						<Text fontSize="sm" fontWeight="medium" mb={fields.length ? 2 : 0}>
							{blockType?.name ?? type ?? "Unknown block"}
						</Text>
						{fields.length > 0 && (
							<ReadRecordFields
								fields={fields}
								record={record}
								renderChild={renderChild}
							/>
						)}
					</Box>
				);
			})}
		</Stack>
	);
}
BlocksReadValue.displayName = "BlocksReadValue";
