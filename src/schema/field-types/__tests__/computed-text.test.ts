import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isComputedField } from "../../computed";
import type { Field } from "../../types";
import { validateSpec } from "../../validate-spec";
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

// The template rules are Go's alone (ADR-0034's departure from ADR-0018):
// every conformance fixture whose template Go refuses marks validateSpec
// goOnly, so the shared runner skips it here. This is the TS half of those
// fixtures: TS's validateSpec accepts each of them.
describe("computed_text's template rules are Go's", () => {
	const dir = path.resolve(
		__dirname,
		"../../../../conformance/unreleased/validate-spec",
	);
	const fixtures = readdirSync(dir).filter((name) =>
		name.startsWith("computed-text-template-"),
	);
	const plugins = new Map(
		builtInFieldTypes
			.filter((plugin) => plugin.settingsSchema)
			.map((plugin) => [plugin.id, plugin]),
	);

	it("finds the fixtures", () => {
		expect(fixtures.length).toBeGreaterThan(0);
	});

	for (const name of fixtures) {
		it(`accepts ${name}`, () => {
			const fixture = JSON.parse(readFileSync(path.join(dir, name), "utf8"));
			expect(validateSpec(fixture.spec, plugins).fieldErrors).toEqual([]);
		});
	}
});
