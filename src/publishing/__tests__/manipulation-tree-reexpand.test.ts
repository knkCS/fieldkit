// src/publishing/__tests__/manipulation-tree-reexpand.test.ts
/**
 * Re-Expansion (ADR-0033) as data: a stored tree and a fresh table of
 * contents in, the tree and its diff out — one case per rule.
 */
import { describe, expect, it } from "vitest";
import type { TocNode } from "../../renderer/adapters";
import { builtInFieldTypes } from "../../schema/field-types";
import type { Field } from "../../schema/types";
import { validateValue } from "../../schema/validate-value";
import { publishingFieldTypes } from "..";
import type { ManipulationNode } from "../field-types/manipulation-tree";
import {
	mergeReexpansionDiffs,
	reexpandAll,
	reexpandManipulationTree,
	reexpansionChangesNothing,
} from "../field-types/manipulation-tree-reexpand";
import { asPrinted } from "../fields/manipulation-tree-model";

type N = ManipulationNode;

/** A toc node: `_id` `n-<id>`, `origin: toc`, pinned `<id>-r1`. */
function t(id: string, extra: Partial<N> = {}, children?: N[]): N {
	const node: N = {
		_id: `n-${id}`,
		id,
		intent: "include",
		origin: "toc",
		pin: `${id}-r1`,
		...extra,
	};
	if (children) node.children = children;
	return node;
}

function law(children: N[], extra: Partial<N> = {}): N {
	return {
		_id: "n-law",
		id: "law",
		intent: "include",
		pin: "law-r1",
		children,
		...extra,
	};
}

/** A table of contents node, pinned `<id>-r1` unless given. */
function c(id: string, children: TocNode[] = [], pin?: string | null): TocNode {
	const node: TocNode = { id, children };
	if (pin !== null) node.pin = pin ?? `${id}-r1`;
	return node;
}

function toc(children: TocNode[], pin = "law-r1"): TocNode {
	return { id: "law", pin, children };
}

function counter() {
	let n = 0;
	return () => `new-${++n}`;
}

function run(value: N[], next: TocNode, rootId = "n-law") {
	const result = reexpandManipulationTree(value, rootId, next, counter());
	if (!result) throw new Error("no result");
	return result;
}

/** A tree as `id` paths, indented by depth — what a reader compares. */
function shape(nodes: readonly N[], depth = 0): string[] {
	return nodes.flatMap((node) => [
		`${"  ".repeat(depth)}${node.id}`,
		...shape(node.children ?? [], depth + 1),
	]);
}

function find(nodes: readonly N[], id: string): N | undefined {
	for (const node of nodes) {
		if (node._id === id) return node;
		const below = find(node.children ?? [], id);
		if (below) return below;
	}
	return undefined;
}

const field = {
	field_type: "manipulation_tree",
	config: {
		name: "Composition",
		api_accessor: "title",
		required: false,
		instructions: "",
	},
	settings: {},
	children: null,
	system: false,
} as Field;
const plugins = [...builtInFieldTypes, ...publishingFieldTypes];

function valid(value: N[]) {
	expect(validateValue([field], { title: value }, plugins)).toEqual([]);
}

describe("reexpandManipulationTree", () => {
	it("answers null for an _id that is no top-level node", () => {
		expect(
			reexpandManipulationTree([law([t("a")])], "n-a", toc([])),
		).toBeNull();
	});

	it("changes nothing when the table of contents is the same", () => {
		const before = [law([t("a", {}, [t("b")]), t("c")])];
		const { value, diff } = run(before, toc([c("a", [c("b")]), c("c")]));
		expect(value).toEqual(before);
		expect(reexpansionChangesNothing(diff)).toBe(true);
	});

	it("keeps a matched node's _id, Intent, mode, values, covers and moved, and takes the new Pin", () => {
		const before = [
			law([
				t("a", {
					intent: "replace",
					mode: "itemWithChildren",
					with: { id: "na", pin: "na-r1" },
					covers: ["n-b"],
				}),
				t("b", { intent: "exclude", mode: "itemWithChildren" }),
				t("d", { intent: "annotate", values: { title: "Redtitel" } }),
				t("e", { intent: "exclude", mode: "childrenOnly", values: { x: 1 } }),
			]),
		];
		const { value, diff } = run(
			before,
			toc([c("a", [], "a-r2"), c("b"), c("d", [], "d-r2"), c("e")], "law-r2"),
		);
		expect(value[0]).toMatchObject({ _id: "n-law", pin: "law-r2" });
		expect(value[0].children).toEqual([
			{ ...before[0].children?.[0], pin: "a-r2" },
			before[0].children?.[1],
			{ ...before[0].children?.[2], pin: "d-r2" },
			before[0].children?.[3],
		]);
		expect(diff.repinned).toEqual([
			{ _id: "n-law", id: "law", from: "law-r1", to: "law-r2" },
			{ _id: "n-a", id: "a", from: "a-r1", to: "a-r2" },
			{ _id: "n-d", id: "d", from: "d-r1", to: "d-r2" },
		]);
		valid(value);
	});

	it("makes a node a Gap when the host returns no Pin, and reports it re-pinned", () => {
		const { value, diff } = run([law([t("a")])], toc([c("a", [], null)]));
		expect(value[0].children?.[0]).not.toHaveProperty("pin");
		expect(diff.repinned).toEqual([{ _id: "n-a", id: "a", from: "a-r1" }]);
	});

	it("adds new nodes as include, origin toc, with the host's Pin", () => {
		const { value, diff } = run(
			[law([t("a")])],
			toc([c("a", [c("a1")]), c("b", [], null)]),
		);
		expect(shape(value)).toEqual(["law", "  a", "    a1", "  b"]);
		expect(find(value, "new-1")).toEqual({
			_id: "new-1",
			id: "a1",
			intent: "include",
			origin: "toc",
			pin: "a1-r1",
		});
		expect(find(value, "new-2")).toEqual({
			_id: "new-2",
			id: "b",
			intent: "include",
			origin: "toc",
		});
		expect(diff.added).toEqual([
			{ _id: "new-1", id: "a1" },
			{ _id: "new-2", id: "b" },
		]);
	});

	it("matches by Content id and occurrence within the law", () => {
		// The same Content twice: the second stays the second, its Intent
		// with it, though a new first occurrence arrives before both.
		const before = [
			law([
				t("x", { _id: "x-1" }),
				t("x", { _id: "x-2", intent: "exclude", mode: "itemWithChildren" }),
			]),
		];
		const { value, diff } = run(before, toc([c("x"), c("x"), c("x")]));
		expect(value[0].children?.map((n) => [n._id, n.intent])).toEqual([
			["x-1", "include"],
			["x-2", "exclude"],
			["new-1", "include"],
		]);
		expect(diff.added).toEqual([{ _id: "new-1", id: "x" }]);
	});

	it("removes vanished nodes and reports the manipulations they held as lost", () => {
		const before = [
			law([
				t("a"),
				t("b", { intent: "annotate", values: { title: "T" } }),
				t("c", {}, [t("c1", { intent: "exclude", mode: "itemOnly" })]),
			]),
		];
		const { value, diff } = run(before, toc([c("a")]));
		expect(shape(value)).toEqual(["law", "  a"]);
		expect(diff.removed).toEqual([
			{ _id: "n-b", id: "b" },
			{ _id: "n-c", id: "c" },
			{ _id: "n-c1", id: "c1" },
		]);
		expect(diff.lost).toEqual([
			{ _id: "n-b", id: "b", intent: "annotate", reason: "removed" },
			{ _id: "n-c1", id: "c1", intent: "exclude", reason: "removed" },
		]);
	});

	it("takes a vanished node out of every covers", () => {
		const before = [
			law([
				t("a", {
					intent: "replace",
					with: { id: "na" },
					covers: ["n-b", "n-c"],
				}),
				t("b", { intent: "exclude", mode: "itemWithChildren" }),
				t("c", { intent: "exclude", mode: "itemWithChildren" }),
			]),
		];
		const { value } = run(before, toc([c("a"), c("c")]));
		expect(value[0].children?.[0].covers).toEqual(["n-c"]);
		valid(value);
	});

	it("drops covers when every covered node vanished", () => {
		const before = [
			law([
				t("a", { intent: "replace", with: { id: "na" }, covers: ["n-b"] }),
				t("b", { intent: "exclude", mode: "itemWithChildren" }),
			]),
		];
		const { value } = run(before, toc([c("a")]));
		expect(value[0].children?.[0]).not.toHaveProperty("covers");
		valid(value);
	});

	it("reports the nodes a vanished replacement covered as uncovered", () => {
		const before = [
			law([
				t("a", { intent: "replace", with: { id: "na" }, covers: ["n-b"] }),
				t("b", { intent: "exclude", mode: "itemWithChildren" }),
			]),
		];
		const { value, diff } = run(before, toc([c("b")]));
		expect(value[0].children).toEqual([before[0].children?.[1]]);
		expect(diff.lost).toEqual([
			{ _id: "n-a", id: "a", intent: "replace", reason: "removed" },
			{ _id: "n-b", id: "b", intent: "exclude", reason: "uncovered" },
		]);
		valid(value);
	});

	it("cuts a run a new visible node interrupts, reporting the rest uncovered", () => {
		const before = [
			law([
				t("a", {
					intent: "replace",
					with: { id: "na" },
					covers: ["n-b", "n-c"],
				}),
				t("b", { intent: "exclude", mode: "itemWithChildren" }),
				t("c", { intent: "exclude", mode: "itemWithChildren" }),
			]),
		];
		const { value, diff } = run(
			before,
			toc([c("a"), c("b"), c("new"), c("c")]),
		);
		expect(value[0].children?.[0].covers).toEqual(["n-b"]);
		expect(value[0].children?.[3]).toMatchObject({
			_id: "n-c",
			intent: "exclude",
		});
		expect(diff.lost).toEqual([
			{ _id: "n-c", id: "c", intent: "exclude", reason: "uncovered" },
		]);
		valid(value);
	});

	it("reports nodes the table of contents moves, and only those", () => {
		const before = [law([t("a", {}, [t("a1")]), t("b"), t("c"), t("d")])];
		const { value, diff } = run(
			before,
			// a1 goes under b; d moves to the front.
			toc([c("d"), c("a"), c("b", [c("a1")]), c("c")]),
		);
		expect(shape(value)).toEqual(["law", "  d", "  a", "  b", "    a1", "  c"]);
		expect(diff.moved).toEqual([
			{ _id: "n-a1", id: "a1" },
			{ _id: "n-d", id: "d" },
		]);
	});

	it("keeps a moved node at its parent and position, though its table of contents puts it elsewhere", () => {
		const before = [
			law([t("a", {}, [t("b1", { moved: true })]), t("b", {}, [t("b2")])]),
		];
		const { value, diff } = run(
			before,
			toc([c("a", [], "a-r2"), c("b", [c("b1", [], "b1-r2"), c("b2")])]),
		);
		expect(shape(value)).toEqual(["law", "  a", "    b1", "  b", "    b2"]);
		expect(find(value, "n-b1")).toMatchObject({ moved: true, pin: "b1-r2" });
		expect(diff.moved).toEqual([]);
		expect(diff.repinned.map((r) => r.id)).toEqual(["a", "b1"]);
	});

	it("keeps a moved node after the sibling before it", () => {
		const before = [
			law([t("a", {}, [t("a1"), t("x", { moved: true }), t("a2")])]),
		];
		const { value } = run(
			before,
			toc([c("a", [c("a1"), c("a0"), c("a2")]), c("x")]),
		);
		expect(shape(value)).toEqual([
			"law",
			"  a",
			"    a1",
			"    x",
			"    a0",
			"    a2",
		]);
	});

	it("puts a moved node at the end of its law when its parent is gone", () => {
		const before = [law([t("a", {}, [t("x", { moved: true })]), t("b")])];
		const { value, diff } = run(before, toc([c("b"), c("x")]));
		expect(shape(value)).toEqual(["law", "  b", "  x"]);
		expect(diff.removed).toEqual([{ _id: "n-a", id: "a" }]);
	});

	it("keeps a node of this law moved under another law where it is", () => {
		const before = [
			law([t("a")]),
			{
				_id: "n-other",
				id: "other",
				intent: "include",
				children: [t("o1"), t("b", { moved: true }, [t("b1")])],
			} as N,
		];
		const { value, diff } = run(
			before,
			toc([c("a"), c("b", [c("b1"), c("b2")], "b-r2")]),
		);
		expect(shape(value)).toEqual([
			"law",
			"  a",
			"other",
			"  o1",
			"  b",
			"    b1",
			"    b2",
		]);
		expect(find(value, "n-b")).toMatchObject({ moved: true, pin: "b-r2" });
		expect(diff.added).toEqual([{ _id: "new-1", id: "b2" }]);
		expect(diff.removed).toEqual([]);
		valid(value);
	});

	it("leaves another law's node, moved into this one, where it is with its branch", () => {
		const foreign = t("o1", { moved: true }, [t("o2")]);
		const before = [law([t("a"), foreign])];
		const { value, diff } = run(before, toc([c("a")]));
		expect(value[0].children).toEqual([t("a"), foreign]);
		// Kept, and shown: the Author sees its Content is not listed.
		expect(diff.unlisted).toEqual([{ _id: "n-o1", id: "o1" }]);
		expect(reexpansionChangesNothing(diff)).toBe(true);
		expect(diff.removed).toEqual([]);
	});

	it("keeps a manual node's own branch: the Content it names, expanded", () => {
		// An inserted Content arrives with its own table of contents
		// (addedNode): origin manual on it, toc below it — not this law's.
		const inserted = t("other", { origin: "manual" }, [
			t("o1", { intent: "exclude", mode: "itemWithChildren" }),
			t("o2"),
		]);
		const before = [law([t("p1"), inserted])];
		const { value, diff } = run(before, toc([c("p1")]));
		expect(value[0].children).toEqual([t("p1"), inserted]);
		expect(reexpansionChangesNothing(diff)).toBe(true);
		valid(value);
	});

	it("claims a moved node of this law inside a manual node's branch", () => {
		const before = [
			law([
				t("p1"),
				t("other", { origin: "manual" }, [t("o1"), t("p2", { moved: true })]),
			]),
		];
		const { value, diff } = run(before, toc([c("p1"), c("p2", [], "p2-r2")]));
		expect(shape(value)).toEqual([
			"law",
			"  p1",
			"  other",
			"    o1",
			"    p2",
		]);
		expect(find(value, "n-p2")).toMatchObject({ moved: true, pin: "p2-r2" });
		expect(diff.added).toEqual([]);
		expect(diff.removed).toEqual([]);
	});

	it("keeps a manual node under its parent while it exists, after the sibling before it", () => {
		const before = [
			law([t("a", {}, [t("a1"), t("m", { origin: "manual", pin: "m-r1" })])]),
		];
		const { value, diff } = run(
			before,
			toc([c("a", [c("a0"), c("a1"), c("a2")])]),
		);
		expect(shape(value)).toEqual([
			"law",
			"  a",
			"    a0",
			"    a1",
			"    m",
			"    a2",
		]);
		expect(find(value, "n-m")).toEqual(
			t("m", { origin: "manual", pin: "m-r1" }),
		);
		expect(diff.removed).toEqual([]);
	});

	it("puts a manual node at the end of its law when its parent is gone", () => {
		const before = [
			law([
				t("a", {}, [
					t("m", { origin: "manual" }, [t("m1", { origin: "manual" })]),
				]),
				t("b"),
			]),
		];
		const { value } = run(before, toc([c("b")]));
		expect(shape(value)).toEqual(["law", "  b", "  m", "    m1"]);
	});

	it.each([
		["childrenOnly"],
		["itemWithChildren"],
	] as const)("leaves a new child under a %s node to its parent's mode, untouched", (mode) => {
		const before = [law([t("a", { intent: "exclude", mode }, [t("a1", {})])])];
		const { value } = run(before, toc([c("a", [c("a1"), c("a2")])]));
		expect(find(value, "new-1")).toEqual({
			_id: "new-1",
			id: "a2",
			intent: "include",
			origin: "toc",
			pin: "a2-r1",
		});
		expect(find(value, "n-a")).toMatchObject({ intent: "exclude", mode });
		// Below its parent, so the parent's mode leaves it out: the Title's
		// asPrinted view drops it with the rest of the parent's children.
		expect(find(value, "n-a")?.children?.map((n) => n._id)).toEqual([
			"n-a1",
			"new-1",
		]);
		expect(shape(asPrinted(value) as N[])).toEqual(
			mode === "childrenOnly" ? ["law", "  a"] : ["law"],
		);
		valid(value);
	});

	it("keeps a law whose table of contents lists nothing a leaf", () => {
		const leaf: N = {
			_id: "n-law",
			id: "law",
			intent: "include",
			pin: "law-r1",
		};
		const { value, diff } = run([leaf], toc([]));
		expect(value).toEqual([leaf]);
		expect(reexpansionChangesNothing(diff)).toBe(true);
	});

	it("leaves the other laws as they are", () => {
		const other = {
			_id: "n-other",
			id: "other",
			intent: "include",
			children: [t("o1", { intent: "exclude" })],
		} as N;
		const { value } = run([law([t("a")]), other], toc([c("a"), c("b")]));
		expect(value[1]).toEqual(other);
	});

	it("merges several laws' diffs into one", () => {
		const one = run([law([t("a")])], toc([c("b")])).diff;
		const two = run([law([t("a")])], toc([c("a"), c("c")])).diff;
		expect(mergeReexpansionDiffs([one, two])).toEqual({
			added: [...one.added, ...two.added],
			removed: one.removed,
			moved: [],
			repinned: [],
			lost: [],
			unlisted: [],
		});
	});

	it("re-expands several laws in turn, each reading the tree the last one made", () => {
		const other: N = {
			_id: "n-other",
			id: "other",
			intent: "include",
			pin: "other-r1",
			// p2 is the first law's paragraph, moved here.
			children: [t("o1"), t("p2", { moved: true })],
		};
		const { value, diff } = reexpandAll(
			[law([t("p1")]), other],
			[
				{ rootId: "n-law", toc: toc([c("p1"), c("p2", [], "p2-r2")]) },
				{
					rootId: "n-other",
					toc: { id: "other", pin: "other-r1", children: [c("o1"), c("o2")] },
				},
				{ rootId: "n-gone", toc: toc([]) },
			],
			counter(),
		);
		expect(shape(value)).toEqual([
			"law",
			"  p1",
			"other",
			"  o1",
			// After the sibling before it, as the Author left it.
			"  p2",
			"  o2",
		]);
		// p2 is claimed by its own law once, and kept by the other as an
		// Author's move: not removed, not added twice.
		expect(find(value, "n-p2")).toMatchObject({ moved: true, pin: "p2-r2" });
		expect(diff.added).toEqual([{ _id: "new-1", id: "o2" }]);
		expect(diff.removed).toEqual([]);
		expect(diff.repinned).toEqual([
			{ _id: "n-p2", id: "p2", from: "p2-r1", to: "p2-r2" },
		]);
		valid(value);
	});

	it("counts a law's own occurrences of a Content before those moved under another law", () => {
		const other: N = {
			_id: "n-other",
			id: "other",
			intent: "include",
			children: [t("x", { _id: "x-moved", moved: true, intent: "exclude" })],
		};
		const { value, diff } = run(
			[law([t("x", { _id: "x-here" })]), other],
			toc([c("x", [], "x-a"), c("x", [], "x-b")]),
		);
		// x-here is occurrence 0 and x-moved occurrence 1, whichever the
		// Author moved: the value does not record it.
		expect(find(value, "x-here")).toMatchObject({ pin: "x-a" });
		expect(find(value, "x-moved")).toMatchObject({ pin: "x-b", moved: true });
		expect(diff.added).toEqual([]);
		valid(value);
	});
});
