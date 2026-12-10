// validateValue with Conditions (ADR-0032): a Field whose Condition does not
// hold is treated exactly as a hidden one (#223 D4) — never required, nor is
// anything inside it, its value still type-checked when present.
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../field-types";
import type { Field, FieldCondition } from "../types";
import { validateValue } from "../validate-value";

function field(
	field_type: string,
	api_accessor: string,
	config: Partial<Field["config"]> = {},
	extra: Partial<Field> = {},
): Field {
	return {
		field_type,
		config: {
			name: api_accessor,
			api_accessor,
			required: false,
			instructions: "",
			...config,
		},
		system: false,
		...extra,
	};
}

const options = {
	options: [
		{ key: "book", label: "Book" },
		{ key: "journal", label: "Journal" },
	],
};
const kind = field("select", "kind", {}, { settings: options });
const isBook: FieldCondition = { field: "kind", operator: "eq", value: "book" };
const isbn = field("text", "isbn", { required: true, condition: isBook });
const spec = [kind, isbn];

const validate = (fields: Field[], data: unknown) =>
	validateValue(fields, data, builtInFieldTypes);

describe("validateValue: Conditions", () => {
	it("does not require an Unset Field whose Condition does not hold", () => {
		expect(validate(spec, { kind: "journal" })).toEqual([]);
		expect(validate(spec, {})).toEqual([]);
	});

	it("requires it while its Condition holds", () => {
		expect(validate(spec, { kind: "book" })).toEqual([
			{ path: "/isbn", code: "required" },
		]);
	});

	it("type-checks a value present on a Field whose Condition does not hold", () => {
		expect(validate(spec, { kind: "journal", isbn: 7 })).toEqual([
			{ path: "/isbn", code: "invalid_type" },
		]);
	});

	it("keeps a well-typed left-behind value without an error", () => {
		expect(validate(spec, { kind: "journal", isbn: "978-3" })).toEqual([]);
	});

	it.each([
		["neq", "journal", { kind: "journal" }, []],
		["neq", "journal", { kind: "book" }, ["/isbn"]],
		["neq", "journal", {}, ["/isbn"]],
		["in", ["book", "journal"], { kind: "journal" }, ["/isbn"]],
		["in", ["book"], { kind: "journal" }, []],
		["in", ["book"], {}, []],
		["not_in", ["book"], { kind: "journal" }, ["/isbn"]],
		["not_in", ["book"], {}, ["/isbn"]],
		["exists", undefined, { kind: "book" }, ["/isbn"]],
		["exists", undefined, {}, []],
	])("%s %j against %j requires %j", (operator, value, data, required) => {
		const target = field("text", "isbn", {
			required: true,
			condition: { field: "kind", operator, value } as FieldCondition,
		});
		expect(validate([kind, target], data)).toEqual(
			required.map((path) => ({ path, code: "required" })),
		);
	});

	it("reads a list-valued controlling value for in", () => {
		const tags = field("checkboxes", "tags", {}, { settings: options });
		const target = field("text", "isbn", {
			required: true,
			condition: { field: "tags", operator: "in", value: ["book"] },
		});
		expect(validate([tags, target], { tags: ["journal", "book"] })).toEqual([
			{ path: "/isbn", code: "required" },
		]);
		expect(validate([tags, target], { tags: ["journal"] })).toEqual([]);
	});

	it("chains: a Field whose controlling Field does not apply is not required", () => {
		const genre = field("text", "genre", { condition: isBook });
		const target = field("text", "isbn", {
			required: true,
			condition: { field: "genre", operator: "exists" },
		});
		const chained = [kind, genre, target];
		expect(validate(chained, { kind: "journal", genre: "x" })).toEqual([]);
		expect(validate(chained, { kind: "book", genre: "x" })).toEqual([
			{ path: "/isbn", code: "required" },
		]);
	});

	it("chains through a hidden controlling Field", () => {
		const hidden = field(
			"select",
			"kind",
			{ hidden: true },
			{ settings: options },
		);
		expect(validate([hidden, isbn], { kind: "book" })).toEqual([]);
	});

	it("never requires a Field inside one whose Condition does not hold", () => {
		const authors = field(
			"group",
			"authors",
			{ required: true, condition: isBook },
			{
				children: [
					field("text", "name", { required: true }),
					field(
						"group",
						"roles",
						{ required: true },
						{
							children: [field("text", "role", { required: true })],
						},
					),
				],
			},
		);
		const rows = { authors: [{ _id: "a1", roles: [{ _id: "r1" }] }] };
		expect(validate([kind, authors], { kind: "journal", ...rows })).toEqual([]);
		expect(validate([kind, authors], { kind: "book", ...rows })).toEqual([
			{ path: "/authors/a1/name", code: "required" },
			{ path: "/authors/a1/roles/r1/role", code: "required" },
		]);
	});

	it("reads a Condition inside a row against the row's own siblings", () => {
		const rows = field("group", "rows", {}, { children: [kind, isbn] });
		expect(
			validate([rows], {
				rows: [
					{ _id: "r1", kind: "book" },
					{ _id: "r2", kind: "journal" },
				],
			}),
		).toEqual([{ path: "/rows/r1/isbn", code: "required" }]);
	});

	it("reads a Condition inside a Block against the Block's siblings", () => {
		const content = field(
			"blocks",
			"content",
			{},
			{
				settings: {
					allowed_blocks: [
						{ type: "item", name: "Item", fields: [kind, isbn] },
					],
				},
			},
		);
		expect(
			validate([content], {
				content: [
					{ _id: "b1", _type: "item", kind: "journal" },
					{ _id: "b2", _type: "item", kind: "book" },
				],
			}),
		).toEqual([{ path: "/content/b2/isbn", code: "required" }]);
	});

	it("reads a Fieldset's own record", () => {
		const meta = field(
			"fieldset",
			"meta",
			{},
			{ settings: { blueprint: "bp@1" }, children: [kind, isbn] },
		);
		expect(validate([meta], { meta: { kind: "journal" } })).toEqual([]);
		expect(validate([meta], { meta: { kind: "book" } })).toEqual([
			{ path: "/meta/isbn", code: "required" },
		]);
	});

	it("reads a Reference's own values", () => {
		const related = field(
			"reference",
			"related",
			{},
			{ settings: { blueprints: [], spec: [kind, isbn] } },
		);
		const node = (values: Record<string, unknown>) => ({
			related: [{ _id: "n-a", id: "a", values }],
		});
		expect(validate([related], node({ kind: "journal" }))).toEqual([]);
		expect(validate([related], node({ kind: "book" }))).toEqual([
			{ path: "/related/n-a/values/isbn", code: "required" },
		]);
	});

	it("type-checks a left-behind value inside a row", () => {
		const rows = field("group", "rows", {}, { children: [kind, isbn] });
		expect(
			validate([rows], { rows: [{ _id: "r1", kind: "journal", isbn: 7 }] }),
		).toEqual([{ path: "/rows/r1/isbn", code: "invalid_type" }]);
	});
});
