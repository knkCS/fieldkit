// src/renderer/spec-form/__tests__/spec-form-conditions.test.tsx
//
// fill-in-a-form-with-conditional-fields (ADR-0032): a Field whose Condition
// does not hold is not shown — in the form, in read mode and in the field
// search — and is never required; its value stays in the form.
import { zodResolver } from "@hookform/resolvers/zod";
import { Provider } from "@knkcs/anker/primitives";
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import type { Field, FieldCondition } from "../../../schema/types";
import { getDefaultValues, specToZodSchema } from "../../../schema/zod-builder";
import { FieldKitProvider } from "../../provider";
import { SpecForm } from "../spec-form";

function field(
	field_type: string,
	api_accessor: string,
	extra: {
		settings?: Record<string, unknown>;
		condition?: FieldCondition;
		required?: boolean;
		hidden?: boolean;
		children?: Field[];
	} = {},
): Field {
	return {
		field_type,
		config: {
			name: `Label ${api_accessor}`,
			api_accessor,
			required: extra.required ?? false,
			instructions: "",
			...(extra.condition ? { condition: extra.condition } : {}),
			...(extra.hidden ? { hidden: true } : {}),
		},
		settings: extra.settings ?? null,
		children: extra.children ?? null,
		system: false,
	};
}

const KIND_OPTIONS = {
	options: [
		{ key: "article", label: "Article" },
		{ key: "review", label: "Review" },
		{ key: "letter", label: "Letter" },
	],
};

const kind = field("select", "kind", { settings: KIND_OPTIONS });

function Harness({
	spec,
	defaults,
	onValid = () => {},
}: {
	spec: Field[];
	defaults?: Record<string, unknown>;
	onValid?: (values: Record<string, unknown>) => void;
}) {
	const methods = useForm({
		resolver: zodResolver(specToZodSchema(spec, builtInFieldTypes)),
		defaultValues: {
			...getDefaultValues(spec, builtInFieldTypes),
			...defaults,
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

/** Chooses an Option of the `kind` select, as a keyboard and a click do. */
function choose(label: string) {
	fireEvent.keyDown(screen.getByRole("combobox", { name: /Label kind/ }), {
		key: "ArrowDown",
	});
	fireEvent.click(screen.getByRole("option", { name: label }));
}

function shown(accessor: string): boolean {
	return screen.queryByLabelText(new RegExp(`Label ${accessor}\\b`)) !== null;
}

describe("SpecForm with a select switch (ADR-0032)", () => {
	const spec = [
		kind,
		field("text", "abstract", {
			condition: { field: "kind", operator: "eq", value: "article" },
		}),
	];

	it("hides an `eq` Field until its Option is chosen, and hides it again on another", async () => {
		render(<Harness spec={spec} />);
		expect(shown("abstract")).toBe(false);

		choose("Article");
		await waitFor(() => expect(shown("abstract")).toBe(true));

		choose("Review");
		await waitFor(() => expect(shown("abstract")).toBe(false));
	});

	it("does not block submit with a required Field while hidden, and does while shown", async () => {
		const required = [
			kind,
			field("text", "abstract", {
				required: true,
				condition: { field: "kind", operator: "eq", value: "article" },
			}),
		];
		const onValid = vi.fn();
		render(<Harness spec={required} onValid={onValid} />);

		choose("Review");
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
		expect(onValid.mock.calls[0][0]).toMatchObject({ kind: "review" });

		choose("Article");
		await waitFor(() => expect(shown("abstract")).toBe(true));
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		const input = screen.getByLabelText(/Label abstract/);
		await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
		expect(onValid).toHaveBeenCalledTimes(1);
	});

	it("keeps a typed value while hidden, submits it, and shows it again", async () => {
		const user = userEvent.setup();
		const onValid = vi.fn();
		render(<Harness spec={spec} onValid={onValid} />);

		choose("Article");
		const input = await screen.findByLabelText(/Label abstract/);
		await user.type(input, "Kept text");

		choose("Letter");
		await waitFor(() => expect(shown("abstract")).toBe(false));
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
		expect(onValid.mock.calls[0][0]).toMatchObject({
			kind: "letter",
			abstract: "Kept text",
		});

		choose("Article");
		expect(await screen.findByLabelText(/Label abstract/)).toHaveValue(
			"Kept text",
		);
	});

	it("does not offer a hidden conditional Field in the field search", async () => {
		const tabbed = [
			field("section", "main"),
			...spec,
			field("section", "more"),
			field("text", "notes"),
		];
		const user = userEvent.setup();
		render(<Harness spec={tabbed} />);
		const search = screen.getByRole("combobox", { name: /Find field/ });

		await user.type(search, "Label");
		const listbox = await screen.findByRole("listbox");
		expect(
			within(listbox).queryByText("Label abstract"),
		).not.toBeInTheDocument();
		expect(within(listbox).getByText("Label notes")).toBeInTheDocument();
		await user.clear(search);

		choose("Article");
		await user.type(search, "Label");
		expect(
			await within(await screen.findByRole("listbox")).findByText(
				"Label abstract",
			),
		).toBeInTheDocument();
	});
});

describe("chained Conditions (ADR-0032)", () => {
	it("hides a Field whose controlling Field is `hidden`", () => {
		render(
			<Harness
				spec={[
					field("text", "secret", { hidden: true }),
					field("text", "follower", {
						condition: { field: "secret", operator: "exists" },
					}),
				]}
				defaults={{ secret: "set" }}
			/>,
		);
		expect(shown("follower")).toBe(false);
	});

	it("hides a Field whose controlling Field's own Condition does not hold", async () => {
		const spec = [
			kind,
			field("text", "abstract", {
				condition: { field: "kind", operator: "eq", value: "article" },
			}),
			field("text", "summary", {
				condition: { field: "abstract", operator: "exists" },
			}),
		];
		render(<Harness spec={spec} defaults={{ abstract: "Some" }} />);
		expect(shown("summary")).toBe(false);

		choose("Article");
		await waitFor(() => expect(shown("summary")).toBe(true));

		choose("Review");
		await waitFor(() => expect(shown("summary")).toBe(false));
	});
});

describe("each operator in the form (ADR-0032's table)", () => {
	const cases: Array<{
		operator: FieldCondition["operator"];
		value?: FieldCondition["value"];
		kind: string | undefined;
		holds: boolean;
	}> = [
		{ operator: "eq", value: "article", kind: "article", holds: true },
		{ operator: "eq", value: "article", kind: "review", holds: false },
		{ operator: "eq", value: "article", kind: undefined, holds: false },
		{ operator: "neq", value: "article", kind: "article", holds: false },
		{ operator: "neq", value: "article", kind: "review", holds: true },
		{ operator: "neq", value: "article", kind: undefined, holds: true },
		{
			operator: "in",
			value: ["article", "letter"],
			kind: "letter",
			holds: true,
		},
		{
			operator: "in",
			value: ["article", "letter"],
			kind: "review",
			holds: false,
		},
		{
			operator: "in",
			value: ["article", "letter"],
			kind: undefined,
			holds: false,
		},
		{ operator: "not_in", value: ["article"], kind: "article", holds: false },
		{ operator: "not_in", value: ["article"], kind: "review", holds: true },
		{ operator: "not_in", value: ["article"], kind: undefined, holds: true },
		{ operator: "exists", kind: "review", holds: true },
		{ operator: "exists", kind: undefined, holds: false },
	];

	for (const c of cases) {
		it(`${c.operator} ${JSON.stringify(c.value ?? null)} against a select holding ${c.kind ?? "nothing"} ${c.holds ? "shows" : "hides"} the Field`, () => {
			render(
				<Harness
					spec={[
						kind,
						field("text", "target", {
							condition: {
								field: "kind",
								operator: c.operator,
								...(c.value !== undefined ? { value: c.value } : {}),
							},
						}),
					]}
					// The select's own default is "" — Unset, as an untouched one is.
					defaults={{ kind: c.kind ?? "" }}
				/>,
			);
			expect(shown("target")).toBe(c.holds);
		});
	}

	const topics = field("checkboxes", "topics", {
		settings: {
			options: [
				{ key: "art", label: "Art" },
				{ key: "law", label: "Law" },
				{ key: "tax", label: "Tax" },
			],
		},
	});
	const taxNote = field("text", "tax_note", {
		condition: { field: "topics", operator: "in", value: ["tax"] },
	});

	/** A topic's checkbox, by its Key: anker's checkbox names itself through
	 * an `aria-labelledby` jsdom stops resolving once the group re-renders. */
	function topic(key: string): HTMLElement {
		const box = screen
			.getAllByRole("checkbox")
			.find((c) => (c as HTMLInputElement).value === key);
		if (!box) throw new Error(`no checkbox ${key}`);
		return box;
	}

	it("`in` against checkboxes holding several Options holds when one of them is listed", async () => {
		render(<Harness spec={[topics, taxNote]} defaults={{ topics: ["art"] }} />);
		expect(shown("tax_note")).toBe(false);

		fireEvent.click(topic("law"));
		await act(async () => {});
		expect(shown("tax_note")).toBe(false);

		fireEvent.click(topic("tax"));
		await waitFor(() => expect(shown("tax_note")).toBe(true));
	});

	it("`in` against checkboxes holding nothing does not hold", () => {
		render(<Harness spec={[topics, taxNote]} defaults={{ topics: [] }} />);
		expect(shown("tax_note")).toBe(false);
	});
});

describe("a Condition inside a container reads its sibling there", () => {
	const rowKind = field("select", "kind", { settings: KIND_OPTIONS });
	const rowAbstract = field("text", "abstract", {
		condition: { field: "kind", operator: "eq", value: "article" },
	});

	it("two rows of one Group show different Fields", () => {
		render(
			<Harness
				spec={[field("group", "items", { children: [rowKind, rowAbstract] })]}
				defaults={{
					items: [
						{ _id: "r1", kind: "article", abstract: "One" },
						{ _id: "r2", kind: "review", abstract: "Two" },
					],
				}}
			/>,
		);
		const abstracts = screen.getAllByLabelText(/Label abstract/);
		expect(abstracts).toHaveLength(1);
		expect(abstracts[0]).toHaveValue("One");
	});

	it("a Group row's Field does not read a root sibling of the same Accessor", () => {
		render(
			<Harness
				spec={[
					field("select", "kind", { settings: KIND_OPTIONS }),
					field("group", "items", { children: [rowKind, rowAbstract] }),
				]}
				defaults={{
					kind: "article",
					items: [{ _id: "r1", kind: "review" }],
				}}
			/>,
		);
		expect(shown("abstract")).toBe(false);
	});

	it("a Block's Field reads its Block's sibling", () => {
		render(
			<Harness
				spec={[
					field("blocks", "content", {
						settings: {
							allowed_blocks: [
								{
									type: "entry",
									name: "Entry",
									fields: [rowKind, rowAbstract],
								},
							],
						},
					}),
				]}
				defaults={{
					content: [
						{ _id: "b1", _type: "entry", kind: "review", abstract: "One" },
						{ _id: "b2", _type: "entry", kind: "article", abstract: "Two" },
					],
				}}
			/>,
		);
		const abstracts = screen.getAllByLabelText(/Label abstract/);
		expect(abstracts).toHaveLength(1);
		expect(abstracts[0]).toHaveValue("Two");
	});

	it("a Fieldset's Field reads its record's sibling", () => {
		const spec = [
			field("fieldset", "meta", {
				settings: { blueprint: { id: "bp", release: 1 } },
				children: [rowKind, rowAbstract],
			}),
		];
		const { unmount } = render(
			<Harness spec={spec} defaults={{ meta: { kind: "review" } }} />,
		);
		expect(shown("abstract")).toBe(false);
		unmount();

		render(<Harness spec={spec} defaults={{ meta: { kind: "article" } }} />);
		expect(shown("abstract")).toBe(true);
	});
});

describe("read mode (ADR-0032)", () => {
	const spec = [
		kind,
		field("text", "abstract", {
			condition: { field: "kind", operator: "eq", value: "article" },
		}),
		field("group", "items", {
			children: [
				field("select", "kind", { settings: KIND_OPTIONS }),
				field("text", "note", {
					condition: { field: "kind", operator: "eq", value: "letter" },
				}),
			],
		}),
	];

	function renderRead(values: Record<string, unknown>) {
		return render(
			<Provider>
				<FieldKitProvider plugins={builtInFieldTypes}>
					<SpecForm schema={spec} mode="read" values={values} />
				</FieldKitProvider>
			</Provider>,
		);
	}

	it("shows a conditional Field only while its Condition holds", () => {
		const { unmount } = renderRead({ kind: "review", abstract: "Left behind" });
		expect(screen.queryByText("Label abstract")).not.toBeInTheDocument();
		expect(screen.queryByText("Left behind")).not.toBeInTheDocument();
		unmount();

		renderRead({ kind: "article", abstract: "Shown" });
		expect(screen.getByText("Label abstract")).toBeInTheDocument();
		expect(screen.getByText("Shown")).toBeInTheDocument();
	});

	it("reads a Group row's Condition against that row", () => {
		renderRead({
			items: [
				{ _id: "r1", kind: "letter", note: "Row one" },
				{ _id: "r2", kind: "review", note: "Row two" },
			],
		});
		expect(screen.getByText("Row one")).toBeInTheDocument();
		expect(screen.queryByText("Row two")).not.toBeInTheDocument();
	});

	describe("inside a Fieldset and a Block", () => {
		const recordKind = field("select", "kind", { settings: KIND_OPTIONS });
		const recordNote = field("text", "note", {
			condition: { field: "kind", operator: "eq", value: "letter" },
		});
		const containers = [
			field("fieldset", "meta", {
				settings: { blueprint: "bp" },
				children: [recordKind, recordNote],
			}),
			field("blocks", "content", {
				settings: {
					allowed_blocks: [
						{ type: "entry", name: "Entry", fields: [recordKind, recordNote] },
					],
				},
			}),
		];

		function renderContainers(values: Record<string, unknown>) {
			return render(
				<Provider>
					<FieldKitProvider plugins={builtInFieldTypes}>
						<SpecForm schema={containers} mode="read" values={values} />
					</FieldKitProvider>
				</Provider>,
			);
		}

		it("reads a Fieldset's Condition against its record", () => {
			const { unmount } = renderContainers({
				meta: { kind: "review", note: "Left behind" },
			});
			expect(screen.queryByText("Label note")).not.toBeInTheDocument();
			expect(screen.queryByText("Left behind")).not.toBeInTheDocument();
			unmount();

			renderContainers({ meta: { kind: "letter", note: "Shown" } });
			expect(screen.getByText("Label note")).toBeInTheDocument();
			expect(screen.getByText("Shown")).toBeInTheDocument();
		});

		it("reads each Block's Condition against that Block", () => {
			renderContainers({
				content: [
					{ _id: "b1", _type: "entry", kind: "letter", note: "Block one" },
					{ _id: "b2", _type: "entry", kind: "review", note: "Block two" },
				],
			});
			// Each Block under its Block Type's name, as the form heads it.
			expect(screen.getAllByText("Entry")).toHaveLength(2);
			expect(screen.getAllByText("Label note")).toHaveLength(1);
			expect(screen.getByText("Block one")).toBeInTheDocument();
			expect(screen.queryByText("Block two")).not.toBeInTheDocument();
		});
	});
});
