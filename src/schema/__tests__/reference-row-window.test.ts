// src/schema/__tests__/reference-row-window.test.ts
import { describe, expect, it } from "vitest";
import {
	REFERENCE_TREE_WINDOW_THRESHOLD,
	referenceRowOffsets,
	referenceRowScrollTarget,
	referenceRowWindow,
	referenceTreeIsWindowed,
	referenceWindowItems,
	windowedReferenceIndices,
} from "../reference-tree";

describe("referenceTreeIsWindowed", () => {
	it("windows only past the threshold, so a small tree renders every row", () => {
		const at = Array.from({ length: REFERENCE_TREE_WINDOW_THRESHOLD });
		expect(referenceTreeIsWindowed(at)).toBe(false);
		expect(referenceTreeIsWindowed([...at, null])).toBe(true);
	});
});

describe("referenceRowOffsets", () => {
	it("answers where each row starts, and the total after the last", () => {
		expect(referenceRowOffsets([10, 20, 30])).toEqual([0, 10, 30, 60]);
	});

	it("answers a single zero for no rows", () => {
		expect(referenceRowOffsets([])).toEqual([0]);
	});
});

describe("referenceRowWindow", () => {
	// A hundred rows of 10px each: row i spans [10i, 10i + 10).
	const offsets = referenceRowOffsets(Array.from({ length: 100 }, () => 10));

	it("mounts the rows the viewport touches, plus the overscan either side", () => {
		expect(
			referenceRowWindow({
				offsets,
				scrollTop: 200,
				viewportHeight: 50,
				overscan: 3,
			}),
		).toEqual({ start: 17, end: 28 });
	});

	it("counts a row cut by the viewport's edge as in view", () => {
		expect(
			referenceRowWindow({
				offsets,
				scrollTop: 205,
				viewportHeight: 50,
				overscan: 0,
			}),
		).toEqual({ start: 20, end: 26 });
	});

	it("clamps the overscan at both ends of the list", () => {
		expect(
			referenceRowWindow({
				offsets,
				scrollTop: 0,
				viewportHeight: 30,
				overscan: 5,
			}),
		).toEqual({ start: 0, end: 8 });
		expect(
			referenceRowWindow({
				offsets,
				scrollTop: 980,
				viewportHeight: 30,
				overscan: 5,
			}),
		).toEqual({ start: 92, end: 100 });
	});

	it("reads a scroll past the end as the last screenful", () => {
		expect(
			referenceRowWindow({
				offsets,
				scrollTop: 5000,
				viewportHeight: 30,
				overscan: 0,
			}),
		).toEqual({ start: 97, end: 100 });
	});

	it("answers an empty window for no rows", () => {
		expect(
			referenceRowWindow({
				offsets: [0],
				scrollTop: 0,
				viewportHeight: 30,
				overscan: 2,
			}),
		).toEqual({ start: 0, end: 0 });
	});
});

describe("windowedReferenceIndices", () => {
	it("is the window itself when nothing is pinned", () => {
		expect(windowedReferenceIndices({ start: 2, end: 5 }, [])).toEqual([
			2, 3, 4,
		]);
	});

	it("adds a pinned row outside the window, in reading order", () => {
		expect(windowedReferenceIndices({ start: 4, end: 6 }, [9, 1, 5])).toEqual([
			1, 4, 5, 9,
		]);
	});

	it("ignores a pin that names no row", () => {
		expect(
			windowedReferenceIndices({ start: 0, end: 2 }, [-1, Number.NaN]),
		).toEqual([0, 1]);
	});
});

describe("referenceRowScrollTarget", () => {
	const offsets = referenceRowOffsets(Array.from({ length: 100 }, () => 10));

	it("puts the row in the middle of the viewport", () => {
		expect(referenceRowScrollTarget({ offsets, index: 50, viewportHeight: 50 }))
			// Row 50 spans [500, 510); centred in 50px it starts 20px down.
			.toBe(480);
	});

	it("never scrolls before the top or past the end", () => {
		expect(
			referenceRowScrollTarget({ offsets, index: 1, viewportHeight: 50 }),
		).toBe(0);
		expect(
			referenceRowScrollTarget({ offsets, index: 99, viewportHeight: 50 }),
		).toBe(950);
	});
});

describe("referenceWindowItems", () => {
	const offsets = referenceRowOffsets([10, 10, 10, 10, 10, 10]);

	it("stands a spacer in for each run of rows not mounted", () => {
		expect(referenceWindowItems(offsets, [2, 3])).toEqual({
			items: [
				{ kind: "spacer", key: "spacer-0", height: 20 },
				{ kind: "row", index: 2 },
				{ kind: "row", index: 3 },
				{ kind: "spacer", key: "spacer-4", height: 20 },
			],
			includesEnd: false,
		});
	});

	it("splits the spacers around a pinned row outside the window", () => {
		expect(referenceWindowItems(offsets, [0, 4, 5]).items).toEqual([
			{ kind: "row", index: 0 },
			{ kind: "spacer", key: "spacer-1", height: 30 },
			{ kind: "row", index: 4 },
			{ kind: "row", index: 5 },
		]);
	});

	it("says when the mounted rows reach the end of the list", () => {
		expect(referenceWindowItems(offsets, [4, 5]).includesEnd).toBe(true);
		expect(referenceWindowItems([0], []).includesEnd).toBe(true);
	});
});
