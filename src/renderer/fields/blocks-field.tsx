import {
	Box,
	type BoxProps,
	Button,
	Flex,
	IconButton,
	Text,
} from "@chakra-ui/react";
import { FormField } from "@knkcs/anker/forms";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useFieldArray, useFormContext } from "react-hook-form";
import type { BlocksSettings } from "../../schema/field-types/blocks";
import type { FieldProps } from "../../schema/plugin";
import { mintId } from "../../schema/row-ids";
import { getDefaultValues } from "../../schema/zod-builder";
import { useFieldKit } from "../provider";
import { NestedItemFields } from "./item-fields";

export function BlocksField({ field, readOnly }: FieldProps<BlocksSettings>) {
	const { control } = useFormContext();
	const { getAllPlugins } = useFieldKit();
	const { config, settings } = field;
	const accessor = config.api_accessor;
	const allowedBlocks = settings?.allowed_blocks ?? [];

	const {
		fields: items,
		append,
		remove,
		move,
	} = useFieldArray({
		control,
		name: accessor,
	});

	const [showTypePicker, setShowTypePicker] = useState(false);

	// A Group's caps, with its meaning (ADR-0032): at `max_items` no Block can
	// be added, at `min_items` none removed. The picker is shown only while a
	// Block can still be added, so adding the last allowed one closes it.
	const canAdd =
		settings?.max_items === undefined || items.length < settings.max_items;
	const canRemove =
		settings?.min_items === undefined || items.length > settings.min_items;

	const getBlockDef = (type: string) =>
		allowedBlocks.find((b) => b.type === type);

	const addBlock = (blockType: string) => {
		// Seeded from the chosen type's own fields, the way a group row is
		// seeded from its children (#38) — a block's fields just live in
		// `settings.allowed_blocks[].fields` rather than in `children`.
		//
		// `_type` is written last on purpose: it identifies the block and
		// decides which fields render, so a field defaulting to that accessor
		// must not be able to overwrite it. `_id` rides beside it (ADR-0023).
		const defaults = getDefaultValues(
			getBlockDef(blockType)?.fields ?? [],
			getAllPlugins(),
		);
		append({ ...defaults, _id: mintId(), _type: blockType });
		setShowTypePicker(false);
	};

	return (
		<FormField
			name={accessor}
			label={config.name}
			helperText={config.instructions || undefined}
			required={config.required}
			readOnly={readOnly}
		>
			{() => (
				<Box>
					{!readOnly && canAdd && (
						<Flex justify="flex-end" mb={2}>
							<Button
								size="sm"
								variant="outline"
								onClick={() => setShowTypePicker(!showTypePicker)}
							>
								<Plus size={16} />
								Add block
							</Button>
						</Flex>
					)}

					{showTypePicker && !readOnly && canAdd && (
						<Flex
							borderWidth="1px"
							borderColor="border"
							borderRadius="md"
							p={2}
							mb={2}
							gap={2}
							flexWrap="wrap"
						>
							{allowedBlocks.map((block) => (
								<Button
									key={block.type}
									size="sm"
									variant="outline"
									onClick={() => addBlock(block.type)}
								>
									{block.name}
								</Button>
							))}
							{allowedBlocks.length === 0 && (
								<Text fontSize="sm" color="fg.muted">
									No block types configured
								</Text>
							)}
						</Flex>
					)}

					{items.map((item, index) => {
						const blockType = (item as Record<string, unknown>)._type as
							| string
							| undefined;
						const blockDef = blockType ? getBlockDef(blockType) : undefined;
						const blockFields = blockDef?.fields ?? [];

						return (
							<BlockFrame key={item.id} mb={2}>
								<Flex justify="space-between" align="center" mb={2}>
									<BlockTitle name={blockDef?.name} type={blockType} />
									{!readOnly && (
										<Flex gap={1}>
											{index > 0 && (
												<IconButton
													aria-label="Move up"
													size="xs"
													variant="ghost"
													onClick={() => move(index, index - 1)}
												>
													<ArrowUp size={14} />
												</IconButton>
											)}
											{index < items.length - 1 && (
												<IconButton
													aria-label="Move down"
													size="xs"
													variant="ghost"
													onClick={() => move(index, index + 1)}
												>
													<ArrowDown size={14} />
												</IconButton>
											)}
											{canRemove && (
												<IconButton
													aria-label={`Remove block ${index + 1}`}
													size="xs"
													variant="ghost"
													onClick={() => remove(index)}
												>
													<Trash2 size={14} />
												</IconButton>
											)}
										</Flex>
									)}
								</Flex>
								{blockFields.length > 0 && (
									<NestedItemFields
										childFields={blockFields}
										parentAccessor={accessor}
										index={index}
										readOnly={readOnly}
									/>
								)}
							</BlockFrame>
						);
					})}

					{items.length === 0 && (
						<Text fontSize="sm" color="fg.muted" fontStyle="italic">
							No blocks added yet.
						</Text>
					)}
				</Box>
			)}
		</FormField>
	);
}
BlocksField.displayName = "BlocksField";

/** One Block's frame — shared with read mode's BlocksReadValue, so a Block
 * ends where it ends in both modes. */
export function BlockFrame({ children, ...rest }: BoxProps) {
	return (
		<Box
			borderWidth="1px"
			borderColor="border"
			borderRadius="md"
			p={4}
			{...rest}
		>
			{children}
		</Box>
	);
}
BlockFrame.displayName = "BlockFrame";

/** A Block's heading: its Block Type's name, else the `_type` it names. */
export function BlockTitle({
	name,
	type,
}: {
	name: string | undefined;
	type: string | undefined;
}) {
	return (
		<Text fontSize="sm" fontWeight="medium">
			{name ?? type ?? "Unknown block"}
		</Text>
	);
}
BlockTitle.displayName = "BlockTitle";
