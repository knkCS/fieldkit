// validateSpec's `invalid_condition` (ADR-0032): each reason, with its
// `reason` param — which the shared fixtures do not compare — in every record
// the check walks.
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../field-types";
import type { Field, FieldCondition } from "../types";
import { validateSpec } from "../validate-spec";

const plugins = new Map(builtInFieldTypes.map((p) => [p.id, p]));

function field(
	field_type: string,
	api_accessor: string,
	extra: { condition?: unknown; settings?: unknown; children?: Field[] } = {},
): Field {
	return {
		field_type,
		config: {
			name: api_accessor,
			api_accessor,
			required: false,
			instructions: "",
			...(extra.condition !== undefined
				? { condition: extra.condition as FieldCondition }
				: {}),
		},
		settings: extra.settings,
		children: extra.children,
		system: false,
	};
}

const options = { options: [{ key: "a", label: "A" }] };

function conditionErrors(fields: Field[]) {
	return validateSpec(fields, plugins)
		.fieldErrors.filter((e) => e.code === "invalid_condition")
		.map((e) => ({ path: e.path, reason: e.params?.reason }));
}

/** A record holding the switch and the conditional Field. */
function record(condition: unknown, more: Field[] = []): Field[] {
	return [
		field("select", "kind", { settings: options }),
		...more,
		field("text", "detail", { condition }),
	];
}

const AT = "/detail/config/condition";

describe("validateSpec: invalid_condition", () => {
	it("accepts a well-formed Condition of every operator", () => {
		for (const condition of [
			{ field: "kind", operator: "eq", value: "a" },
			{ field: "kind", operator: "neq", value: 1 },
			{ field: "kind", operator: "eq", value: true },
			{ field: "kind", operator: "in", value: ["a", 2] },
			{ field: "kind", operator: "not_in", value: ["a"] },
			{ field: "kind", operator: "exists" },
			{ field: "kind", operator: "exists", value: null },
		]) {
			expect(conditionErrors(record(condition))).toEqual([]);
		}
	});

	it("accepts a Spec without Conditions, and an Unset Condition", () => {
		expect(conditionErrors(record(null))).toEqual([]);
		expect(conditionErrors(record({}))).toEqual([]);
	});

	it("reports a Condition naming no sibling as unknown_field", () => {
		expect(
			conditionErrors(record({ field: "nope", operator: "exists" })),
		).toEqual([{ path: AT, reason: "unknown_field" }]);
	});

	it("reports a Condition naming no Field at all as unknown_field", () => {
		expect(conditionErrors(record({ operator: "exists" }))).toEqual([
			{ path: AT, reason: "unknown_field" },
		]);
	});

	it("reports a Condition naming a Marker as not_a_value", () => {
		expect(
			conditionErrors(
				record({ field: "tab", operator: "exists" }, [field("section", "tab")]),
			),
		).toEqual([{ path: AT, reason: "not_a_value" }]);
	});

	it.each([
		["group", { children: [field("text", "x")] }],
		["virtual_table", { children: [field("text", "x")] }],
		["blocks", {}],
		["fieldset", {}],
		["reference", {}],
		["rich_text", {}],
	])("reports a Condition naming a %s as not_a_value", (type, extra) => {
		expect(
			conditionErrors(
				record({ field: "box", operator: "exists" }, [
					field(type, "box", extra as { children?: Field[] }),
				]),
			),
		).toEqual([{ path: AT, reason: "not_a_value" }]);
	});

	it("reports a Condition naming its own Field as self", () => {
		expect(
			conditionErrors(record({ field: "detail", operator: "exists" })),
		).toEqual([{ path: AT, reason: "self" }]);
	});

	it("reports an operator outside the five as unknown_operator", () => {
		expect(
			conditionErrors(record({ field: "kind", operator: "gt", value: 1 })),
		).toEqual([{ path: AT, reason: "unknown_operator" }]);
		expect(conditionErrors(record({ field: "kind", value: 1 }))).toEqual([
			{ path: AT, reason: "unknown_operator" },
		]);
	});

	it.each([
		["in", "a"],
		["in", []],
		["in", undefined],
		["not_in", [{ a: 1 }]],
		["not_in", [["a"]]],
		["eq", ["a"]],
		["eq", { a: 1 }],
		["eq", undefined],
		["neq", null],
		["exists", "a"],
	])("reports %s with value %j as invalid_value", (operator, value) => {
		expect(conditionErrors(record({ field: "kind", operator, value }))).toEqual(
			[{ path: AT, reason: "invalid_value" }],
		);
	});

	it("reports every Field of a cycle as cycle", () => {
		expect(
			conditionErrors([
				field("select", "a", {
					settings: options,
					condition: { field: "b", operator: "eq", value: "a" },
				}),
				field("select", "b", {
					settings: options,
					condition: { field: "c", operator: "exists" },
				}),
				field("select", "c", {
					settings: options,
					condition: { field: "a", operator: "exists" },
				}),
				// Leads into the cycle without closing it.
				field("text", "d", { condition: { field: "a", operator: "exists" } }),
			]),
		).toEqual([
			{ path: "/a/config/condition", reason: "cycle" },
			{ path: "/b/config/condition", reason: "cycle" },
			{ path: "/c/config/condition", reason: "cycle" },
		]);
	});

	it("accepts a chain that closes no cycle", () => {
		expect(
			conditionErrors([
				field("select", "a", { settings: options }),
				field("select", "b", {
					settings: options,
					condition: { field: "a", operator: "exists" },
				}),
				field("text", "c", { condition: { field: "b", operator: "exists" } }),
			]),
		).toEqual([]);
	});

	it("accepts a sibling on another Tab", () => {
		expect(
			conditionErrors([
				field("section", "first"),
				field("select", "kind", { settings: options }),
				field("section", "second"),
				field("text", "detail", {
					condition: { field: "kind", operator: "eq", value: "a" },
				}),
			]),
		).toEqual([]);
	});

	describe("in every record", () => {
		it("checks a Group's children against their own siblings", () => {
			expect(
				conditionErrors([
					field("select", "kind", { settings: options }),
					field("group", "rows", {
						children: [
							field("text", "detail", {
								// `kind` is the root's, not the row's.
								condition: { field: "kind", operator: "exists" },
							}),
						],
					}),
				]),
			).toEqual([
				{
					path: "/rows/children/detail/config/condition",
					reason: "unknown_field",
				},
			]);
		});

		it("checks a Block Type's Fields", () => {
			expect(
				conditionErrors([
					field("blocks", "content", {
						settings: {
							allowed_blocks: [
								{
									type: "quote",
									name: "Quote",
									fields: record({ field: "kind", operator: "eq" }),
								},
							],
						},
					}),
				]),
			).toEqual([
				{
					path: "/content/settings/allowed_blocks/0/fields/detail/config/condition",
					reason: "invalid_value",
				},
			]);
		});

		it("checks a Reference Spec", () => {
			expect(
				conditionErrors([
					field("reference", "refs", {
						settings: {
							spec: record({ field: "detail", operator: "exists" }),
						},
					}),
				]),
			).toEqual([
				{ path: "/refs/settings/spec/detail/config/condition", reason: "self" },
			]);
		});

		it("accepts a well-formed Condition in a row", () => {
			expect(
				conditionErrors([
					field("group", "rows", {
						children: record({ field: "kind", operator: "in", value: ["a"] }),
					}),
				]),
			).toEqual([]);
		});
	});
});
