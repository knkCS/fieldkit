// src/renderer/spec-form/__tests__/spec-form-computed-text.test.tsx
//
// write-a-template-text:AC10 (ADR-0034): a Template Text (`computed_text`) is
// hidden and read-only by its type — the form, read mode, the field search
// and the table show no control, value or column for it, whatever its
// `config.hidden` and `config.read_only` say — and it is never required.
import { zodResolver } from "@hookform/resolvers/zod";
import { Provider } from "@knkcs/anker/primitives";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { Field } from "../../../schema/types";
import { getDefaultValues, specToZodSchema } from "../../../schema/zod-builder";
import { getCellForFieldType } from "../../../table/get-cell-for-type";
import { FieldKitProvider } from "../../provider";
import { SpecForm } from "../spec-form";

function field(
	field_type: string,
	api_accessor: string,
	config: Partial<Field["config"]> = {},
	settings: Record<string, unknown> | null = null,
): Field {
	return {
		field_type,
		config: {
			name: `Label ${api_accessor}`,
			api_accessor,
			required: false,
			instructions: "",
			...config,
		},
		settings,
		children: null,
		system: false,
	};
}

const TEMPLATE = { template: "{{.journal}} {{.issue}}" };

const spec: Field[] = [
	field("section", "main"),
	field("text", "journal"),
	field("text", "issue"),
	// Every config that would show a Field, and one that would require it.
	field(
		"computed_text",
		"title",
		{ hidden: false, read_only: false, required: true },
		TEMPLATE,
	),
	field("section", "more"),
	field("text", "notes"),
];

const values = {
	journal: "BayVBl",
	issue: "2026/14",
	title: "BayVBl 2026/14",
	notes: "",
};

function Harness({ onValid }: { onValid: (v: unknown) => void }) {
	const methods = useForm({
		resolver: zodResolver(specToZodSchema(spec, builtInFieldTypes)),
		defaultValues: {
			...getDefaultValues(spec, builtInFieldTypes),
			journal: "BayVBl",
		},
	});
	return (
		<Provider>
			<FormProvider {...methods}>
				<FieldKitProvider plugins={builtInFieldTypes}>
					<form noValidate onSubmit={methods.handleSubmit(onValid)}>
						<SpecForm schema={spec} />
						<button type="submit">Save</button>
					</form>
				</FieldKitProvider>
			</FormProvider>
		</Provider>
	);
}

describe("a Template Text (computed_text, ADR-0034)", () => {
	it("has no control in the form, is not offered by the field search, and never blocks a submit", async () => {
		const submitted: unknown[] = [];
		const user = userEvent.setup();
		render(<Harness onValid={(v) => submitted.push(v)} />);

		expect(screen.getByLabelText(/Label journal/)).toBeInTheDocument();
		expect(screen.queryByText("Label title")).not.toBeInTheDocument();
		expect(screen.queryByLabelText(/Label title/)).not.toBeInTheDocument();

		const search = screen.getByRole("combobox", { name: /Find field/ });
		await user.type(search, "Label");
		const listbox = await screen.findByRole("listbox");
		expect(within(listbox).getByText("Label journal")).toBeInTheDocument();
		expect(within(listbox).queryByText("Label title")).not.toBeInTheDocument();
		await user.clear(search);

		// `required: true` on a Field the server sets would block every save.
		await user.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() => expect(submitted).toHaveLength(1));
	});

	it("shows neither its label nor its value in read mode", () => {
		render(
			<Provider>
				<FieldKitProvider plugins={builtInFieldTypes}>
					<SpecForm schema={spec} mode="read" values={values} />
				</FieldKitProvider>
			</Provider>,
		);
		expect(screen.getByText("Label journal")).toBeInTheDocument();
		expect(screen.queryByText("Label title")).not.toBeInTheDocument();
		expect(screen.queryByText("BayVBl 2026/14")).not.toBeInTheDocument();
	});

	it("has no column in the table", () => {
		const columns = getCellForFieldType(spec, builtInFieldTypes);
		expect(columns.map((c) => c.id)).toEqual(["journal", "issue", "notes"]);
	});
});
