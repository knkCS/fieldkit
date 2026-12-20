import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { VirtualTableSettings } from "../../../schema/field-types/virtual-table";
import type { Field } from "../../../schema/types";
import type { FieldKitAdapters } from "../../adapters";
import { FieldKitProvider } from "../../provider";
import { SpecForm, type SpecFormLabels } from "../../spec-form/spec-form";

/**
 * A Virtual Table read through SpecForm's read mode (read-a-virtual-table):
 * the table it is edited in, read only, with a "View row" drawer. No
 * FormProvider anywhere — read mode must not need a form (ADR-0030).
 */

const ACCESSOR = "line_items";

function rowField(
	fieldType: string,
	name: string,
	accessor: string,
	extra: Partial<Field["config"]> = {},
): Field {
	return {
		field_type: fieldType,
		config: {
			name,
			api_accessor: accessor,
			required: false,
			instructions: "",
			...extra,
		},
		settings: null,
		children: null,
		system: false,
	};
}

const ROW_SPEC: Field[] = [
	rowField("text", "Description", "description"),
	rowField("number", "Quantity", "quantity"),
	rowField("text", "Internal note", "internal_note", { hidden: true }),
];

function lineItems(
	settings: VirtualTableSettings | null,
	children: Field[] | null,
): Field<VirtualTableSettings> {
	return {
		field_type: "virtual_table",
		config: {
			name: "Line items",
			api_accessor: ACCESSOR,
			required: false,
			instructions: "",
		},
		settings,
		children,
		system: false,
	};
}

function renderRead({
	schema,
	values,
	adapters = {},
	labels,
}: {
	schema: Field[];
	values: Record<string, unknown>;
	adapters?: FieldKitAdapters;
	labels?: SpecFormLabels;
}) {
	return render(
		<ChakraProvider value={defaultSystem}>
			<FieldKitProvider plugins={builtInFieldTypes} adapters={adapters}>
				<SpecForm schema={schema} mode="read" values={values} labels={labels} />
			</FieldKitProvider>
		</ChakraProvider>,
	);
}

const ROWS = [
	{ _id: "r1", description: "Binding", quantity: 3, internal_note: "secret" },
	{ _id: "r2", description: "Cover", quantity: 1 },
];

describe("Virtual Table — read mode's table", () => {
	it("shows one column per visible Row Spec Field and one row per stored row", () => {
		renderRead({
			schema: [lineItems({}, ROW_SPEC)],
			values: { [ACCESSOR]: ROWS },
		});

		const table = screen.getByRole("table");
		expect(
			within(table).getByRole("columnheader", { name: "Description" }),
		).toBeInTheDocument();
		expect(
			within(table).getByRole("columnheader", { name: "Quantity" }),
		).toBeInTheDocument();
		expect(within(table).queryByText("Internal note")).not.toBeInTheDocument();
		expect(within(table).getByText("Binding")).toBeInTheDocument();
		expect(within(table).getByText("Cover")).toBeInTheDocument();
		// Header row plus one per stored row.
		expect(within(table).getAllByRole("row")).toHaveLength(3);
		expect(screen.queryByText("2 rows")).not.toBeInTheDocument();
	});

	it("draws a linked Row Spec the Consumer resolved beforehand", () => {
		const getSchema = vi.fn();
		renderRead({
			schema: [lineItems({ blueprint: "line_item_bp" }, ROW_SPEC)],
			values: { [ACCESSOR]: ROWS },
			adapters: { blueprint: { getSchema, getData: vi.fn() } },
		});

		expect(
			screen.getByRole("columnheader", { name: "Description" }),
		).toBeInTheDocument();
		expect(screen.getByText("Binding")).toBeInTheDocument();
		expect(getSchema).not.toHaveBeenCalled();
	});

	it("resolves an unresolved linked Row Spec through the Blueprint Adapter, showing it loads", async () => {
		let answer: (fields: Field[]) => void = () => undefined;
		const getSchema = vi.fn(
			() =>
				new Promise<Field[]>((resolve) => {
					answer = resolve;
				}),
		);
		renderRead({
			schema: [lineItems({ blueprint: "line_item_bp" }, null)],
			values: { [ACCESSOR]: ROWS },
			adapters: { blueprint: { getSchema, getData: vi.fn() } },
		});

		expect(screen.getByText("Loading table schema...")).toBeInTheDocument();
		answer(ROW_SPEC);
		expect(
			await screen.findByRole("columnheader", { name: "Description" }),
		).toBeInTheDocument();
		expect(screen.getByText("Binding")).toBeInTheDocument();
		expect(getSchema).toHaveBeenCalledWith("line_item_bp");
	});

	it("says so when the linked Row Spec fails to load", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		renderRead({
			schema: [lineItems({ blueprint: "line_item_bp" }, null)],
			values: { [ACCESSOR]: ROWS },
			adapters: {
				blueprint: {
					getSchema: vi.fn().mockRejectedValue(new Error("boom")),
					getData: vi.fn(),
				},
			},
		});

		expect(
			await screen.findByText("Failed to load schema"),
		).toBeInTheDocument();
	});

	it("says so when a linked Row Spec has no adapter to resolve it", () => {
		renderRead({
			schema: [lineItems({ blueprint: "line_item_bp" }, null)],
			values: { [ACCESSOR]: ROWS },
		});

		expect(
			screen.getByText("Blueprint adapter not configured"),
		).toBeInTheDocument();
	});

	it("offers no Add row, no drag handle and no edit or delete action", () => {
		renderRead({
			schema: [lineItems({}, ROW_SPEC)],
			values: { [ACCESSOR]: ROWS },
		});

		expect(
			screen.queryByRole("button", { name: /add row/i }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /reorder/i }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /edit row/i }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /delete row/i }),
		).not.toBeInTheDocument();
		expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
	});

	it("pages by max_records_per_page as edit mode does", async () => {
		const user = userEvent.setup();
		renderRead({
			schema: [lineItems({ max_records_per_page: 2 }, ROW_SPEC)],
			values: {
				[ACCESSOR]: [
					{ _id: "a", description: "First" },
					{ _id: "b", description: "Second" },
					{ _id: "c", description: "Third" },
				],
			},
		});

		expect(screen.getByText("First")).toBeInTheDocument();
		expect(screen.getByText("Second")).toBeInTheDocument();
		expect(screen.queryByText("Third")).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Next page" }));

		expect(screen.getByText("Third")).toBeInTheDocument();
		expect(screen.queryByText("First")).not.toBeInTheDocument();
	});

	it("shows the empty-state line for no rows and for an absent value", () => {
		const { unmount } = renderRead({
			schema: [lineItems({}, ROW_SPEC)],
			values: { [ACCESSOR]: [] },
		});
		expect(screen.getByText("No rows yet.")).toBeInTheDocument();
		unmount();

		renderRead({ schema: [lineItems({}, ROW_SPEC)], values: {} });
		expect(screen.getByText("No rows yet.")).toBeInTheDocument();
		expect(screen.queryByText("—")).not.toBeInTheDocument();
	});

	it("leaves every other type's Unset value an em dash", () => {
		// `readsUnset` is the Virtual Table's alone: a Group with no rows
		// still reads as the em dash.
		const group: Field = {
			...rowField("group", "Contacts", "contacts"),
			children: [rowField("text", "Name", "name")],
		};
		renderRead({ schema: [group], values: { contacts: [] } });
		expect(screen.getByText("—")).toBeInTheDocument();
	});

	it("takes its strings from labels.fieldTypes.virtual_table", () => {
		renderRead({
			schema: [lineItems({}, ROW_SPEC)],
			values: { [ACCESSOR]: [] },
			labels: { fieldTypes: { virtual_table: { empty: "Keine Zeilen" } } },
		});
		expect(screen.getByText("Keine Zeilen")).toBeInTheDocument();
	});
});

describe("Virtual Table — read mode's View row drawer", () => {
	it("opens a row read, every visible Field in full and without inputs, and closes back to the table", async () => {
		const user = userEvent.setup();
		const long = "A long description ".repeat(20).trim();
		renderRead({
			schema: [
				lineItems({}, [...ROW_SPEC, rowField("boolean", "Taxed", "taxed")]),
			],
			values: {
				[ACCESSOR]: [
					ROWS[0],
					{ _id: "r2", description: long, quantity: 7, taxed: true },
				],
			},
		});

		await user.click(screen.getByRole("button", { name: "View row 2" }));

		const drawer = await screen.findByTestId("virtual-table-row-view");
		expect(within(drawer).getByText(long)).toBeInTheDocument();
		expect(within(drawer).getByText("7")).toBeInTheDocument();
		expect(within(drawer).getByText("Yes")).toBeInTheDocument();
		expect(within(drawer).getByText("Description")).toBeInTheDocument();
		expect(within(drawer).queryByText("Internal note")).not.toBeInTheDocument();
		expect(within(drawer).queryByRole("textbox")).not.toBeInTheDocument();
		expect(within(drawer).queryByRole("spinbutton")).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Save" }),
		).not.toBeInTheDocument();
		expect(
			screen.getByRole("heading", { name: "View row" }),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Close" }));

		await waitFor(() =>
			expect(
				screen.queryByTestId("virtual-table-row-view"),
			).not.toBeInTheDocument(),
		);
		expect(screen.getByRole("table")).toBeInTheDocument();
	});

	// A Condition naming a `hidden` Field never holds (ADR-0032), so this Row
	// Spec shows none of its Fields in any row.
	const ALL_CONDITIONED: Field[] = [
		rowField("text", "Kind", "kind", { hidden: true }),
		rowField("text", "Description", "description", {
			condition: { field: "kind", operator: "eq", value: "article" },
		}),
		rowField("number", "Quantity", "quantity", {
			condition: { field: "kind", operator: "eq", value: "article" },
		}),
	];

	it("says the row has no Fields to show when every Field's Condition fails in it", async () => {
		const user = userEvent.setup();
		renderRead({
			schema: [lineItems({}, ALL_CONDITIONED)],
			values: {
				[ACCESSOR]: [
					{ _id: "r1", kind: "article", description: "Binding", quantity: 3 },
				],
			},
			labels: {
				fieldTypes: { virtual_table: { noRowSpecFields: "Keine Felder." } },
			},
		});

		await user.click(screen.getByRole("button", { name: "View row 1" }));
		const drawer = await screen.findByTestId("virtual-table-row-view");
		expect(within(drawer).getByText("Keine Felder.")).toBeInTheDocument();
		expect(within(drawer).queryByText("Binding")).not.toBeInTheDocument();
	});

	it("shows a row's visible Fields, and no line, when only some Conditions fail", async () => {
		const user = userEvent.setup();
		renderRead({
			schema: [
				lineItems({}, [
					rowField("text", "Kind", "kind"),
					rowField("text", "Description", "description", {
						condition: { field: "kind", operator: "eq", value: "article" },
					}),
				]),
			],
			values: {
				[ACCESSOR]: [{ _id: "r1", kind: "note", description: "Binding" }],
			},
		});

		await user.click(screen.getByRole("button", { name: "View row 1" }));
		const drawer = await screen.findByTestId("virtual-table-row-view");
		expect(within(drawer).getByText("note")).toBeInTheDocument();
		expect(within(drawer).queryByText("Binding")).not.toBeInTheDocument();
		expect(
			within(drawer).queryByText("This row has no fields to show."),
		).not.toBeInTheDocument();
	});

	it("falls back to the English line, true of an all-hidden row, when the labels leave it out", async () => {
		const user = userEvent.setup();
		renderRead({
			schema: [lineItems({}, ALL_CONDITIONED)],
			values: { [ACCESSOR]: [{ _id: "r1", kind: "article", quantity: 3 }] },
		});

		await user.click(screen.getByRole("button", { name: "View row 1" }));
		const drawer = await screen.findByTestId("virtual-table-row-view");
		expect(
			within(drawer).getByText("This row has no fields to show."),
		).toBeInTheDocument();
	});

	it("names the action and the drawer from the labels", async () => {
		const user = userEvent.setup();
		renderRead({
			schema: [lineItems({}, ROW_SPEC)],
			values: { [ACCESSOR]: ROWS },
			labels: {
				fieldTypes: {
					virtual_table: {
						viewRow: "Zeile ansehen",
						viewRowAction: "Zeile {index} ansehen",
						actionsHeader: "Aktionen",
						close: "Schließen",
					},
				},
			},
		});

		expect(
			screen.getByRole("columnheader", { name: "Aktionen" }),
		).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Zeile 1 ansehen" }));
		expect(
			await screen.findByRole("heading", { name: "Zeile ansehen" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Schließen" }),
		).toBeInTheDocument();
	});
});
