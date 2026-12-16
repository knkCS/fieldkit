// src/renderer/fields/__tests__/reference-tree-strings.test.tsx
/**
 * The strings a Reference Tree shows on its rows, as a control built on it
 * passes them (#545) — the Manipulation Tree translates them through its
 * labels. Without them the tree says what it always said.
 */
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Reference } from "../../../schema/reference";
import { readReferenceTree } from "../../../schema/reference-tree";
import type { Field } from "../../../schema/types";
import { ReferenceTree, type ReferenceTreeStrings } from "../reference-tree";

const spec = [
	{
		field_type: "text",
		config: { name: "Note", api_accessor: "note", required: false },
		settings: {},
		children: null,
		system: false,
	},
	{
		field_type: "text",
		config: { name: "Page", api_accessor: "page", required: false },
		settings: {},
		children: null,
		system: false,
	},
] as unknown as Field[];

const value: Reference[] = [
	{ _id: "r1", id: "article-1", values: { note: "x" } },
];

function renderTree(strings?: ReferenceTreeStrings) {
	return render(
		<ChakraProvider value={defaultSystem}>
			<ReferenceTree
				rows={readReferenceTree(value)}
				value={value}
				names={{ "article-1": "Cats" }}
				onChange={() => {}}
				referenceSpec={spec}
				onOpenValues={() => {}}
				strings={strings}
			/>
		</ChakraProvider>,
	);
}

describe("ReferenceTree's strings", () => {
	it("names the grip, Remove and the values badge with the strings given", () => {
		renderTree({
			reorder: (name) => `${name} verschieben`,
			remove: (name) => `${name} entfernen`,
			values: (name, filled, asked) =>
				`Werte für ${name}: ${String(filled)} von ${String(asked)}`,
		});
		expect(
			screen.getByRole("button", { name: "Cats verschieben" }),
		).toBeTruthy();
		expect(screen.getByRole("button", { name: "Cats entfernen" })).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "Werte für Cats: 1 von 2" }),
		).toBeTruthy();
	});

	it("keeps today's English with no strings given", () => {
		renderTree();
		expect(screen.getByRole("button", { name: "Reorder Cats" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Remove Cats" })).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "Values for Cats: 1 of 2 filled" }),
		).toBeTruthy();
	});

	it("keeps the English of any string left out", () => {
		renderTree({ remove: (name) => `${name} entfernen` });
		expect(screen.getByRole("button", { name: "Reorder Cats" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Cats entfernen" })).toBeTruthy();
	});
});
