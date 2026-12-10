// conditionHolds() against ADR-0032's operator table, Unset, list-valued
// controlling values and chaining.
import { describe, expect, it } from "vitest";
import { conditionHolds } from "../condition";
import type { Field, FieldCondition } from "../types";

function field(
	field_type: string,
	api_accessor: string,
	config: Partial<Field["config"]> = {},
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
	};
}

const when = (condition: FieldCondition | Record<string, unknown>) =>
	field("text", "detail", { condition: condition as FieldCondition });

const kind = field("select", "kind");

function holds(
	condition: FieldCondition | Record<string, unknown>,
	record: Record<string, unknown>,
	fields: Field[] = [kind],
): boolean {
	const target = when(condition);
	return conditionHolds(target, record, [...fields, target]);
}

describe("conditionHolds", () => {
	it("holds for a Field without a Condition, and for an Unset one", () => {
		expect(conditionHolds(field("text", "a"), {}, [])).toBe(true);
		expect(
			conditionHolds(
				field("text", "a", { condition: null as unknown as FieldCondition }),
				{},
				[],
			),
		).toBe(true);
	});

	describe("eq", () => {
		const c = { field: "kind", operator: "eq", value: "book" };
		it("holds when the controlling value equals value", () => {
			expect(holds(c, { kind: "book" })).toBe(true);
		});
		it("does not when it differs", () => {
			expect(holds(c, { kind: "journal" })).toBe(false);
		});
		it("compares numbers as numbers and booleans as booleans", () => {
			expect(
				holds({ field: "kind", operator: "eq", value: 2 }, { kind: 2 }),
			).toBe(true);
			expect(
				holds({ field: "kind", operator: "eq", value: 2 }, { kind: "2" }),
			).toBe(false);
			expect(
				holds({ field: "kind", operator: "eq", value: false }, { kind: false }),
			).toBe(true);
		});
		it("does not hold for an Unset controlling value", () => {
			expect(holds(c, {})).toBe(false);
			expect(holds(c, { kind: "" })).toBe(false);
			expect(holds(c, { kind: null })).toBe(false);
		});
		it("does not hold for a list-valued controlling value", () => {
			expect(holds(c, { kind: ["book"] })).toBe(false);
		});
	});

	describe("neq", () => {
		const c = { field: "kind", operator: "neq", value: "book" };
		it("holds when the controlling value differs", () => {
			expect(holds(c, { kind: "journal" })).toBe(true);
		});
		it("does not when it equals value", () => {
			expect(holds(c, { kind: "book" })).toBe(false);
		});
		it("holds for an Unset controlling value", () => {
			expect(holds(c, {})).toBe(true);
			expect(holds(c, { kind: [] })).toBe(true);
		});
	});

	describe("in", () => {
		const c = { field: "kind", operator: "in", value: ["book", "journal"] };
		it("holds when the controlling value is one of the items", () => {
			expect(holds(c, { kind: "journal" })).toBe(true);
		});
		it("does not when it is none of them", () => {
			expect(holds(c, { kind: "report" })).toBe(false);
		});
		it("holds when one item of a list-valued controlling value is", () => {
			expect(holds(c, { kind: ["report", "book"] })).toBe(true);
		});
		it("does not when no item of the list is", () => {
			expect(holds(c, { kind: ["report", "memo"] })).toBe(false);
		});
		it("does not hold for an Unset controlling value", () => {
			expect(holds(c, {})).toBe(false);
			expect(holds(c, { kind: [] })).toBe(false);
		});
		it("does not hold when value is not a list", () => {
			expect(
				holds(
					{ field: "kind", operator: "in", value: "book" },
					{ kind: "book" },
				),
			).toBe(false);
		});
	});

	describe("not_in", () => {
		const c = { field: "kind", operator: "not_in", value: ["book", "journal"] };
		it("holds when the controlling value is none of the items", () => {
			expect(holds(c, { kind: "report" })).toBe(true);
			expect(holds(c, { kind: ["report", "memo"] })).toBe(true);
		});
		it("does not when in holds", () => {
			expect(holds(c, { kind: "book" })).toBe(false);
			expect(holds(c, { kind: ["memo", "book"] })).toBe(false);
		});
		it("holds for an Unset controlling value", () => {
			expect(holds(c, {})).toBe(true);
		});
	});

	describe("exists", () => {
		const c = { field: "kind", operator: "exists" };
		it("holds when the controlling value is set", () => {
			expect(holds(c, { kind: "book" })).toBe(true);
			expect(holds(c, { kind: 0 })).toBe(true);
			expect(holds(c, { kind: false })).toBe(true);
			expect(holds(c, { kind: ["a"] })).toBe(true);
		});
		it("does not for an Unset one", () => {
			expect(holds(c, {})).toBe(false);
			expect(holds(c, { kind: "" })).toBe(false);
			expect(holds(c, { kind: [] })).toBe(false);
			expect(holds(c, { kind: null })).toBe(false);
		});
	});

	// Go's conditionHolds is held to these same answers
	// (TestConditionHoldsReadsTheControllingValueCanonically): the value is
	// read as canonicalValue makes it, whether or not the caller stripped it.
	// A list keeps its Unset items (ADR-0021: `[""]` holds one element, and is
	// not `[]`); an object whose keys are all Unset is Unset itself.
	describe("an unstripped controlling value", () => {
		const cases: [
			string,
			unknown,
			FieldCondition["operator"],
			unknown,
			boolean,
		][] = [
			['[""]', [""], "exists", undefined, true],
			['[""]', [""], "in", ["a"], false],
			['[""]', [""], "not_in", ["a"], true],
			['["a", ""]', ["a", ""], "exists", undefined, true],
			['["a", ""]', ["a", ""], "in", ["a"], true],
			['["a", ""]', ["a", ""], "not_in", ["a"], false],
			['["b", ""]', ["b", ""], "in", ["a"], false],
			['["b", ""]', ["b", ""], "not_in", ["a"], true],
			['{"k": ""}', { k: "" }, "exists", undefined, false],
			['{"k": ""}', { k: "" }, "neq", "a", true],
			['{"k": [null]}', { k: [null] }, "exists", undefined, true],
			['{"k": {"j": null}}', { k: { j: null } }, "exists", undefined, false],
		];
		for (const [label, value, operator, expected, want] of cases) {
			it(`${label} ${operator} ${JSON.stringify(expected) ?? ""}`, () => {
				const condition: Record<string, unknown> = { field: "kind", operator };
				if (expected !== undefined) condition.value = expected;
				expect(holds(condition, { kind: value })).toBe(want);
			});
		}
	});

	describe("chaining", () => {
		it("does not hold when the controlling Field is hidden", () => {
			const hiddenKind = field("select", "kind", { hidden: true });
			expect(
				holds(
					{ field: "kind", operator: "eq", value: "book" },
					{ kind: "book" },
					[hiddenKind],
				),
			).toBe(false);
		});

		it("does not hold when the controlling Field's own Condition does not", () => {
			const genre = field("select", "genre");
			const middle = field("select", "kind", {
				condition: { field: "genre", operator: "eq", value: "fiction" },
			});
			const c = { field: "kind", operator: "eq", value: "book" };
			expect(holds(c, { genre: "poetry", kind: "book" }, [genre, middle])).toBe(
				false,
			);
			expect(
				holds(c, { genre: "fiction", kind: "book" }, [genre, middle]),
			).toBe(true);
		});

		it("chains through a controlling Field that is hidden further up", () => {
			const genre = field("select", "genre", { hidden: true });
			const middle = field("select", "kind", {
				condition: { field: "genre", operator: "exists", value: undefined },
			});
			expect(
				holds(
					{ field: "kind", operator: "neq", value: "x" },
					{ genre: "fiction", kind: "book" },
					[genre, middle],
				),
			).toBe(false);
		});

		it("ignores its own hidden: that is the caller's", () => {
			const target = field("text", "detail", {
				hidden: true,
				condition: { field: "kind", operator: "eq", value: "book" },
			});
			expect(conditionHolds(target, { kind: "book" }, [kind, target])).toBe(
				true,
			);
		});

		it("reads siblings across Markers: a Tab is no boundary", () => {
			const target = when({ field: "kind", operator: "eq", value: "book" });
			const fields = [
				field("section", "first"),
				kind,
				field("section", "second"),
				target,
			];
			expect(conditionHolds(target, { kind: "book" }, fields)).toBe(true);
		});

		it("terminates on a cycle, whichever Field it starts from", () => {
			const a = field("select", "a", {
				condition: { field: "b", operator: "eq", value: "x" },
			});
			const b = field("select", "b", {
				condition: { field: "a", operator: "eq", value: "y" },
			});
			const fields = [a, b];
			expect(conditionHolds(a, { a: "y", b: "x" }, fields)).toBe(true);
			expect(conditionHolds(b, { a: "y", b: "x" }, fields)).toBe(true);
			expect(conditionHolds(a, { a: "z", b: "x" }, fields)).toBe(false);
			expect(conditionHolds(b, { a: "z", b: "x" }, fields)).toBe(false);
		});
	});

	describe("a Condition validateSpec refuses", () => {
		it("reads a controlling Field that is no sibling as Unset", () => {
			expect(holds({ field: "nope", operator: "exists" }, { nope: "x" })).toBe(
				false,
			);
			expect(holds({ field: "nope", operator: "neq", value: "x" }, {})).toBe(
				true,
			);
		});

		it("reads a controlling container as Unset", () => {
			const rows = field("group", "rows");
			expect(
				holds({ field: "rows", operator: "exists" }, { rows: [{ _id: "a" }] }, [
					rows,
				]),
			).toBe(false);
		});

		it("ignores a Condition with an unknown operator", () => {
			expect(holds({ field: "kind", operator: "gt", value: 1 }, {})).toBe(true);
		});

		it("reads a record that is not an object as empty", () => {
			const target = when({ field: "kind", operator: "exists" });
			expect(conditionHolds(target, null, [kind, target])).toBe(false);
		});
	});
});
