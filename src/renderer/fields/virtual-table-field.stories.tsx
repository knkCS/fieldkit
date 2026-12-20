import type { Meta, StoryObj } from "@storybook/react";
import { builtInFieldTypes } from "../../schema/field-types";
import type { VirtualTableSettings } from "../../schema/field-types/virtual-table";
import type { Field } from "../../schema/types";
import { createFakeReferenceAdapter } from "../../test/fake-reference-adapter";
import type { FieldKitAdapters } from "../adapters";
import { FieldKitProvider } from "../provider";
import { SpecForm } from "../spec-form/spec-form";
import {
	FieldStoryWrapper,
	type FieldStoryWrapperProps,
} from "./__stories__/field-story-wrapper";

function rowField(
	fieldType: string,
	name: string,
	accessor: string,
	required = false,
): Field {
	return {
		field_type: fieldType,
		config: { name, api_accessor: accessor, required, instructions: "" },
		settings: null,
		children: null,
		system: false,
	};
}

/** A line-items table: what one row of an order holds. */
const ROW_SPEC: Field[] = [
	rowField("text", "Description", "description", true),
	rowField("number", "Quantity", "quantity"),
	rowField("number", "Unit price", "unit_price"),
	rowField("boolean", "Taxed", "taxed"),
];

function lineItems(
	settings: VirtualTableSettings,
	children: Field[] | null,
	instructions = "",
): Field<VirtualTableSettings> {
	return {
		field_type: "virtual_table",
		config: {
			name: "Line items",
			api_accessor: "line_items",
			required: false,
			instructions,
		},
		settings,
		children,
		system: false,
	};
}

const ROWS = [
	{ description: "Binding", quantity: 2, unit_price: 12.5, taxed: true },
	{ description: "Cover", quantity: 1, unit_price: 40, taxed: true },
	{ description: "Proof copy", quantity: 3, unit_price: 5, taxed: false },
	{ description: "Delivery", quantity: 1, unit_price: 9.9, taxed: false },
	{ description: "Handling", quantity: 1, unit_price: 2.5, taxed: false },
];

/** Stands in for a Consumer's Blueprint backend: the linked Row Spec, fetched. */
const mockBlueprintAdapter: FieldKitAdapters["blueprint"] = {
	getSchema: async (_blueprintId: string) => ROW_SPEC,
	getData: async (_blueprintId: string, _query) => ({
		items: [],
		total: 0,
		page: 1,
		page_size: 25,
	}),
};

const slowBlueprintAdapter: FieldKitAdapters["blueprint"] = {
	getSchema: async (_blueprintId: string) => {
		await new Promise((resolve) => setTimeout(resolve, 60000));
		return [];
	},
	getData: async (_blueprintId: string, _query) => ({
		items: [],
		total: 0,
		page: 1,
		page_size: 25,
	}),
};

const meta = {
	title: "Fields/Virtual Table",
	component: FieldStoryWrapper,
	parameters: { layout: "padded" },
} satisfies Meta<typeof FieldStoryWrapper>;

export default meta;
type Story = StoryObj<FieldStoryWrapperProps>;

export const EmbeddedRowSpec: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems({}, ROW_SPEC, "Add, edit and delete rows of this order"),
			]}
			defaultValues={{ line_items: ROWS.slice(0, 3) }}
		/>
	),
};

export const LinkedRowSpec: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{ blueprint: "line_item_bp" },
					null,
					"The Row Spec comes from a Blueprint, through the adapter",
				),
			]}
			defaultValues={{ line_items: ROWS.slice(0, 2) }}
			adapters={{ blueprint: mockBlueprintAdapter }}
		/>
	),
};

export const Paged: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{ max_records_per_page: 2 },
					ROW_SPEC,
					"Two rows per page, paged over the stored array",
				),
			]}
			defaultValues={{ line_items: ROWS }}
		/>
	),
};

export const ReadOnly: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[lineItems({}, ROW_SPEC, "No add, no edit, no delete")]}
			defaultValues={{ line_items: ROWS.slice(0, 3) }}
			readOnly
		/>
	),
};

export const InvalidRow: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{},
					ROW_SPEC,
					"Submit to see row 2's missing description reported on its row",
				),
			]}
			defaultValues={{
				line_items: [
					{ description: "Binding", quantity: 2, unit_price: 12.5 },
					{ description: "", quantity: 1, unit_price: 40 },
				],
			}}
		/>
	),
};

export const Capped: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{ min_items: 1, max_items: 3 },
					ROW_SPEC,
					"Between one and three rows: Add row and delete come and go with the caps",
				),
			]}
			defaultValues={{ line_items: ROWS.slice(0, 3) }}
		/>
	),
};

export const EmptyTable: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[lineItems({}, ROW_SPEC, "Nothing stored yet")]}
			defaultValues={{ line_items: [] }}
		/>
	),
};

export const Loading: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{ blueprint: "line_item_bp" },
					null,
					"This table's adapter never resolves, showing the loading state",
				),
			]}
			defaultValues={{ line_items: [] }}
			adapters={{ blueprint: slowBlueprintAdapter }}
		/>
	),
};

export const NoAdapter: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{ blueprint: "line_item_bp" },
					null,
					"A linked Row Spec with no adapter configured",
				),
			]}
			defaultValues={{ line_items: [] }}
		/>
	),
};

/** SpecForm's read mode, with no form around it: the table read only, a
 * "View row" per row opening it read in a drawer. */
function ReadModeStory({
	field,
	rows,
	adapters,
}: {
	field: Field<VirtualTableSettings>;
	rows: Record<string, unknown>[];
	adapters?: FieldKitAdapters;
}) {
	return (
		<FieldKitProvider plugins={builtInFieldTypes} adapters={adapters}>
			<SpecForm schema={[field]} mode="read" values={{ line_items: rows }} />
		</FieldKitProvider>
	);
}
ReadModeStory.displayName = "ReadModeStory";

const ROWS_WITH_IDS = ROWS.map((row, index) => ({
	_id: `row-${index}`,
	...row,
}));

export const ReadMode: Story = {
	render: () => (
		<ReadModeStory
			field={lineItems(
				{ max_records_per_page: 3 },
				ROW_SPEC,
				"Read mode: the same table, paged, with View row",
			)}
			rows={ROWS_WITH_IDS}
		/>
	),
};

export const ReadModeLinked: Story = {
	render: () => (
		<ReadModeStory
			field={lineItems({ blueprint: "line_item_bp" }, null)}
			rows={ROWS_WITH_IDS.slice(0, 2)}
			adapters={{ blueprint: mockBlueprintAdapter }}
		/>
	),
};

export const ReadModeEmpty: Story = {
	render: () => <ReadModeStory field={lineItems({}, ROW_SPEC)} rows={[]} />,
};

/** A Row Spec whose columns point at Contents: one Single Reference, one
 * Reference Tree. */
const REFERENCE_ROW_SPEC: Field[] = [
	rowField("text", "Description", "description"),
	{
		...rowField("single_reference", "Author", "author"),
		settings: { blueprints: [], pin_mode: "none" },
	},
	{
		...rowField("reference", "Sources", "sources"),
		settings: { blueprints: [], pin_mode: "none" },
	},
];

const REFERENCE_ROWS = [
	{
		_id: "ref-row-1",
		description: "Binding",
		author: { _id: "a1", id: "author-1" },
		sources: [
			{ _id: "s1", id: "article-1" },
			{ _id: "s2", id: "article-2", children: [{ _id: "s3", id: "gone-1" }] },
		],
	},
	{
		_id: "ref-row-2",
		description: "Cover",
		author: { _id: "a2", id: "author-2" },
		sources: [{ _id: "s4", id: "article-3" }],
	},
];

const referenceAdapter = createFakeReferenceAdapter();

/** Reference cells named, the page's names resolved in one `fetch`; the
 * count of several opens their names, with "Edit" opening the row. */
export const References: Story = {
	render: () => (
		<FieldStoryWrapper
			fields={[
				lineItems(
					{},
					REFERENCE_ROW_SPEC,
					"Click a count for its References, then Edit to open the row",
				),
			]}
			defaultValues={{ line_items: REFERENCE_ROWS }}
			adapters={{ reference: referenceAdapter }}
		/>
	),
};

/** The same in read mode: the popover lists the names and offers no Edit. */
export const ReadModeReferences: Story = {
	render: () => (
		<ReadModeStory
			field={lineItems({}, REFERENCE_ROW_SPEC)}
			rows={REFERENCE_ROWS}
			adapters={{ reference: referenceAdapter }}
		/>
	),
};
