// src/publishing/fields/__tests__/manipulation-tree-labels.test.ts
import { describe, expect, it } from "vitest";
import {
	DEFAULT_MANIPULATION_TREE_LABELS,
	referenceFindStrings,
	referenceTreeStrings,
} from "../manipulation-tree-labels";

describe("referenceTreeStrings", () => {
	it("says today's English with the default labels", () => {
		const strings = referenceTreeStrings(DEFAULT_MANIPULATION_TREE_LABELS);
		expect(strings.reorder?.("Cats")).toBe("Reorder Cats");
		expect(strings.remove?.("Cats")).toBe("Remove Cats");
		expect(strings.values?.("Cats", 1, 2)).toBe(
			"Values for Cats: 1 of 2 filled",
		);
		expect(strings.adopting?.(1)).toBe("Adopting 1 Reference");
		expect(strings.adopting?.(3)).toBe("Adopting 3 References");
		expect(strings.expand?.("Cats")).toBe("Expand Cats");
		expect(strings.collapse?.("Cats")).toBe("Collapse Cats");
		expect(strings.expandAll).toBe("Expand all");
		expect(strings.collapseAll).toBe("Collapse all");
		expect(strings.revealed?.("Cats")).toBe("Revealed Cats");
		expect(strings.insert?.asRoot).toBe("Insert as a root Reference");
		expect(strings.insert?.asChild?.("Cats")).toBe("Insert as a child of Cats");
		expect(strings.insert?.asSibling?.("Cats")).toBe(
			"Insert as a sibling of Cats",
		);
		expect(strings.insertAtCap).toBe("Maximum number of References reached");
	});

	it("fills a Consumer's labels, choosing the one for a single node", () => {
		const strings = referenceTreeStrings({
			...DEFAULT_MANIPULATION_TREE_LABELS,
			adopting: "Übernimmt {count} Knoten",
			adoptingOne: "Übernimmt einen Knoten",
			valuesBadge: "{name}: {filled}/{asked}",
		});
		expect(strings.adopting?.(1)).toBe("Übernimmt einen Knoten");
		expect(strings.adopting?.(4)).toBe("Übernimmt 4 Knoten");
		expect(strings.values?.("Katzen", 0, 3)).toBe("Katzen: 0/3");
	});
});

describe("referenceFindStrings", () => {
	it("says today's English with the default labels", () => {
		const strings = referenceFindStrings(DEFAULT_MANIPULATION_TREE_LABELS);
		expect(strings.previous).toBe("Previous match");
		expect(strings.next).toBe("Next match");
		expect(strings.noMatches).toBe("No matches");
		expect(strings.resolving).toBe("Resolving names…");
		expect(strings.count?.(2, 3)).toBe("2 of 3");
		expect(strings.resolvingReservation).toBe("resolving names");
		expect(strings.partialReservation).toBe("some names unresolved");
	});

	it("fills a Consumer's count", () => {
		const strings = referenceFindStrings({
			...DEFAULT_MANIPULATION_TREE_LABELS,
			findCount: "{position} von {total}",
		});
		expect(strings.count?.(2, 3)).toBe("2 von 3");
	});
});
