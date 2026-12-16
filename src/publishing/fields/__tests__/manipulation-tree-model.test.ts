// src/publishing/fields/__tests__/manipulation-tree-model.test.ts
import { describe, expect, it } from "vitest";
import { builtInFieldTypes } from "../../../schema/field-types";
import { readReferenceTree } from "../../../schema/reference-tree";
import type { Field } from "../../../schema/types";
import { validateValue } from "../../../schema/validate-value";
import { publishingFieldTypes } from "../..";
import {
	coversFailures,
	type ManipulationNode,
} from "../../field-types/manipulation-tree";
import { DEFAULT_MANIPULATION_TREE_LABELS as labels } from "../manipulation-tree-labels";
import {
	addedNode,
	annotatable,
	asPrinted,
	countedBy,
	coveredNodeIds,
	coversGuard,
	expansionCapBreach,
	extendRun,
	filteredManipulationRows,
	hasAuthoredIntentsBelow,
	isDeletable,
	isOutdatedPin,
	leaveOutOptions,
	leftOut,
	losesValues,
	MANIPULATION_COUNTERS,
	manipulationCounts,
	manipulationDropBounds,
	manipulationMarks,
	manipulationRowStates,
	markMovedAt,
	outdatedPinKey,
	pinnedContents,
	referenceValuesEditable,
	replaceable,
	replacedContents,
	replacementContentId,
	replacementOf,
	selectionRun,
	shrinkRun,
	storedTreeSize,
	topLevelContentIds,
	withAnnotationAt,
	withBroughtBackAt,
	withLeftOutAt,
	withoutMovedAt,
	withoutReplacement,
	withPinAt,
	withPinsRaised,
	withReplacement,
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

describe("expansionCapBreach", () => {
	// A law with two paragraphs, the second holding one more: three levels.
	const expanded: ManipulationNode = {
		_id: "a",
		id: "law",
		intent: "include",
		children: [
			{ _id: "b", id: "p1", intent: "include", origin: "toc" },
			{
				_id: "c",
				id: "p2",
				intent: "include",
				origin: "toc",
				children: [{ _id: "d", id: "p3", intent: "include", origin: "toc" }],
			},
		],
	};

	it("answers null without caps", () => {
		expect(
			expansionCapBreach({ node: expanded, depth: 5, treeSize: 1000 }),
		).toBeNull();
	});

	it("answers null where the expansion fits both caps exactly", () => {
		expect(
			expansionCapBreach({
				node: expanded,
				depth: 1,
				treeSize: 6,
				itemCap: 10,
				depthCeiling: 3,
			}),
		).toBeNull();
	});

	it("counts the whole expanded branch against max_items", () => {
		expect(
			expansionCapBreach({
				node: expanded,
				depth: 0,
				treeSize: 7,
				itemCap: 10,
			}),
		).toEqual({ items: { adding: 4, total: 11, cap: 10 } });
	});

	it("measures the branch's deepest node at the depth it lands", () => {
		// Placed one level in, the branch reaches four levels; max_depth 3.
		expect(
			expansionCapBreach({
				node: expanded,
				depth: 1,
				treeSize: 0,
				depthCeiling: 2,
			}),
		).toEqual({ depth: { levels: 4, cap: 3 } });
	});

	it("reports both caps where both break", () => {
		expect(
			expansionCapBreach({
				node: expanded,
				depth: 0,
				treeSize: 9,
				itemCap: 10,
				depthCeiling: 1,
			}),
		).toEqual({
			items: { adding: 4, total: 13, cap: 10 },
			depth: { levels: 3, cap: 2 },
		});
	});
});

describe("storedTreeSize", () => {
	it("counts every item at every level, a malformed one too, as the Schema does", () => {
		expect(storedTreeSize(undefined)).toBe(0);
		expect(
			storedTreeSize([
				{ _id: "a", id: "x", intent: "include", children: [{ _id: "b" }, 7] },
				"broken",
				{ children: [{ _id: "c" }] },
			]),
		).toBe(6);
	});
});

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
		const covered = coversGuard(tree());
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
		expect(leaveOutOptions(rows[1], coversGuard(value))).toEqual({
			modes: ["itemWithChildren", "childrenOnly"],
			bringBack: true,
		});
	});

	it("offers nothing on a covered node or a replaced one: that is the replacement's", () => {
		const value: ManipulationNode[] = [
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
		];
		const rows = readReferenceTree(value);
		expect(coveredNodeIds(rows.map((row) => row.reference))).toEqual(
			new Set(["b"]),
		);
		const covered = coversGuard(value);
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

describe("replacing", () => {
	function n(
		id: string,
		extra: Partial<ManipulationNode> = {},
	): ManipulationNode {
		return {
			_id: id,
			id: `c-${id}`,
			intent: "include",
			origin: "toc",
			...extra,
		};
	}

	/** Two laws: a with a section a1 (a1x, a1y), a2 and a3; b with b1, b2. */
	function title(
		edit: Record<string, Partial<ManipulationNode>> = {},
	): ManipulationNode[] {
		const at = (id: string, children?: ManipulationNode[]) =>
			n(id, { ...(children ? { children } : {}), ...edit[id] });
		const root = (id: string, children: ManipulationNode[]) => {
			const { origin: _o, ...node } = at(id, children);
			return node;
		};
		return [
			root("a", [at("a1", [at("a1x"), at("a1y")]), at("a2"), at("a3")]),
			root("b", [at("b1"), at("b2")]),
		];
	}

	const spec = [
		{
			field_type: "manipulation_tree",
			config: {
				name: "Composition",
				api_accessor: "title",
				required: false,
				instructions: "",
			},
			settings: { blueprints: [{ blueprint: "law" }] },
			children: null,
			system: false,
		},
	] as Field[];
	const plugins = [...builtInFieldTypes, ...publishingFieldTypes];
	const errors = (value: unknown) =>
		validateValue(spec, { title: value }, plugins);

	function nodeOf(value: unknown[], id: string): Record<string, unknown> {
		const row = readReferenceTree(value).find(
			(each) => each.reference._id === id,
		);
		if (!row) throw new Error(id);
		return row.reference as unknown as Record<string, unknown>;
	}

	it("offers replacing on included nodes below the top level", () => {
		const rows = readReferenceTree(
			title({
				a2: { intent: "exclude", mode: "itemWithChildren" },
				a3: { intent: "annotate", values: { t: "x" } },
			}),
		);
		const offered = rows
			.filter((row) => replaceable(row))
			.map((row) => row.reference._id);
		expect(offered).toEqual(["a1", "a1x", "a1y", "a3", "b1", "b2"]);
	});

	it("saves one node as replace with its mode and with", () => {
		const next = withReplacement(title(), {
			ids: ["a1"],
			with: { id: "na", pin: "na-r1" },
			mode: "childrenOnly",
		});
		expect(nodeOf(next, "a1")).toMatchObject({
			intent: "replace",
			mode: "childrenOnly",
			with: { id: "na", pin: "na-r1" },
		});
		expect(nodeOf(next, "a1")).not.toHaveProperty("covers");
		expect(errors(next)).toEqual([]);
	});

	it("drops values a mode cannot hold, keeps a childrenOnly include's", () => {
		const value = title({ a1: { values: { page: 3 } } });
		const kept = withReplacement(value, {
			ids: ["a1"],
			with: { id: "na" },
			mode: "childrenOnly",
		});
		expect(nodeOf(kept, "a1").values).toEqual({ page: 3 });
		const dropped = withReplacement(value, {
			ids: ["a1"],
			with: { id: "na" },
			mode: "itemWithChildren",
		});
		expect(nodeOf(dropped, "a1")).not.toHaveProperty("values");
	});

	it("saves a run as one replace covering the others, each exclude/itemWithChildren", () => {
		const next = withReplacement(title(), {
			ids: ["a1y", "a2"],
			with: { id: "na" },
			mode: "itemOnly",
		});
		expect(nodeOf(next, "a1y")).toMatchObject({
			intent: "replace",
			mode: "itemWithChildren",
			with: { id: "na" },
			covers: ["a2"],
		});
		expect(nodeOf(next, "a2")).toEqual({
			_id: "a2",
			id: "c-a2",
			origin: "toc",
			intent: "exclude",
			mode: "itemWithChildren",
		});
		expect(errors(next)).toEqual([]);
	});

	describe("selectionRun", () => {
		const run = (value: ManipulationNode[], ids: string[]) =>
			selectionRun(readReferenceTree(value), new Set(ids));

		it("orders a contiguous selection in reading order, also past a parent's end", () => {
			expect(run(title(), ["a2", "a1y"])).toEqual(["a1y", "a2"]);
			expect(run(title(), ["a1", "a2", "a3"])).toEqual(["a1", "a2", "a3"]);
		});

		it("skips nodes already left out", () => {
			expect(run(title({ a1y: { intent: "exclude" } }), ["a1x", "a2"])).toEqual(
				["a1x", "a2"],
			);
		});

		it("refuses a visible node between, a node with its child, a law, or nothing", () => {
			expect(run(title(), ["a1x", "a2"])).toBeNull();
			expect(run(title(), ["a1", "a1x"])).toBeNull();
			expect(run(title(), ["a3", "b1"])).toBeNull();
			expect(run(title(), ["a", "b"])).toBeNull();
			expect(run(title(), [])).toBeNull();
		});
	});

	describe("replacementOf", () => {
		it("reads a replace back as the run it stands for, from any member", () => {
			const value = withReplacement(title(), {
				ids: ["a2", "a3"],
				with: { id: "na" },
				mode: "itemWithChildren",
			});
			const rows = readReferenceTree(value);
			const draft = {
				ids: ["a2", "a3"],
				with: { id: "na" },
				mode: "itemWithChildren",
			};
			expect(replacementOf(rows, "a2")).toEqual(draft);
			expect(replacementOf(rows, "a3")).toEqual(draft);
			expect(replacementOf(rows, "a1")).toBeNull();
		});
	});

	describe("extending and shrinking", () => {
		const rows = readReferenceTree(title());

		it("extends by the neighbouring row, also past a parent's end", () => {
			expect(extendRun(rows, ["a1y"], "below")).toEqual(["a1y", "a2"]);
			// The row above a2 is a1y, the last of a1's branch.
			expect(extendRun(rows, ["a2"], "above")).toEqual(["a1y", "a2"]);
			// Below a1 comes a2: a1's own branch goes with it.
			expect(extendRun(rows, ["a1"], "below")).toEqual(["a1", "a2"]);
			expect(extendRun(rows, ["a2", "a3"], "above")).toEqual([
				"a1y",
				"a2",
				"a3",
			]);
		});

		it("never takes in an ancestor, a law, a manipulated node or one with values", () => {
			expect(extendRun(rows, ["a1"], "above")).toBeNull();
			expect(extendRun(rows, ["a3"], "below")).toBeNull();
			expect(extendRun(rows, ["b2"], "below")).toBeNull();
			const annotated = title({
				a3: { intent: "annotate", values: { t: "x" } },
			});
			expect(
				extendRun(readReferenceTree(annotated), ["a2"], "below"),
			).toBeNull();
			const valued = title({ a3: { values: { page: 1 } } });
			expect(extendRun(readReferenceTree(valued), ["a2"], "below")).toBeNull();
		});

		it("never takes in a node inside a left-out branch", () => {
			const value = title({
				a1: { intent: "exclude", mode: "itemWithChildren" },
			});
			const left = readReferenceTree(value);
			expect(extendRun(left, ["a2"], "above")).toBeNull();
			expect(selectionRun(left, new Set(["a1y", "a2"]))).toBeNull();
			const states = manipulationRowStates(left);
			expect(
				left
					.filter((row, index) => replaceable(row, states[index].dimmed))
					.map((row) => row.reference._id),
			).toEqual(["a2", "a3", "b1", "b2"]);
		});

		it("steps over nodes already left out, on either side", () => {
			const left = readReferenceTree(
				title({ a2: { intent: "exclude", mode: "itemOnly" } }),
			);
			expect(extendRun(left, ["a1"], "below")).toEqual(["a1", "a3"]);
			// Above a3, past the left-out a2, comes a1y, the last of a1's branch.
			expect(extendRun(left, ["a3"], "above")).toEqual(["a1y", "a3"]);
			// Below a1x, past a left-out a1y and a2, past a1's end, comes a3.
			const two = readReferenceTree(
				title({ a1y: { intent: "exclude" }, a2: { intent: "exclude" } }),
			);
			expect(extendRun(two, ["a1x"], "below")).toEqual(["a1x", "a3"]);
			// Above a2, past the left-out branch of a1, comes the law: refused.
			const branch = readReferenceTree(
				title({ a1: { intent: "exclude", mode: "itemWithChildren" } }),
			);
			expect(extendRun(branch, ["a2"], "above")).toBeNull();
			expect(extendRun(branch, ["a2"], "aboveBranch")).toBeNull();
		});

		it("steps over its own parent where that parent is left out by itself", () => {
			// a2 left out itemOnly: its child a2x prints in its place, beside
			// a1, so growing a2x upwards passes a2 the way the print does.
			const value = title({
				a2: { intent: "exclude", mode: "itemOnly", children: [n("a2x")] },
			});
			const tree = readReferenceTree(value);
			expect(extendRun(tree, ["a2x"], "above")).toEqual(["a1y", "a2x"]);
			expect(extendRun(tree, ["a2x"], "aboveBranch")).toEqual(["a1", "a2x"]);
			const saved = withReplacement(value, {
				ids: ["a1", "a2x"],
				with: { id: "na" },
				mode: "itemWithChildren",
			});
			expect(errors(saved)).toEqual([]);
		});

		it("takes the sibling above with its whole branch", () => {
			expect(extendRun(rows, ["a2"], "aboveBranch")).toEqual(["a1", "a2"]);
			expect(extendRun(rows, ["a2", "a3"], "aboveBranch")).toEqual([
				"a1",
				"a2",
				"a3",
			]);
			const left = readReferenceTree(title({ a2: { intent: "exclude" } }));
			expect(extendRun(left, ["a3"], "aboveBranch")).toEqual(["a1", "a3"]);
			const next = withReplacement(title(), {
				ids: ["a1", "a2"],
				with: { id: "na" },
				mode: "itemWithChildren",
			});
			expect(errors(next)).toEqual([]);
		});

		it("refuses a branch above that is no sibling's, or one it may not take", () => {
			// a1x has no sibling above, only its parent.
			expect(extendRun(rows, ["a1x"], "aboveBranch")).toBeNull();
			// The row above a1y is a leaf: no branch beyond what "above" takes.
			expect(extendRun(rows, ["a1y"], "aboveBranch")).toBeNull();
			expect(extendRun(rows, ["a3"], "aboveBranch")).toBeNull();
			expect(extendRun(rows, ["b1"], "aboveBranch")).toBeNull();
			const annotated = readReferenceTree(
				title({ a1: { intent: "annotate", values: { t: "x" } } }),
			);
			expect(extendRun(annotated, ["a2"], "aboveBranch")).toBeNull();
			// A visible node is never stepped over.
			expect(extendRun(rows, ["a1x"], "below")).toEqual(["a1x", "a1y"]);
			expect(extendRun(rows, ["a3"], "above")).toEqual(["a2", "a3"]);
			const blocked = readReferenceTree(
				title({ a2: { intent: "annotate", values: { t: "x" } } }),
			);
			expect(extendRun(blocked, ["a3"], "above")).toBeNull();
			expect(extendRun(blocked, ["a3"], "aboveBranch")).toBeNull();
			expect(extendRun(blocked, ["a1y"], "below")).toBeNull();
		});

		it("reads an edited replacement's own nodes as they come back when it is saved", () => {
			const before = withReplacement(title(), {
				ids: ["a1y", "a2", "a3"],
				with: { id: "na" },
				mode: "itemWithChildren",
			});
			const stored = readReferenceTree(before);
			const previous = ["a1y", "a2", "a3"];
			// Shrunk to a2, its old first node a1y returns as an include: the
			// next above is a1y again, never a1x past it.
			expect(extendRun(stored, ["a2"], "above", previous)).toEqual([
				"a1y",
				"a2",
			]);
			expect(extendRun(stored, ["a2"], "below", previous)).toEqual([
				"a2",
				"a3",
			]);
			expect(extendRun(stored, ["a2"], "aboveBranch", previous)).toEqual([
				"a1",
				"a2",
			]);
			const grown = withReplacement(
				before,
				{ ids: ["a1", "a2"], with: { id: "na" }, mode: "itemWithChildren" },
				previous,
			);
			expect(errors(grown)).toEqual([]);
		});

		it("offers only runs the covers rule accepts", () => {
			const variants: Record<string, Partial<ManipulationNode>>[] = [
				{},
				{ a2: { intent: "exclude" } },
				{ a2: { intent: "exclude", mode: "itemOnly" } },
				{ a1: { intent: "exclude", mode: "itemOnly" } },
				{ a1: { intent: "exclude", mode: "childrenOnly" } },
				{ a1y: { intent: "exclude" }, a3: { intent: "exclude" } },
				{ a1: { intent: "exclude" }, b1: { intent: "exclude" } },
				{ a2: { intent: "replace", mode: "itemOnly", with: { id: "x" } } },
				{ a1x: { intent: "exclude" }, a1y: { intent: "exclude" } },
				{ a2: { intent: "exclude", mode: "itemOnly", children: [n("a2x")] } },
			];
			const sides = ["above", "below", "aboveBranch"] as const;
			const saved = (value: ManipulationNode[], ids: string[]) =>
				withReplacement(value, {
					ids,
					with: { id: "na" },
					mode: "itemWithChildren",
				});
			let offered = 0;
			for (const edit of variants) {
				const value = title(edit);
				expect(errors(value)).toEqual([]);
				const tree = readReferenceTree(value);
				const states = manipulationRowStates(tree);
				const starts = tree
					.filter((row, index) => replaceable(row, states[index].dimmed))
					.map((row) => [row.reference._id]);
				for (const start of starts) {
					for (const side of sides) {
						const ids = extendRun(tree, start, side);
						if (!ids) continue;
						offered++;
						const label = `${JSON.stringify(edit)} ${start} ${side}`;
						expect(errors(saved(value, ids)), label).toEqual([]);
						// Grown once more, from the run as it stands.
						for (const again of sides) {
							const more = extendRun(tree, ids, again);
							if (!more) continue;
							expect(errors(saved(value, more)), label).toEqual([]);
						}
					}
				}
			}
			expect(offered).toBeGreaterThan(20);
		});

		it("shrinks by the first or last node, never to nothing", () => {
			expect(shrinkRun(["a2", "a3", "b2"], "above")).toEqual(["a3", "b2"]);
			expect(shrinkRun(["a2", "a3", "b2"], "below")).toEqual(["a2", "a3"]);
			expect(shrinkRun(["a2"], "below")).toBeNull();
		});

		it("saves an edit: the old run's nodes left behind come back as include", () => {
			const before = withReplacement(title(), {
				ids: ["a1y", "a2", "a3"],
				with: { id: "na" },
				mode: "itemWithChildren",
			});
			expect(errors(before)).toEqual([]);
			const shrunk = withReplacement(
				before,
				{
					ids: ["a2"],
					with: { id: "other", pin: "o1" },
					mode: "itemWithChildren",
				},
				["a1y", "a2", "a3"],
			);
			expect(nodeOf(shrunk, "a1y")).toEqual({
				_id: "a1y",
				id: "c-a1y",
				origin: "toc",
				intent: "include",
			});
			expect(nodeOf(shrunk, "a2")).toMatchObject({
				intent: "replace",
				with: { id: "other", pin: "o1" },
			});
			expect(nodeOf(shrunk, "a2")).not.toHaveProperty("covers");
			expect(nodeOf(shrunk, "a3").intent).toBe("include");
			expect(errors(shrunk)).toEqual([]);

			const grown = withReplacement(
				before,
				{
					ids: ["a1x", "a1y", "a2", "a3"],
					with: { id: "na" },
					mode: "itemWithChildren",
				},
				["a1y", "a2", "a3"],
			);
			expect(nodeOf(grown, "a1x")).toMatchObject({
				intent: "replace",
				covers: ["a1y", "a2", "a3"],
			});
			expect(nodeOf(grown, "a1y")).not.toHaveProperty("with");
			expect(nodeOf(grown, "a1y")).not.toHaveProperty("covers");
			expect(nodeOf(grown, "a1y")).toMatchObject({ intent: "exclude" });
			expect(errors(grown)).toEqual([]);
		});
	});

	it("undoes a replacement: every node of the run back to include", () => {
		const before = withReplacement(title({ a2: { values: { page: 1 } } }), {
			ids: ["a2", "a3"],
			with: { id: "na" },
			mode: "itemWithChildren",
		});
		const next = withoutReplacement(before, ["a2", "a3"]);
		expect(nodeOf(next, "a2")).toEqual({
			_id: "a2",
			id: "c-a2",
			origin: "toc",
			intent: "include",
		});
		expect(nodeOf(next, "a3").intent).toBe("include");
		expect(errors(next)).toEqual([]);
	});

	it("names the Contents a replacement stands for, in reading order", () => {
		const rows = readReferenceTree(title({ a3: { pin: "a3-r2" } }));
		expect(replacedContents(rows, ["a2", "a3"])).toEqual([
			{ id: "c-a2" },
			{ id: "c-a3", pin: "a3-r2" },
		]);
	});
});

describe("annotating", () => {
	const field = {
		field_type: "manipulation_tree",
		config: { name: "T", api_accessor: "t", required: false, instructions: "" },
		settings: {
			annotation_spec: [
				{
					field_type: "text",
					config: {
						name: "Redaktioneller Titel",
						api_accessor: "redtitel",
						required: false,
						instructions: "",
					},
					settings: {},
					children: null,
					system: false,
				},
			],
		},
		children: null,
		system: false,
	} as unknown as Field;
	const plugins = [...builtInFieldTypes, ...publishingFieldTypes];
	const tree = (child: Partial<ManipulationNode> = {}): ManipulationNode[] => [
		{
			_id: "r",
			id: "law",
			intent: "include",
			children: [{ _id: "c", id: "para", intent: "include", ...child }],
		},
	];
	const check = (value: unknown) =>
		validateValue([field], { t: value }, plugins);

	it("sets annotate with the values saved", () => {
		const next = withAnnotationAt(tree({ origin: "toc" }), [0, 0], {
			redtitel: "Vorwort",
		}) as ManipulationNode[];
		expect(next[0].children?.[0]).toEqual({
			_id: "c",
			id: "para",
			origin: "toc",
			intent: "annotate",
			values: { redtitel: "Vorwort" },
		});
		expect(check(next)).toEqual([]);
	});

	it("drops the Unset values it is saved with", () => {
		const next = withAnnotationAt(tree(), [0, 0], {
			redtitel: "Vorwort",
			kolumne: "",
		}) as ManipulationNode[];
		expect(next[0].children?.[0].values).toEqual({ redtitel: "Vorwort" });
	});

	it("sets an annotated node back to include when every value is cleared", () => {
		const next = withAnnotationAt(
			tree({ intent: "annotate", values: { redtitel: "Vorwort" } }),
			[0, 0],
			{ redtitel: "" },
		) as ManipulationNode[];
		expect(next[0].children?.[0]).toEqual({
			_id: "c",
			id: "para",
			intent: "include",
		});
		expect(check(next)).toEqual([]);
	});

	it("leaves an include as it is when saved without values", () => {
		const before = tree();
		expect(withAnnotationAt(before, [0, 0], {})).toEqual(before);
	});

	it("is offered below the top level on a kept node only", () => {
		const rows = readReferenceTree([
			...tree(),
			{
				_id: "r2",
				id: "law2",
				intent: "include",
				children: [
					{ _id: "a", id: "x", intent: "annotate", values: { redtitel: "T" } },
					{ _id: "e", id: "y", intent: "exclude" },
					{ _id: "o", id: "z", intent: "exclude", mode: "childrenOnly" },
				],
			},
		]);
		expect(rows.map((row) => annotatable(row))).toEqual([
			false,
			true,
			false,
			true,
			false,
			false,
		]);
	});

	it("edits Reference Spec values on a top-level node that acts as an include", () => {
		const rows = readReferenceTree(tree());
		expect(rows.map((row) => referenceValuesEditable(row))).toEqual([
			true,
			false,
		]);
	});
});

describe("outdated Pins", () => {
	const tree: ManipulationNode[] = [
		{
			_id: "a",
			id: "law",
			intent: "include",
			pin: "law-r1",
			children: [
				{ _id: "b", id: "para", intent: "include", pin: "para-r1" },
				{ _id: "c", id: "gap", intent: "include" },
				{
					_id: "d",
					id: "para",
					intent: "exclude",
					mode: "itemOnly",
					pin: "para-r1",
				},
			],
		},
		{ _id: "e", id: "para", intent: "include", pin: "para-r2" },
	];

	it("asks about each distinct Content and Pin once, never a Gap", () => {
		expect(pinnedContents(readReferenceTree(tree))).toEqual([
			{ id: "law", pin: "law-r1" },
			{ id: "para", pin: "para-r1" },
			{ id: "para", pin: "para-r2" },
		]);
	});

	it("tells an outdated node by its Content and Pin, never a Gap", () => {
		const outdated = new Map([[outdatedPinKey("para", "para-r1"), "para-r3"]]);
		expect(isOutdatedPin(outdated, { id: "para", pin: "para-r1" })).toBe(true);
		expect(isOutdatedPin(outdated, { id: "para", pin: "para-r2" })).toBe(false);
		expect(isOutdatedPin(outdated, { id: "para" })).toBe(false);
		expect(isOutdatedPin(null, { id: "para", pin: "para-r1" })).toBe(false);
	});

	it("keys a Content and Pin so no two pairs collide", () => {
		expect(outdatedPinKey("a", "b:c")).not.toBe(outdatedPinKey("a:b", "c"));
	});

	it("raises every node holding an outdated pair, and only those", () => {
		const raised = withPinsRaised(
			tree,
			new Map([[outdatedPinKey("para", "para-r1"), "para-r3"]]),
		);
		expect(raised).toEqual([
			{
				...tree[0],
				children: [
					{ ...tree[0].children?.[0], pin: "para-r3" },
					tree[0].children?.[1],
					{ ...tree[0].children?.[2], pin: "para-r3" },
				],
			},
			tree[1],
		]);
	});

	it("marks an outdated node after its other marks", () => {
		expect(
			manipulationMarks({ intent: "include", pin: "r" }, labels, {
				outdated: true,
			}),
		).toEqual([{ kind: "outdated", label: labels.outdated }]);
	});
});

describe("counters and filter", () => {
	const tree: ManipulationNode[] = [
		{
			_id: "a",
			id: "law",
			intent: "include",
			pin: "law-r1",
			children: [
				{
					_id: "b",
					id: "sec",
					intent: "exclude",
					pin: "sec-r1",
					children: [{ _id: "c", id: "para", intent: "include", pin: "p" }],
				},
				{
					_id: "d",
					id: "para",
					intent: "replace",
					pin: "para-r1",
					with: { id: "na", pin: "na-r1" },
					covers: ["e"],
				},
				{
					_id: "e",
					id: "para",
					intent: "exclude",
					mode: "itemWithChildren",
					pin: "para-r2",
				},
				{
					_id: "f",
					id: "sec",
					intent: "include",
					pin: "sec-r1",
					children: [
						{
							_id: "g",
							id: "para",
							intent: "annotate",
							pin: "p",
							values: { title: "T" },
						},
						{ _id: "h", id: "gap", intent: "include" },
					],
				},
			],
		},
		{ _id: "i", id: "other", intent: "include", pin: "old" },
	];
	const outdated = new Map([[outdatedPinKey("other", "old"), "new"]]);

	it("counts each kind as the rows mark it", () => {
		expect(manipulationCounts(readReferenceTree(tree), outdated)).toEqual({
			exclude: 2,
			replace: 1,
			annotate: 1,
			gap: 1,
			outdated: 1,
		});
		expect(MANIPULATION_COUNTERS).toEqual([
			"exclude",
			"replace",
			"annotate",
			"gap",
			"outdated",
		]);
	});

	it("counts no outdated node without outdatedPins", () => {
		expect(manipulationCounts(readReferenceTree(tree), null).outdated).toBe(0);
	});

	it("counts a node by its own mark, never by an ancestor's", () => {
		const rows = readReferenceTree(tree);
		// Below a left-out section, greyed but not itself left out.
		const para = rows.find((row) => row.reference._id === "c");
		expect(para && countedBy("exclude", para.reference, null)).toBe(false);
		expect(countedBy("gap", { id: "x", pin: "" }, null)).toBe(true);
	});

	it("keeps the counted rows and their ancestors, in tree order", () => {
		const rows = readReferenceTree(tree);
		const ids = (kept: typeof rows) => kept.map((row) => row.reference._id);
		const keep = (counter: (typeof MANIPULATION_COUNTERS)[number]) =>
			filteredManipulationRows(rows, (row) =>
				countedBy(counter, row.reference, outdated),
			);
		expect(ids(keep("exclude"))).toEqual(["a", "b", "e"]);
		expect(ids(keep("annotate"))).toEqual(["a", "f", "g"]);
		expect(ids(keep("gap"))).toEqual(["a", "f", "h"]);
		expect(ids(keep("outdated"))).toEqual(["i"]);
	});

	it("keeps each row's key and path, and measures its branch in what is kept", () => {
		const rows = readReferenceTree(tree);
		const kept = filteredManipulationRows(
			rows,
			(row) => row.reference._id === "b",
		);
		expect(kept.map((row) => [row.key, row.height])).toEqual([
			["0", 1],
			// The section's paragraph is not kept: nothing left to fold.
			["0.0", 0],
		]);
		expect(kept[1].path).toEqual([0, 0]);
	});

	it("keeps nothing when nothing is counted", () => {
		expect(
			filteredManipulationRows(readReferenceTree(tree), () => false),
		).toEqual([]);
	});
});

describe("replacementContentId", () => {
	it("reads a replace node's `with` Content, and nothing on any other node", () => {
		expect(
			replacementContentId({
				id: "a",
				intent: "replace",
				with: { id: "b", pin: "b-r1" },
			}),
		).toBe("b");
		expect(replacementContentId({ id: "a", intent: "include" })).toBe(
			undefined,
		);
		expect(
			replacementContentId({ id: "a", intent: "exclude", with: { id: "b" } }),
		).toBe(undefined);
		expect(replacementContentId({ id: "a", intent: "replace" })).toBe(
			undefined,
		);
		expect(
			replacementContentId({ id: "a", intent: "replace", with: "b" }),
		).toBe(undefined);
	});
});

describe("leaving out beside a replacement's run (#518)", () => {
	const spec = [
		{
			field_type: "manipulation_tree",
			config: {
				name: "Composition",
				api_accessor: "title",
				required: false,
				instructions: "",
			},
			settings: { blueprints: [{ blueprint: "law" }] },
			children: null,
			system: false,
		},
	] as Field[];
	const plugins = [...builtInFieldTypes, ...publishingFieldTypes];
	const errors = (value: unknown) =>
		validateValue(spec, { title: value }, plugins);

	// `a` replaces itself and `c`; `b` lies between them, left out but not
	// covered, and so does `p`'s branch, whose `x` its `itemWithChildren`
	// hides. `d` comes after the run, `e`'s branch before it.
	function tree(): ManipulationNode[] {
		return [
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{
						_id: "e",
						id: "e",
						intent: "exclude",
						mode: "itemOnly",
						children: [{ _id: "e1", id: "e1", intent: "include" }],
					},
					{
						_id: "a",
						id: "a",
						intent: "replace",
						with: { id: "na" },
						covers: ["c"],
					},
					{
						_id: "b",
						id: "b",
						intent: "exclude",
						mode: "itemWithChildren",
						children: [{ _id: "b1", id: "b1", intent: "include" }],
					},
					{
						_id: "p",
						id: "p",
						intent: "exclude",
						children: [{ _id: "x", id: "x", intent: "include" }],
					},
					{ _id: "c", id: "c", intent: "exclude", mode: "itemWithChildren" },
					{
						_id: "d",
						id: "d",
						intent: "exclude",
						mode: "itemOnly",
						children: [{ _id: "d1", id: "d1", intent: "include" }],
					},
				],
			},
		];
	}

	function optionsOf(value: unknown[], id: string) {
		const row = readReferenceTree(value).find(
			(each) => each.reference._id === id,
		);
		if (!row) throw new Error(id);
		return leaveOutOptions(row, coversGuard(value));
	}

	it("starts from a value the validator takes", () => {
		expect(errors(tree())).toEqual([]);
	});

	it("offers no mode switch and no bring-back on an uncovered exclude inside the run", () => {
		expect(optionsOf(tree(), "b")).toEqual({ modes: [], bringBack: false });
	});

	it("offers on a node above the run's stretch only what keeps it hidden", () => {
		// Its own place is before `a`, so `childrenOnly` showing it is fine;
		// any option showing `x` is not.
		const value: ManipulationNode[] = [
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{
						_id: "p",
						id: "p",
						intent: "exclude",
						children: [
							{
								_id: "a",
								id: "a",
								intent: "replace",
								with: { id: "na" },
								covers: ["c"],
							},
							{ _id: "x", id: "x", intent: "include" },
							{ _id: "c", id: "c", intent: "exclude" },
						],
					},
				],
			},
		];
		expect(errors(value)).toEqual([]);
		expect(optionsOf(value, "p")).toEqual({
			modes: ["childrenOnly"],
			bringBack: false,
		});
	});

	it("offers nothing that would make a failing run claim a node another run covers", () => {
		// `a1`'s run fails, `x` showing inside it; `b`'s holds. Leaving `x`
		// out would make `a1`'s hold and take `c` from `b`'s.
		const value: ManipulationNode[] = [
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{
						_id: "a1",
						id: "a1",
						intent: "replace",
						with: { id: "na" },
						covers: ["c"],
					},
					{ _id: "x", id: "x", intent: "include" },
					{
						_id: "b",
						id: "b",
						intent: "replace",
						with: { id: "na" },
						covers: ["c"],
					},
					{ _id: "c", id: "c", intent: "exclude" },
				],
			},
		];
		expect(errors(value)).toHaveLength(1);
		expect(errors(withLeftOutAt(value, [[0, 1]], "itemWithChildren"))).toEqual([
			expect.objectContaining({ path: "/title/law/children/b/covers" }),
		]);
		expect(optionsOf(value, "x")).toEqual({ modes: [], bringBack: false });
	});

	it("keeps today's options on nodes outside every run's stretch", () => {
		expect(optionsOf(tree(), "e")).toEqual({
			modes: ["itemWithChildren", "childrenOnly"],
			bringBack: true,
		});
		expect(optionsOf(tree(), "d")).toEqual({
			modes: ["itemWithChildren", "childrenOnly"],
			bringBack: true,
		});
		expect(optionsOf(tree(), "d1")).toEqual({
			modes: ["itemWithChildren"],
			bringBack: false,
		});
		// Hidden by `b`, `b1` stays hidden whatever it is set to.
		expect(optionsOf(tree(), "b1")).toEqual({
			modes: ["itemWithChildren"],
			bringBack: false,
		});
	});

	it("offers only options whose result the validator takes", () => {
		const value = tree();
		const guard = coversGuard(value);
		const rows = readReferenceTree(value);
		const paths = new Map<string, number[]>();
		const walk = (nodes: ManipulationNode[], prefix: number[]) =>
			nodes.forEach((node, index) => {
				paths.set(node._id, [...prefix, index]);
				walk(node.children ?? [], [...prefix, index]);
			});
		walk(value, []);
		let offered = 0;
		for (const row of rows) {
			const path = paths.get(row.reference._id) ?? [];
			const options = leaveOutOptions(row, guard);
			for (const mode of options.modes) {
				offered += 1;
				expect(errors(withLeftOutAt(value, [path], mode))).toEqual([]);
			}
			if (options.bringBack) {
				offered += 1;
				expect(errors(withBroughtBackAt(value, path))).toEqual([]);
			}
		}
		expect(offered).toBeGreaterThan(0);
	});
});

describe("leaving out several nodes at once (#543)", () => {
	// `a1`'s run fails: `x` and `y` show inside its stretch. `b`'s run holds
	// and covers `c`. Leaving out `x` or `y` alone keeps `a1`'s failing, so
	// each is offered; leaving out both makes it hold and take `c` from `b`.
	function value(): ManipulationNode[] {
		return [
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{
						_id: "a1",
						id: "a1",
						intent: "replace",
						with: { id: "na" },
						covers: ["c"],
					},
					{ _id: "x", id: "x", intent: "include" },
					{ _id: "y", id: "y", intent: "include" },
					{
						_id: "b",
						id: "b",
						intent: "replace",
						with: { id: "na" },
						covers: ["c"],
					},
					{ _id: "c", id: "c", intent: "exclude" },
				],
			},
		];
	}

	it("allows each node alone", () => {
		const guard = coversGuard(value());
		expect(guard.keeps("x", "itemWithChildren")).toBe(true);
		expect(guard.keeps("y", "itemWithChildren")).toBe(true);
		expect(guard.keepsLeftOut(["x"], "itemWithChildren")).toBe(true);
		expect(guard.keepsLeftOut(["y"], "itemWithChildren")).toBe(true);
	});

	it("refuses both together, which makes a run claim a node another covers", () => {
		const before = value();
		expect(
			coversGuard(before).keepsLeftOut(["x", "y"], "itemWithChildren"),
		).toBe(false);
		// What it refuses is what the validator would refuse.
		expect(
			coversFailures(
				withLeftOutAt(
					before,
					[
						[0, 1],
						[0, 2],
					],
					"itemWithChildren",
				),
			),
		).toEqual([[0, "children", 3, "covers"]]);
	});

	it("allows several nodes that leave a failing run failing", () => {
		const tree = value();
		tree[0].children?.splice(3, 0, { _id: "z", id: "z", intent: "include" });
		expect(coversGuard(tree).keepsLeftOut(["x", "y"], "itemWithChildren")).toBe(
			true,
		);
	});

	it("allows several nodes that touch no run", () => {
		const tree: ManipulationNode[] = [
			{
				_id: "law",
				id: "law",
				intent: "include",
				children: [
					{ _id: "x", id: "x", intent: "include" },
					{ _id: "y", id: "y", intent: "include" },
				],
			},
		];
		expect(coversGuard(tree).keepsLeftOut(["x", "y"], "itemOnly")).toBe(true);
	});
});
