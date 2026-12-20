import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { FieldTypeLabelsProvider } from "../../../renderer/field-type-labels";
import { FieldKitProvider } from "../../../renderer/provider";
import { SpecForm } from "../../../renderer/spec-form/spec-form";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { Field } from "../../../schema/types";
import { SpecDataTable } from "../../spec-data-table";
import type { ReferenceCellLabels } from "../reference-cell-labels";

function field(fieldType: string, name: string, accessor: string): Field {
	return {
		field_type: fieldType,
		config: { name, api_accessor: accessor, required: false, instructions: "" },
		settings: null,
		children: null,
		system: false,
	};
}

const COLUMNS: Field[] = [
	field("reference", "Sources", "sources"),
	field("single_reference", "Author", "author"),
];

/** A tree of three — a root with a child, and a second root — and a set
 * Single Reference. */
const ROW = {
	_id: "r1",
	sources: [
		{ _id: "n1", id: "article-1", children: [{ _id: "n2", id: "article-2" }] },
		{ _id: "n3", id: "article-3" },
	],
	author: { _id: "s1", id: "person-1" },
};

const GERMAN_TREE: ReferenceCellLabels = {
	countSingular: "Referenz",
	countPlural: "Referenzen",
};
const GERMAN_SINGLE: ReferenceCellLabels = {
	countSingular: "Verweis",
	countPlural: "Verweise",
};

function table() {
	return (
		<SpecDataTable schema={COLUMNS} data={[ROW]} plugins={builtInFieldTypes} />
	);
}

describe("Reference cells — field-type labels", () => {
	it("word the count in a SpecDataTable under a provider, each under its own type", () => {
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldTypeLabelsProvider
					labels={{ reference: GERMAN_TREE, single_reference: GERMAN_SINGLE }}
				>
					{table()}
				</FieldTypeLabelsProvider>
			</ChakraProvider>,
		);
		expect(screen.getByText("3 Referenzen")).toBeInTheDocument();
		expect(screen.getByText("1 Verweis")).toBeInTheDocument();
	});

	it("word the count inside SpecForm, in a Virtual Table's column", () => {
		const virtualTable: Field = {
			...field("virtual_table", "Rows", "rows"),
			children: COLUMNS,
		};
		function Harness() {
			const methods = useForm({ defaultValues: { rows: [ROW] } });
			return (
				<FormProvider {...methods}>
					<SpecForm
						schema={[virtualTable]}
						labels={{
							fieldTypes: {
								reference: GERMAN_TREE,
								single_reference: GERMAN_SINGLE,
							},
						}}
					/>
				</FormProvider>
			);
		}
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldKitProvider plugins={builtInFieldTypes}>
					<Harness />
				</FieldKitProvider>
			</ChakraProvider>,
		);
		expect(screen.getByText("3 Referenzen")).toBeInTheDocument();
		expect(screen.getByText("1 Verweis")).toBeInTheDocument();
	});

	it("keep the English outside any provider", () => {
		render(<ChakraProvider value={defaultSystem}>{table()}</ChakraProvider>);
		expect(screen.getByText("3 references")).toBeInTheDocument();
		expect(screen.getByText("1 reference")).toBeInTheDocument();
	});

	it("keep the English for a key not given", () => {
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldTypeLabelsProvider labels={{ reference: { countSingular: "x" } }}>
					{table()}
				</FieldTypeLabelsProvider>
			</ChakraProvider>,
		);
		expect(screen.getByText("3 references")).toBeInTheDocument();
	});

	it("reach a SpecDataTable's row drawer, whose SpecForm is given none", async () => {
		const virtualTable: Field = {
			...field("virtual_table", "Rows", "rows"),
			children: COLUMNS,
		};
		render(
			<ChakraProvider value={defaultSystem}>
				<FieldTypeLabelsProvider
					labels={{ reference: GERMAN_TREE, single_reference: GERMAN_SINGLE }}
				>
					<SpecDataTable
						schema={[field("text", "Title", "title"), virtualTable]}
						data={[{ title: "Item 1", rows: [ROW] }]}
						plugins={builtInFieldTypes}
						editable
					/>
				</FieldTypeLabelsProvider>
			</ChakraProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: /Item 1/ }));
		expect(await screen.findByText("3 Referenzen")).toBeInTheDocument();
		expect(screen.getByText("1 Verweis")).toBeInTheDocument();
	});
});
