// src/publishing/fields/__tests__/manipulation-tree-model.test.ts
import { describe, expect, it } from "vitest";
import { readReferenceTree } from "../../../schema/reference-tree";
import type { ManipulationNode } from "../../field-types/manipulation-tree";
import { DEFAULT_MANIPULATION_TREE_LABELS as labels } from "../manipulation-tree-labels";
import {
	addedNode,
	asPrinted,
	coveredNodeIds,
	hasAuthoredIntentsBelow,
	isDeletable,
	leaveOutOptions,
	leftOut,
	losesValues,
	manipulationDropBounds,
	manipulationMarks,
	manipulationRowStates,
	markMovedAt,
	topLevelContentIds,
	withBroughtBackAt,
	withLeftOutAt,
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

describe("leaving out", () => {
	function tree(): ManipulationNode[] {
		return [
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{
						_id: "s1",
						id: "s1",
						intent: "include",
						origin: "toc",
						children: [
							{ _id: "p1", id: "p1", intent: "include", origin: "toc" },
						],
					},
					{
						_id: "p2",
						id: "p2",
						intent: "annotate",
						values: { redtitel: "Mine" },
					},
				],
			},
		];
	}

	it("offers the three modes on a node with children, one on a leaf, none on a root", () => {
		const rows = readReferenceTree(tree());
		const covered = new Set<string>();
		expect(leaveOutOptions(rows[0], covered)).toEqual({
			modes: [],
			bringBack: false,
		});
		expect(leaveOutOptions(rows[1], covered)).toEqual({
			modes: ["itemWithChildren", "itemOnly", "childrenOnly"],
			bringBack: false,
		});
		expect(leaveOutOptions(rows[2], covered)).toEqual({
			modes: ["itemWithChildren"],
			bringBack: false,
		});
	});

	it("offers bringing back and the other modes on a left-out node", () => {
		const value = withLeftOutAt(tree(), [[0, 0]], "itemOnly");
		const rows = readReferenceTree(value);
		expect(leaveOutOptions(rows[1], new Set())).toEqual({
			modes: ["itemWithChildren", "childrenOnly"],
			bringBack: true,
		});
	});

	it("offers nothing on a covered node or a replaced one: that is the replacement's", () => {
		const rows = readReferenceTree([
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{
						_id: "a",
						id: "a",
						intent: "replace",
						with: { id: "na" },
						covers: ["b"],
					},
					{ _id: "b", id: "b", intent: "exclude", mode: "itemWithChildren" },
				],
			},
		]);
		const covered = coveredNodeIds(rows.map((row) => row.reference));
		expect(covered).toEqual(new Set(["b"]));
		expect(leaveOutOptions(rows[1], covered)).toEqual({
			modes: [],
			bringBack: false,
		});
		expect(leaveOutOptions(rows[2], covered)).toEqual({
			modes: [],
			bringBack: false,
		});
	});

	it("sets intent and mode on every node named, dropping values a mode cannot hold", () => {
		const value = withLeftOutAt(
			tree(),
			[
				[0, 0],
				[0, 1],
			],
			"itemWithChildren",
		) as ManipulationNode[];
		const [s1, p2] = value[0].children ?? [];
		expect(s1).toMatchObject({ intent: "exclude", mode: "itemWithChildren" });
		expect(s1.children?.[0].intent).toBe("include");
		expect(p2).toEqual({
			_id: "p2",
			id: "p2",
			intent: "exclude",
			mode: "itemWithChildren",
		});
	});

	it("keeps an include's values when only its children are left out", () => {
		const start = tree();
		const s1 = start[0].children?.[0] as ManipulationNode;
		s1.values = { note: "kept" };
		const value = withLeftOutAt(start, [[0, 0]], "childrenOnly");
		expect((value as ManipulationNode[])[0].children?.[0]).toMatchObject({
			intent: "exclude",
			mode: "childrenOnly",
			values: { note: "kept" },
		});
	});

	it("tells when leaving out loses values", () => {
		const [, , , p2] = readReferenceTree(tree()).map((row) => row.reference);
		expect(losesValues(p2, "childrenOnly")).toBe(true);
		const include = { intent: "include", values: { a: 1 } };
		expect(losesValues(include, "itemOnly")).toBe(true);
		expect(losesValues(include, "childrenOnly")).toBe(false);
		expect(losesValues({ intent: "include" }, "itemOnly")).toBe(false);
		expect(losesValues({ intent: "include", values: {} }, "itemOnly")).toBe(
			false,
		);
	});

	it("brings a node back as an include without mode", () => {
		const out = withLeftOutAt(tree(), [[0, 0]], "itemOnly");
		const back = withBroughtBackAt(out, [0, 0]) as ManipulationNode[];
		expect(back).toEqual(tree());
	});

	it("keeps a childrenOnly node's values when it is brought back", () => {
		const start = tree();
		(start[0].children?.[0] as ManipulationNode).values = { note: "kept" };
		const out = withLeftOutAt(start, [[0, 0]], "childrenOnly");
		expect(withBroughtBackAt(out, [0, 0])).toEqual(start);
	});
});

describe("row states", () => {
	function states(value: ManipulationNode[]) {
		const rows = readReferenceTree(value);
		const answered = manipulationRowStates(rows);
		return rows.map((row, index) => [row.reference.id, answered[index]]);
	}
	const leaf = (id: string, extra: Partial<ManipulationNode> = {}) =>
		({ _id: id, id, intent: "include", ...extra }) as ManipulationNode;

	it("greys a left-out node and its branch", () => {
		expect(
			states([
				leaf("law", {
					children: [
						leaf("s", {
							intent: "exclude",
							mode: "itemWithChildren",
							children: [leaf("p")],
						}),
						leaf("q"),
					],
				}),
			]),
		).toEqual([
			["law", { dimmed: false, movedUp: false }],
			["s", { dimmed: true, movedUp: false }],
			["p", { dimmed: true, movedUp: false }],
			["q", { dimmed: false, movedUp: false }],
		]);
	});

	it("marks an itemOnly node's children moved up, and greys only it", () => {
		expect(
			states([
				leaf("law", {
					children: [
						leaf("s", {
							intent: "exclude",
							mode: "itemOnly",
							children: [leaf("p", { children: [leaf("x")] })],
						}),
					],
				}),
			]),
		).toEqual([
			["law", { dimmed: false, movedUp: false }],
			["s", { dimmed: true, movedUp: false }],
			["p", { dimmed: false, movedUp: true }],
			["x", { dimmed: false, movedUp: false }],
		]);
	});

	it("keeps a childrenOnly node normal and greys its branch", () => {
		expect(
			states([
				leaf("law", {
					children: [
						leaf("s", {
							intent: "exclude",
							mode: "childrenOnly",
							children: [leaf("p", { children: [leaf("x")] })],
						}),
					],
				}),
			]),
		).toEqual([
			["law", { dimmed: false, movedUp: false }],
			["s", { dimmed: false, movedUp: false }],
			["p", { dimmed: true, movedUp: false }],
			["x", { dimmed: true, movedUp: false }],
		]);
	});

	it("shows the moved-up mark beside the node's others", () => {
		expect(
			manipulationMarks({ intent: "include", pin: "r" }, labels, {
				movedUp: true,
			}),
		).toEqual([{ kind: "movedUp", label: "Moved up" }]);
	});
});

describe("as printed", () => {
	const n = (id: string, extra: Partial<ManipulationNode> = {}) =>
		({ _id: id, id, intent: "include", ...extra }) as ManipulationNode;

	it("hides left-out nodes and puts an itemOnly node's children in its place", () => {
		const value = [
			n("law", {
				children: [
					n("a", { intent: "exclude", children: [n("a1")] }),
					n("b", {
						intent: "exclude",
						mode: "itemOnly",
						children: [
							n("b1"),
							n("b2", { intent: "exclude", mode: "itemWithChildren" }),
							n("b3", {
								intent: "exclude",
								mode: "itemOnly",
								children: [n("b31")],
							}),
						],
					}),
					n("c", {
						intent: "exclude",
						mode: "childrenOnly",
						children: [n("c1")],
					}),
					n("d"),
				],
			}),
		];
		expect(asPrinted(value)).toEqual([
			n("law", {
				children: [
					n("b1"),
					n("b31"),
					n("c", { intent: "exclude", mode: "childrenOnly" }),
					n("d"),
				],
			}),
		]);
	});

	it("keeps entries that are not nodes out of it", () => {
		expect(asPrinted([null, "x", n("a")])).toEqual([n("a")]);
		expect(asPrinted(undefined)).toEqual([]);
	});
});
