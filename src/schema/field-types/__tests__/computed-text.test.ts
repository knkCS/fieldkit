import { describe, expect, it } from "vitest";
import { isComputedField } from "../../computed";
import type { Field } from "../../types";
import { computedTextPlugin } from "../computed-text";
import { builtInFieldTypes } from "../index";

const field: Field = {
	field_type: "computed_text",
	config: {
		name: "Title",
		api_accessor: "title",
		required: true,
		instructions: "",
	},
	settings: { template: "{{.journal}} {{.issue}}" },
	children: null,
	system: false,
};

describe("computedTextPlugin (Template Text, ADR-0034)", () => {
	it("is a built-in type at the root only, hidden by its type", () => {
		expect(builtInFieldTypes).toContain(computedTextPlugin);
		expect(computedTextPlugin.positions).toEqual(["root"]);
		expect(isComputedField(field)).toBe(true);
		expect(isComputedField({ field_type: "template_text" })).toBe(false);
	});

	it("holds a string and is never required, whatever config says", () => {
		const zodType = computedTextPlugin.toZodType(field);
		expect(zodType.safeParse("BayVBl 2026/14").success).toBe(true);
		expect(zodType.safeParse("").success).toBe(true);
		expect(zodType.safeParse(14).success).toBe(false);
	});

	it("takes a non-empty template and nothing else", () => {
		const schema = computedTextPlugin.settingsSchema;
		expect(schema?.safeParse({ template: "{{.a}}" }).success).toBe(true);
		expect(schema?.safeParse({}).success).toBe(false);
		expect(schema?.safeParse({ template: "" }).success).toBe(false);
		expect(schema?.safeParse({ template: 3 }).success).toBe(false);
		expect(schema?.safeParse({ template: "x", mode: "go" }).success).toBe(
			false,
		);
	});

	it("yields its rendering as its text", () => {
		expect(computedTextPlugin.text?.(field, "BayVBl 2026/14")).toBe(
			"BayVBl 2026/14",
		);
	});
});
