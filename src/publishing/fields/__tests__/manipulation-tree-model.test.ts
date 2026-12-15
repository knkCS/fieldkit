// src/publishing/fields/__tests__/manipulation-tree-model.test.ts
import { describe, expect, it } from "vitest";
import { readReferenceTree } from "../../../schema/reference-tree";
import type { ManipulationNode } from "../../field-types/manipulation-tree";
import { DEFAULT_MANIPULATION_TREE_LABELS as labels } from "../manipulation-tree-labels";
import {
	addedNode,
	hasAuthoredIntentsBelow,
	isDeletable,
	leftOut,
	manipulationDropBounds,
	manipulationMarks,
	markMovedAt,
	topLevelContentIds,
	withoutMovedAt,
	withPinAt,
} from "../manipulation-tree-model";

function counter() {
	let n = 0;
	return () => `id${String(++n)}`;
}

describe("addedNode", () => {
	it("expands a table of contents: every node include, origin toc, Pins as returned", () => {
		const node = addedNode({
			id: "law",
			pin: null,
			depth: 0,
			fresh: counter(),
			fromToc: {
				id: "law",
				pin: "law-r1",
				children: [
					{ id: "p1", pin: "p1-r1", children: [{ id: "p2" }] },
					{ id: "p3", pin: "" },
				],
			},
		});
		expect(node).toEqual({
			_id: "id1",
			id: "law",
			intent: "include",
			pin: "law-r1",
			children: [
				{
					_id: "id2",
					id: "p1",
					intent: "include",
					origin: "toc",
					pin: "p1-r1",
					children: [
						{ _id: "id3", id: "p2", intent: "include", origin: "toc" },
					],
				},
				{ _id: "id4", id: "p3", intent: "include", origin: "toc" },
			],
		});
	});

	it("is one node without a table of contents, with the picker's Pin", () => {
		expect(
			addedNode({
				id: "c",
				pin: "c-r1",
				fromToc: null,
				depth: 0,
				fresh: counter(),
			}),
		).toEqual({ _id: "id1", id: "c", intent: "include", pin: "c-r1" });
	});

	it("is manual where an Author placed it below the top level", () => {
		expect(
			addedNode({
				id: "c",
				pin: null,
				fromToc: null,
				depth: 2,
				fresh: counter(),
			}),
		).toEqual({ _id: "id1", id: "c", intent: "include", origin: "manual" });
		const expanded = addedNode({
			id: "c",
			pin: null,
			depth: 1,
			fresh: counter(),
			fromToc: { id: "c", children: [{ id: "d" }] },
		});
		expect(expanded.origin).toBe("manual");
		expect(expanded.children?.[0].origin).toBe("toc");
	});

	it("keeps the picked Content at the root whatever id the toc echoed", () => {
		const node = addedNode({
			id: "picked",
			pin: null,
			depth: 0,
			fresh: counter(),
			fromToc: { id: "other", pin: "r" },
		});
		expect(node.id).toBe("picked");
	});
});

const value: ManipulationNode[] = [
	{
		_id: "a",
		id: "law",
		intent: "include",
		children: [
			{ _id: "b", id: "p1", intent: "include", origin: "toc" },
			{
				_id: "c",
				id: "p2",
				intent: "include",
				origin: "manual",
				children: [{ _id: "d", id: "p3", intent: "annotate", origin: "toc" }],
			},
			{ _id: "e", id: "p4", intent: "include" },
		],
	},
	{ _id: "f", id: "law2", intent: "include" },
];

describe("delete rules", () => {
	const rows = readReferenceTree(value);

	it("deletes a top-level and a manual node, never a toc one", () => {
		expect(rows.map(isDeletable)).toEqual([
			true,
			false,
			true,
			false,
			false,
			true,
		]);
	});

	it("asks first only where a manipulation hangs below", () => {
		expect(
			rows.map((_, index) => hasAuthoredIntentsBelow(rows, index)),
		).toEqual([true, false, true, false, false, false]);
	});
});

describe("marks", () => {
	it("names the Intent with its mode, moved and a Gap", () => {
		expect(
			manipulationMarks(
				{ intent: "exclude", mode: "itemOnly", moved: true },
				labels,
			),
		).toEqual([
			{ kind: "exclude", label: "Left out · this node only" },
			{ kind: "moved", label: "Moved" },
			{ kind: "gap", label: "Gap" },
		]);
		expect(
			manipulationMarks(
				{ intent: "replace", mode: "childrenOnly", pin: "r" },
				labels,
			),
		).toEqual([{ kind: "replace", label: "Replaced · its children" }]);
		expect(manipulationMarks({ intent: "include", pin: "r" }, labels)).toEqual(
			[],
		);
	});

	it("draws a node the Title leaves out as left out, a childrenOnly one not", () => {
		expect(leftOut({ intent: "exclude" })).toBe(true);
		expect(leftOut({ intent: "replace", mode: "itemOnly" })).toBe(true);
		expect(leftOut({ intent: "exclude", mode: "childrenOnly" })).toBe(false);
		expect(leftOut({ intent: "annotate" })).toBe(false);
	});
});

describe("value edits", () => {
	it("reads the top-level Contents only", () => {
		expect(topLevelContentIds(value)).toEqual(["law", "law2"]);
		expect(topLevelContentIds(null)).toEqual([]);
	});

	it("re-pins one node and leaves everything else as it stands", () => {
		const next = withPinAt(value, [0, 1, 0], "p3-r2") as ManipulationNode[];
		expect(next[0].children?.[1].children?.[0].pin).toBe("p3-r2");
		expect(next[1]).toBe(value[1]);
		expect(next[0].children?.[0]).toBe(value[0].children?.[0]);
	});
});

describe("moves", () => {
	const value: ManipulationNode[] = [
		{
			_id: "law",
			id: "law",
			intent: "include",
			children: [
				{ _id: "p1", id: "p1", intent: "include", origin: "toc" },
				{ _id: "p2", id: "p2", intent: "include" },
				{ _id: "m", id: "m", intent: "include", origin: "manual" },
			],
		},
		{ _id: "other", id: "other", intent: "include" },
	];

	it("keeps a document root at the top level and every other node off it", () => {
		const [root, child] = readReferenceTree(value);
		expect(manipulationDropBounds(root)).toEqual({
			min: 0,
			max: 0,
			adopts: false,
		});
		expect(manipulationDropBounds(child)).toEqual({ min: 1 });
	});

	it("marks a moved toc node moved, an origin-less one below a root included", () => {
		const next = markMovedAt(value, [
			[0, 0],
			[0, 1],
		]);
		expect(next[0]).toMatchObject({
			children: [
				{ _id: "p1", moved: true },
				{ _id: "p2", moved: true },
				{ _id: "m" },
			],
		});
	});

	it("never marks a manual node or a document root", () => {
		const next = markMovedAt(value, [[0, 2], [1]]) as ManipulationNode[];
		expect(next[0].children?.[2]).not.toHaveProperty("moved");
		expect(next[1]).not.toHaveProperty("moved");
	});

	it("takes `moved` off a node, sending it back at the next re-expansion", () => {
		const moved = markMovedAt(value, [[0, 0]]);
		const back = withoutMovedAt(moved, [0, 0]) as ManipulationNode[];
		expect(back[0].children?.[0]).toEqual({
			_id: "p1",
			id: "p1",
			intent: "include",
			origin: "toc",
		});
	});
});
