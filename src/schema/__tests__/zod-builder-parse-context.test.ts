// Pins the one Zod v3 internal a conditional Field's schema stands on
// (ADR-0032, zod-builder.ts's ConditionalZodType): a ZodObject parses each of
// its keys with its own parse context as `ParseInputLazyPath.parent`, so a
// key's type reads its record — its siblings — as `input.parent.data`.
//
// Zod types `parent` but documents it nowhere; it is private structure. The
// conditional tests elsewhere fail too when it changes, but scattered and
// for reasons that read like a Condition bug. A Zod upgrade that moves or
// renames `parent`, or stops handing an object's context down through
// `.extend()` and `.passthrough()` — the way specToZodSchema's containers
// compose a row (row-array.ts) — fails HERE first, naming what broke.

import { describe, expect, it } from "vitest";
import {
	type ParseInput,
	type ParseReturnType,
	ZodType,
	type ZodTypeDef,
	z,
} from "zod";
import { builtInFieldTypes } from "../field-types";
import type { Field, FieldCondition } from "../types";
import { specToZodSchema } from "../zod-builder";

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

/** Records what `input.parent.data` held when Zod parsed it. */
class ParentProbe extends ZodType<unknown, ZodTypeDef> {
	seen: unknown[] = [];
	override _parse(input: ParseInput): ParseReturnType<unknown> {
		this.seen.push(input.parent?.data);
		return { status: "valid", value: input.data };
	}
}

describe("Zod's parse context: ParseInputLazyPath.parent", () => {
	it("hands a key the record as input.parent.data through .extend().passthrough()", () => {
		const probe = new ParentProbe({});
		const record = { kind: "book", probe: "x", extra: 1 };
		const row = z.object({ kind: z.string() }).extend({ probe }).passthrough();

		expect(row.safeParse(record).success).toBe(true);
		// The record itself, not a copy: siblings are read as the caller holds
		// them, which is what conditionHolds is given.
		expect(probe.seen).toEqual([record]);
		expect(probe.seen[0]).toBe(record);
	});

	// Parsed on its own there is no record: the parent is the root context,
	// whose data is the value itself. ConditionalZodType tells that apart by
	// identity (`parent.data === data`) and checks the Field as a hidden one,
	// rather than reading a Fieldset's own object as its record. It must still
	// be the outermost type of its key for `parent.data` to mean the record.
	it("hands a type parsed on its own its own value as input.parent.data", () => {
		const probe = new ParentProbe({});
		probe.safeParse("x");
		expect(probe.seen).toEqual(["x"]);
	});
});

describe("ConditionalZodType inside z.object(...).extend(...).passthrough()", () => {
	const kind = field(
		"select",
		"kind",
		{},
		{
			settings: {
				options: [
					{ key: "book", label: "Book" },
					{ key: "journal", label: "Journal" },
				],
			},
		},
	);
	const isBook: FieldCondition = {
		field: "kind",
		operator: "eq",
		value: "book",
	};
	const isbn = field("text", "isbn", { required: true, condition: isBook });

	// The conditional key, lifted out of the shape specToZodSchema builds and
	// wrapped by `.extend()` and `.passthrough()`, as a container's row is
	// (row-array.ts). Were `input.parent.data` not the record any more, the
	// Condition would never hold, and `required` would never be reported.
	const { shape } = specToZodSchema([kind, isbn], builtInFieldTypes);
	const row = z
		.object({ kind: shape.kind })
		.extend({ isbn: shape.isbn })
		.passthrough();

	const issues = (data: unknown) => {
		const result = row.safeParse(data);
		return result.success
			? []
			: result.error.issues.map((i) => ({ path: i.path, code: i.code }));
	};

	it("reports required at the Field's path while its Condition holds", () => {
		expect(issues({ kind: "book" })).toEqual([
			{ path: ["isbn"], code: "invalid_type" },
		]);
		expect(issues({ kind: "book", isbn: "" })).toEqual([
			{ path: ["isbn"], code: "too_small" },
		]);
	});

	it("reports nothing while its Condition does not hold", () => {
		expect(issues({ kind: "journal" })).toEqual([]);
		expect(issues({ kind: "journal", isbn: "" })).toEqual([]);
	});
});
