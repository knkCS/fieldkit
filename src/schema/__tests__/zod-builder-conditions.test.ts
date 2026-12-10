// specToZodSchema with Conditions (ADR-0032): a conditional Field is optional
// in the shape and required, while its Condition holds, at its own path.
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../field-types";
import type { Field, FieldCondition } from "../types";
import { getDefaultValues, specToZodSchema } from "../zod-builder";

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

const issuePaths = (fields: Field[], data: unknown) => {
	const result = specToZodSchema(fields, builtInFieldTypes).safeParse(data);
	return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
};

describe("specToZodSchema: Conditions", () => {
	it("parses an empty required Field whose Condition does not hold", () => {
		expect(issuePaths([kind, isbn], { kind: "journal", isbn: "" })).toEqual([]);
		expect(issuePaths([kind, isbn], { kind: "journal" })).toEqual([]);
	});

	it("rejects it at its own path while the Condition holds", () => {
		const result = specToZodSchema([kind, isbn], builtInFieldTypes).safeParse({
			kind: "book",
		});
		expect(result.success).toBe(false);
		expect(result.error?.issues.map((i) => i.path)).toEqual([["isbn"]]);
	});

	it("keeps a left-behind value in the parsed output", () => {
		const result = specToZodSchema([kind, isbn], builtInFieldTypes).safeParse({
			kind: "journal",
			isbn: "978-3",
		});
		expect(result.success && result.data).toEqual({
			kind: "journal",
			isbn: "978-3",
		});
	});

	it("still type-checks a left-behind value", () => {
		expect(issuePaths([kind, isbn], { kind: "journal", isbn: 7 })).toEqual([
			"isbn",
		]);
	});

	it("is optional in the shape", () => {
		const schema = specToZodSchema([kind, isbn], builtInFieldTypes);
		expect(schema.shape.isbn.isOptional()).toBe(true);
	});

	it("chains through a controlling Field whose own Condition does not hold", () => {
		const genre = field("text", "genre", { condition: isBook });
		const target = field("text", "isbn", {
			required: true,
			condition: { field: "genre", operator: "exists", value: undefined },
		});
		expect(
			issuePaths([kind, genre, target], { kind: "journal", genre: "x" }),
		).toEqual([]);
		expect(
			issuePaths([kind, genre, target], { kind: "book", genre: "x" }),
		).toEqual(["isbn"]);
	});

	it("requires nothing inside a Field whose Condition does not hold", () => {
		const authors = field(
			"group",
			"authors",
			{ condition: isBook },
			{ children: [field("text", "name", { required: true })] },
		);
		const rows = { authors: [{ _id: "a1" }] };
		expect(issuePaths([kind, authors], { kind: "journal", ...rows })).toEqual(
			[],
		);
		expect(issuePaths([kind, authors], { kind: "book", ...rows })).toEqual([
			"authors.0.name",
		]);
	});

	it("reads each row's own siblings", () => {
		const rows = field("group", "rows", {}, { children: [kind, isbn] });
		expect(
			issuePaths([rows], {
				rows: [
					{ _id: "r1", kind: "journal" },
					{ _id: "r2", kind: "book" },
				],
			}),
		).toEqual(["rows.1.isbn"]);
	});

	it("reads each Block's own siblings", () => {
		const content = field(
			"blocks",
			"content",
			{},
			{
				settings: {
					allowed_blocks: [
						{ type: "a", name: "A", fields: [kind, isbn] },
						{ type: "b", name: "B", fields: [] },
					],
				},
			},
		);
		expect(
			issuePaths([content], {
				content: [
					{ _id: "b1", _type: "a", kind: "book" },
					{ _id: "b2", _type: "a", kind: "journal" },
					{ _id: "b3", _type: "b" },
				],
			}),
		).toEqual(["content.0.isbn"]);
	});

	it("applies an override to the conditional Field", () => {
		const schema = specToZodSchema([kind, isbn], builtInFieldTypes, {
			overrides: { isbn: (base) => base.refine((v) => v !== "x") },
		});
		expect(schema.safeParse({ kind: "book", isbn: "x" }).success).toBe(false);
		expect(schema.safeParse({ kind: "book", isbn: "y" }).success).toBe(true);
	});

	it("reads a Fieldset's own record", () => {
		const embedded = field(
			"fieldset",
			"meta",
			{},
			{ settings: { blueprint: "bp@1" }, children: [kind, isbn] },
		);
		expect(issuePaths([embedded], { meta: { kind: "journal" } })).toEqual([]);
		expect(issuePaths([embedded], { meta: { kind: "book" } })).toEqual([
			"meta.isbn",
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
		expect(issuePaths([related], node({ kind: "journal" }))).toEqual([]);
		expect(issuePaths([related], node({ kind: "book" }))).toEqual([
			"related.0.values.isbn",
		]);
	});

	it("applies no override while the Condition does not hold", () => {
		// An override is the Consumer's rule for a Field the form shows; a
		// Field whose Condition does not hold is shown no more than a hidden
		// one, which the form skips, override and all.
		const schema = specToZodSchema([kind, isbn], builtInFieldTypes, {
			overrides: { isbn: (base) => base.refine((v) => v !== "x") },
		});
		expect(schema.safeParse({ kind: "journal", isbn: "x" }).success).toBe(true);
	});

	it("leaves getDefaultValues as it was", () => {
		const withDefault = field("text", "isbn", {
			condition: isBook,
			default_value: "978",
		});
		expect(getDefaultValues([kind, withDefault], builtInFieldTypes)).toEqual(
			expect.objectContaining({ isbn: "978" }),
		);
	});
});

// A shape entry parsed on its own has no record: Zod's root context is its
// parent, whose `data` is the value itself (zod-builder-parse-context.test.ts).
// ADR-0032 reads a Condition only against a record, so the Field is checked
// as a hidden one — optional, nothing inside it required, still type-checked.
describe("specToZodSchema: a conditional Field's type parsed on its own", () => {
	it("checks a conditional Fieldset as a hidden one, not reading its value as its record", () => {
		const title = field("text", "title", { required: true });
		const meta = field(
			"fieldset",
			"meta",
			{ condition: isBook },
			{ settings: { blueprint: "bp@1" }, children: [kind, title] },
		);
		const { shape } = specToZodSchema([kind, meta], builtInFieldTypes);
		// Its own value names `kind: "book"`: read as the record, the
		// Condition would hold and `title` be required.
		expect(shape.meta.safeParse({ kind: "book" }).success).toBe(true);
		expect(shape.meta.safeParse(undefined).success).toBe(true);
		// Still type-checked — and as optional text (`string | ""`, hence the
		// union), not as the required string it is declared.
		const wrong = shape.meta.safeParse({ kind: "book", title: 5 });
		expect(wrong.error?.issues.map((i) => [i.path, i.code])).toEqual([
			[["title"], "invalid_union"],
		]);
	});

	it("checks a conditional scalar Field as a hidden one", () => {
		const { shape } = specToZodSchema([kind, isbn], builtInFieldTypes);
		expect(shape.isbn.safeParse(undefined).success).toBe(true);
		expect(shape.isbn.safeParse("").success).toBe(true);
		expect(shape.isbn.safeParse("978-3").success).toBe(true);
		// Still type-checked: optional text is `string | ""`, so a number
		// fails the union.
		expect(shape.isbn.safeParse(5).success).toBe(false);
	});
});
