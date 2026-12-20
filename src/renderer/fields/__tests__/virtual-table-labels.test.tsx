import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { VirtualTableSettings } from "../../../schema/field-types/virtual-table";
import type { Field } from "../../../schema/types";
import { specToZodSchema } from "../../../schema/zod-builder";
import { VirtualTableCell } from "../../../table/cells/virtual-table-cell";
import { FieldTypeLabelsProvider } from "../../field-type-labels";
import { FieldKitProvider } from "../../provider";
import { SpecForm } from "../../spec-form/spec-form";
import type { VirtualTableLabels } from "../virtual-table-labels";

const ACCESSOR = "line_items";

function rowField(name: string, accessor: string, required = false): Field {
	return {
		field_type: "text",
		config: { name, api_accessor: accessor, required, instructions: "" },
		settings: null,
		children: null,
		system: false,
	};
}

function lineItems(
	children: Field[] | null = [rowField("Description", "description", true)],
	settings: VirtualTableSettings | null = null,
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

const GERMAN: Required<VirtualTableLabels> = {
	rowSingular: "Zeile",
	rowPlural: "Zeilen",
	empty: "Keine Zeilen.",
	addRow: "Zeile hinzufügen",
	addRowTitle: "Neue Zeile",
	editRowTitle: "Zeile bearbeiten",
	viewRow: "Zeile ansehen",
	editRowAction: "Zeile {index} bearbeiten",
	deleteRowAction: "Zeile {index} löschen",
	viewRowAction: "Zeile {index} ansehen",
	actionsHeader: "Aktionen",
	issueHeader: "Problem",
	save: "Speichern",
	cancel: "Abbrechen",
	close: "Schließen",
	noRowSpecFields: "Keine Felder.",
	loadingRowSpec: "Lädt…",
	rowSpecLoadFailed: "Fehler",
	blueprintAdapterMissing: "Kein Blueprint-Adapter",
};

function renderEdit(
	field: Field<VirtualTableSettings>,
	rows: Record<string, unknown>[],
	labels?: VirtualTableLabels,
) {
	function Harness() {
		const methods = useForm({
			resolver: zodResolver(specToZodSchema([field], builtInFieldTypes)),
			defaultValues: { [ACCESSOR]: rows },
		});
		return (
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider plugins={builtInFieldTypes}>
					<FormProvider {...methods}>
						<form onSubmit={methods.handleSubmit(() => undefined)} noValidate>
							<SpecForm
								schema={[field]}
								labels={
									labels ? { fieldTypes: { virtual_table: labels } } : undefined
								}
							/>
							<button type="submit">Submit</button>
						</form>
					</FormProvider>
				</FieldKitProvider>
			</ChakraProvider>
		);
	}
	return render(<Harness />);
}

function renderRead(
	field: Field<VirtualTableSettings>,
	rows: Record<string, unknown>[],
	labels?: VirtualTableLabels,
) {
	return render(
		<ChakraProvider value={defaultSystem}>
			<FieldKitProvider plugins={builtInFieldTypes}>
				<SpecForm
					schema={[field]}
					mode="read"
					values={{ [ACCESSOR]: rows }}
					labels={
						labels ? { fieldTypes: { virtual_table: labels } } : undefined
					}
				/>
			</FieldKitProvider>
		</ChakraProvider>,
	);
}

describe("virtual_table — field-type labels (fieldkit#306)", () => {
	it("shows the given empty line and add button", () => {
		renderEdit(lineItems(), [], GERMAN);
		expect(screen.getByText("Keine Zeilen.")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Zeile hinzufügen" }),
		).toBeInTheDocument();
		expect(screen.queryByText("No rows yet.")).not.toBeInTheDocument();
	});

	it("names the actions column and each row's actions with the given text", () => {
		renderEdit(
			lineItems(),
			[
				{ _id: "a", description: "One" },
				{ _id: "b", description: "Two" },
			],
			GERMAN,
		);
		expect(
			screen.getByRole("columnheader", { name: "Aktionen" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Zeile 2 bearbeiten" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Zeile 1 löschen" }),
		).toBeInTheDocument();
	});

	it("titles the drawer and its buttons with the given text", async () => {
		const user = userEvent.setup();
		renderEdit(lineItems(), [{ _id: "a", description: "One" }], GERMAN);

		await user.click(
			screen.getByRole("button", { name: "Zeile 1 bearbeiten" }),
		);
		const editing = await screen.findByRole("dialog");
		expect(within(editing).getByText("Zeile bearbeiten")).toBeInTheDocument();
		expect(
			within(editing).getByRole("button", { name: "Speichern" }),
		).toBeInTheDocument();
		await user.click(
			within(editing).getByRole("button", { name: "Abbrechen" }),
		);

		await user.click(screen.getByRole("button", { name: "Zeile hinzufügen" }));
		const adding = await screen.findByRole("dialog");
		expect(within(adding).getByText("Neue Zeile")).toBeInTheDocument();
	});

	it("says a Row Spec without Fields has none in the given text", async () => {
		const user = userEvent.setup();
		renderEdit(lineItems([]), [], GERMAN);
		await user.click(screen.getByRole("button", { name: "Zeile hinzufügen" }));
		const drawer = await screen.findByRole("dialog");
		expect(within(drawer).getByText("Keine Felder.")).toBeInTheDocument();
	});

	it("heads the error column with the given text", async () => {
		const user = userEvent.setup();
		renderEdit(lineItems(), [{ _id: "a", description: "" }], GERMAN);
		await user.click(screen.getByRole("button", { name: "Submit" }));
		expect(
			await screen.findByRole("columnheader", { name: "Problem" }),
		).toBeInTheDocument();
	});

	it("says a missing Blueprint Adapter in the given text", () => {
		renderEdit(lineItems(null, { blueprint: "bp" }), [], GERMAN);
		expect(screen.getByText("Kein Blueprint-Adapter")).toBeInTheDocument();
	});

	it("counts rows in its cell with the given words", () => {
		// Read mode draws the table now (#586); the count is the cell's, as a
		// SpecDataTable draws it.
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldTypeLabelsProvider labels={{ virtual_table: GERMAN }}>
					<VirtualTableCell
						field={lineItems()}
						value={[{ _id: "a" }, { _id: "b" }]}
					/>
				</FieldTypeLabelsProvider>
			</ChakraProvider>,
		);
		expect(screen.getByText("2 Zeilen")).toBeInTheDocument();
	});

	it("keeps the English where a key is not given", () => {
		renderEdit(lineItems(), [{ _id: "a", description: "One" }], {
			empty: "Keine Zeilen.",
		});
		expect(screen.getByRole("button", { name: "Add row" })).toBeInTheDocument();
		expect(
			screen.getByRole("columnheader", { name: "Actions" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Edit row 1" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Delete row 1" }),
		).toBeInTheDocument();
	});

	it("shows the English without labels, in both modes", () => {
		renderEdit(lineItems(), []);
		expect(screen.getByText("No rows yet.")).toBeInTheDocument();
		renderRead(lineItems(), [{ _id: "a", description: "One" }]);
		expect(
			screen.getByRole("button", { name: "View row 1" }),
		).toBeInTheDocument();
	});
});
