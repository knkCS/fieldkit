// src/publishing/field-types/manipulation-tree-reexpand.ts
/**
 * Re-Expansion (ADR-0033, CONTEXT.md): one document root's table of contents
 * read again into a Manipulation Tree that already holds it, as a pure
 * function — the tree in, the tree out and what changed, no React. The editor
 * shows the difference and applies the tree only once the Author confirms.
 *
 * Internal to the package: the editor is its one caller, and a Go counterpart
 * waits until a server workflow re-expands.
 *
 * ADR-0033 places the function "in `/schema`": it is a schema-layer
 * function (no React, no renderer), but it lives beside the
 * `manipulation_tree` plugin in the publishing package's own field-types
 * rather than in `src/schema/`, because the type is opt-in (ADR-0002,
 * amended) and the core `/schema` entry knows nothing of it.
 */
import type { TocNode } from "../../renderer/adapters";
import { mintId } from "../../schema/row-ids";
import { isPlainObject } from "../../schema/unset";
import type { ManipulationIntent, ManipulationNode } from "./manipulation-tree";

/** A node the diff names: its `_id` and the Content it names. */
export interface ReexpansionNodeRef {
	_id: string;
	id: string;
}

/** A node whose Pin changed: from what to what, absent being a Gap. */
export interface ReexpansionRepin extends ReexpansionNodeRef {
	from?: string;
	to?: string;
}

/** An Intent an Author set that the re-expansion loses: the node went
 * (`removed`), or it stays left out but its replacement's run no longer
 * reaches it (`uncovered`), because the new table of contents put something
 * visible between. */
export interface ReexpansionLoss extends ReexpansionNodeRef {
	/** Never `include`: an `include` is no Intent an Author set, so the
	 * dialog always has a label for it. */
	intent: AuthoredIntent;
	reason: "removed" | "uncovered";
}

/** An Intent an Author sets on a node: any but the `include` it arrives
 * with. */
export type AuthoredIntent = Exclude<ManipulationIntent, "include">;

/** The loss of a node's Intent, or null for an `include`, which loses
 * nothing an Author set. */
function lossOf(
	node: ManipulationNode,
	reason: ReexpansionLoss["reason"],
): ReexpansionLoss | null {
	const intent = node.intent;
	if (intent === "include") return null;
	return { _id: node._id, id: node.id, intent, reason };
}

/** What a re-expansion changes, as the Author confirms it. */
export interface ReexpansionDiff {
	/** Nodes the new table of contents brings: `include`, `origin: toc`. */
	added: ReexpansionNodeRef[];
	/** Nodes of the law the new table of contents no longer lists. */
	removed: ReexpansionNodeRef[];
	/** Nodes the new table of contents puts under another parent, or in
	 * another order among their siblings. A node the Author moved stays put
	 * and is not among them. */
	moved: ReexpansionNodeRef[];
	/** Nodes whose Pin changed. */
	repinned: ReexpansionRepin[];
	/** Intents an Author set that lose their target. */
	lost: ReexpansionLoss[];
	/** Nodes moved here by hand whose Content the new table of contents
	 * does not list: kept where they are, since the value does not say
	 * whether one is this law's, dropped, or another law's, moved in. Shown
	 * so the Author can tell; changes nothing. */
	unlisted: ReexpansionNodeRef[];
}

export interface ReexpansionResult {
	value: ManipulationNode[];
	diff: ReexpansionDiff;
}

/** Whether a diff changes nothing at all (`unlisted` changes nothing). */
export function reexpansionChangesNothing(diff: ReexpansionDiff): boolean {
	return (
		diff.added.length === 0 &&
		diff.removed.length === 0 &&
		diff.moved.length === 0 &&
		diff.repinned.length === 0 &&
		diff.lost.length === 0
	);
}

/** Several diffs as one: what the toolbar's "every law" shows. */
export function mergeReexpansionDiffs(
	diffs: readonly ReexpansionDiff[],
): ReexpansionDiff {
	return {
		added: diffs.flatMap((d) => d.added),
		removed: diffs.flatMap((d) => d.removed),
		moved: diffs.flatMap((d) => d.moved),
		repinned: diffs.flatMap((d) => d.repinned),
		lost: diffs.flatMap((d) => d.lost),
		unlisted: diffs.flatMap((d) => d.unlisted),
	};
}

/** One document root's fresh table of contents, as `toc` answered it. */
export interface FreshToc {
	rootId: string;
	toc: TocNode;
}

/**
 * Several document roots re-expanded in turn — what the toolbar's "every
 * law" does: each re-expansion reads the tree the one before it made, so a
 * node one law claims is not built twice, and the diffs are shown as one. A
 * root no longer in the tree is skipped: it has nothing to re-read into.
 */
export function reexpandAll(
	value: unknown,
	tocs: readonly FreshToc[],
	fresh: () => string = mintId,
): ReexpansionResult {
	let current: ManipulationNode[] = Array.isArray(value)
		? (value as ManipulationNode[])
		: [];
	const diffs: ReexpansionDiff[] = [];
	for (const { rootId, toc } of tocs) {
		const result = reexpandManipulationTree(current, rootId, toc, fresh);
		if (!result) continue;
		current = result.value;
		diffs.push(result.diff);
	}
	return { value: current, diff: mergeReexpansionDiffs(diffs) };
}

type Node = ManipulationNode;

/** How an old node takes part in the re-expansion. */
interface OldEntry {
	node: Node;
	/** The `_id` of its parent in the stored value. */
	parentId: string;
	/** The `_id`s of the siblings before it, nearest first. */
	before: string[];
	/**
	 * - `toc`: matched against the new table of contents by Content id and
	 *   occurrence;
	 * - `manual`: placed by hand, kept under its parent with its branch;
	 * - `foreign`: a node an Author moved here whose Content the new table of
	 *   contents does not list — another law's, most likely — kept with its
	 *   branch as it is.
	 */
	kind: "toc" | "manual" | "foreign";
	/** A node an Author moved (`moved: true`). */
	moved: boolean;
	/** A moved node of this law found under another law: it stays where it
	 * is, in place. */
	claimed: boolean;
}

function isTocNode(node: Node): boolean {
	// ADR-0033: `origin` absent below a document root reads as `toc`.
	return node.origin !== "manual";
}

function childrenOf(node: unknown): Node[] {
	if (!isPlainObject(node) || !Array.isArray(node.children)) return [];
	return node.children.filter(isNodeLike);
}

function isNodeLike(value: unknown): value is Node {
	return isPlainObject(value) && typeof value._id === "string";
}

/** The node itself with its new Pin and no children yet: `_id`, Intent,
 * `mode`, `values`, `covers`, `with`, `origin` and `moved` as they are. */
function retained(old: Node, pin: string | undefined): Node {
	const { children: _children, pin: _pin, ...rest } = old;
	const next: Node = { ...rest };
	if (pin !== undefined) next.pin = pin;
	return next;
}

function pinOf(toc: TocNode): string | undefined {
	return typeof toc.pin === "string" && toc.pin !== "" ? toc.pin : undefined;
}

function ref(node: Node): ReexpansionNodeRef {
	return { _id: node._id, id: node.id };
}

/**
 * The tree with the document root `rootId` (a top-level node's `_id`)
 * re-expanded from `toc`, the root's fresh table of contents as the reference
 * Adapter's `toc` answers it — and what that changes. `null` when no
 * top-level node has that `_id`.
 *
 * - **Matching** is by Content id and occurrence within the law: the second
 *   node naming a Content in reading order matches the second the new table
 *   of contents lists. The root matches the table's root.
 * - A **matched** node keeps `_id`, Intent, `mode`, `values`, `covers`,
 *   `with`, `origin` and `moved`, and takes the new Pin — a Gap where the
 *   host returned none.
 * - A **new** node is an `include` of `origin: toc`. One that lands under a
 *   `childrenOnly` or `itemWithChildren` node is left out by its parent's
 *   mode, and is not touched for it.
 * - A **vanished** node goes, and leaves every `covers`; an Intent an Author
 *   set on it is reported lost.
 * - Every other matched node goes where the new table of contents puts it.
 *   A **moved** one (`moved: true`) keeps its parent and position — under
 *   another law too — and ends up at the end of its law when its parent is
 *   gone. An **`origin: manual`** node stays under its parent while that
 *   exists, else at the end of its law, with its whole branch: what is below
 *   it is the Content the Author inserted, not this law's table of
 *   contents. Either keeps its place after the nearest sibling before it
 *   that is still there.
 * - A moved node whose Content the new table of contents does not list is
 *   left where it is with its branch: it may be another law's, moved here,
 *   and the value does not say which law a node came from.
 * - A run's `covers` that a newly visible node now interrupts is cut at the
 *   interruption: the nodes past it stay left out, and are reported as
 *   losing their replacement — the result is always a valid value.
 *
 * `fresh` mints the new nodes' `_id`s; a test passes a counter.
 */
export function reexpandManipulationTree(
	value: unknown,
	rootId: string,
	toc: TocNode,
	fresh: () => string = mintId,
): ReexpansionResult | null {
	const tops: Node[] = Array.isArray(value) ? value.filter(isNodeLike) : [];
	const root = tops.find((top) => top._id === rootId);
	if (!root) return null;

	// Every Content id the new table of contents lists, the root's aside.
	const listed = new Set<string>();
	const collect = (list: readonly TocNode[] | undefined) => {
		for (const each of list ?? []) {
			listed.add(each.id);
			collect(each.children);
		}
	};
	collect(toc.children);

	// The law's old nodes. Inside the law ("region"), toc nodes are matched;
	// a moved node whose Content is not listed is another law's and leaves
	// the region. Outside it, a moved node whose Content is listed is this
	// law's, moved away, and enters the region again.
	const entries: OldEntry[] = [];
	const isMoved = (node: Node) => node.moved === true;
	const walkRegion = (parent: Node) => {
		const before: string[] = [];
		for (const node of childrenOf(parent)) {
			const moved = isMoved(node);
			const foreign = moved && isTocNode(node) && !listed.has(node.id);
			if (foreign || !isTocNode(node)) {
				// A manual node's branch is not this law's table of contents:
				// it is the Content the Author inserted, with its own expanded
				// children (`addedNode`), kept as it is — but for a moved node
				// of this law inside it, which is claimed as anywhere outside.
				entries.push({
					node,
					parentId: parent._id,
					before: [...before],
					kind: foreign ? "foreign" : "manual",
					moved,
					claimed: false,
				});
				walkOutside(node);
			} else {
				entries.push({
					node,
					parentId: parent._id,
					before: [...before],
					kind: "toc",
					moved,
					claimed: false,
				});
				walkRegion(node);
			}
			before.unshift(node._id);
		}
	};
	const walkOutside = (parent: Node) => {
		const before: string[] = [];
		for (const node of childrenOf(parent)) {
			if (isMoved(node) && isTocNode(node) && listed.has(node.id)) {
				entries.push({
					node,
					parentId: parent._id,
					before: [...before],
					kind: "toc",
					moved: true,
					claimed: true,
				});
				walkRegion(node);
			} else {
				walkOutside(node);
			}
			before.unshift(node._id);
		}
	};
	walkRegion(root);
	for (const top of tops) if (top !== root) walkOutside(top);

	// Matching: the n-th old toc node naming a Content to the n-th new one.
	// The law's own nodes count first, in reading order, then those moved
	// under other laws: the value does not say which occurrence a moved node
	// was, and reading order across laws would not either (a law placed
	// after this one comes later whatever its node was). With a Content
	// listed twice and the first moved away, the two swap — still a valid
	// value, and pinned by a test.
	const candidates = new Map<string, OldEntry>();
	const seenOld = new Map<string, number>();
	for (const entry of entries) {
		if (entry.kind !== "toc") continue;
		const n = seenOld.get(entry.node.id) ?? 0;
		seenOld.set(entry.node.id, n + 1);
		candidates.set(`${entry.node.id}\u0000${n}`, entry);
	}
	const matchOf = new Map<TocNode, OldEntry>();
	const tocOf = new Map<OldEntry, TocNode>();
	const seenNew = new Map<string, number>();
	const match = (list: readonly TocNode[] | undefined) => {
		for (const each of list ?? []) {
			const n = seenNew.get(each.id) ?? 0;
			seenNew.set(each.id, n + 1);
			const entry = candidates.get(`${each.id}\u0000${n}`);
			if (entry) {
				matchOf.set(each, entry);
				tocOf.set(entry, each);
			}
			match(each.children);
		}
	};
	match(toc.children);

	const diff: ReexpansionDiff = {
		added: [],
		removed: [],
		moved: [],
		repinned: [],
		lost: [],
		unlisted: [],
	};
	const byId = new Map<string, Node>();
	// Where each matched node, not moved by an Author, lands: for "moved by
	// the new table of contents".
	const newParent = new Map<string, string>();
	const repin = (old: Node, to: string | undefined) => {
		if (old.pin !== to) {
			const change: ReexpansionRepin = { ...ref(old) };
			if (old.pin !== undefined) change.from = old.pin;
			if (to !== undefined) change.to = to;
			diff.repinned.push(change);
		}
	};

	/** The children the table of contents puts under `parentId`, built; a
	 * node an Author moved is placed apart, by its own rule. */
	const buildChildren = (
		list: readonly TocNode[] | undefined,
		parentId: string,
	): Node[] => {
		const built: Node[] = [];
		for (const each of list ?? []) {
			const entry = matchOf.get(each);
			if (entry?.moved) continue;
			let node: Node;
			if (entry) {
				node = retained(entry.node, pinOf(each));
				repin(entry.node, pinOf(each));
				newParent.set(node._id, parentId);
			} else {
				node = { _id: fresh(), id: each.id, intent: "include", origin: "toc" };
				const pin = pinOf(each);
				if (pin !== undefined) node.pin = pin;
				diff.added.push(ref(node));
			}
			byId.set(node._id, node);
			const children = buildChildren(each.children, node._id);
			if (children.length > 0) node.children = children;
			built.push(node);
		}
		return built;
	};

	const rootPin = pinOf(toc);
	const nextRoot = retained(root, rootPin);
	repin(root, rootPin);
	byId.set(nextRoot._id, nextRoot);
	const rootChildren = buildChildren(toc.children, nextRoot._id);
	// A law without a table of contents stays a leaf, as it was stored.
	if (rootChildren.length > 0) nextRoot.children = rootChildren;

	// Nodes the table of contents does not place: an Author's moved nodes,
	// manual ones, and moved nodes of other laws — built now, placed below.
	const keptOut = new Map<OldEntry, Node>();
	for (const entry of entries) {
		if (entry.kind === "toc" && entry.moved) {
			const each = tocOf.get(entry);
			if (!each) continue; // vanished: one too many of its Content
			const node = retained(entry.node, pinOf(each));
			repin(entry.node, pinOf(each));
			byId.set(node._id, node);
			const children = buildChildren(each.children, node._id);
			if (children.length > 0) node.children = children;
			keptOut.set(entry, node);
		}
	}
	const claimedOut = new Map<string, Node | null>();
	for (const entry of entries) {
		if (entry.claimed) {
			claimedOut.set(entry.node._id, keptOut.get(entry) ?? null);
		}
	}

	/** A branch outside the law, as it is — but for a moved node of this law
	 * inside it, rebuilt in place (or gone, when it vanished). */
	const outside = (node: Node): Node | null => {
		if (claimedOut.has(node._id)) return claimedOut.get(node._id) ?? null;
		const copy: Node = { ...node };
		byId.set(copy._id, copy);
		if (Array.isArray(node.children)) {
			copy.children = node.children
				.filter(isNodeLike)
				.map(outside)
				.filter((each): each is Node => each !== null);
		}
		return copy;
	};
	const tree: Node[] = tops.map((top) =>
		top === root ? nextRoot : (outside(top) as Node),
	);
	for (const entry of entries) {
		if (entry.kind === "foreign" || entry.kind === "manual") {
			const node = outside(entry.node);
			if (node) keptOut.set(entry, node);
		}
	}

	// Placement, in reading order, so a parent placed by this rule is there
	// before its children are.
	for (const entry of entries) {
		const node = keptOut.get(entry);
		if (!node || entry.claimed) continue;
		const parent = byId.get(entry.parentId);
		if (!parent) {
			nextRoot.children = [...(nextRoot.children ?? []), node];
			continue;
		}
		const siblings = parent.children ?? [];
		let at = 0;
		for (const id of entry.before) {
			const index = siblings.findIndex((each) => each._id === id);
			if (index >= 0) {
				at = index + 1;
				break;
			}
		}
		parent.children = [...siblings.slice(0, at), node, ...siblings.slice(at)];
	}

	// Vanished: the law's toc nodes left unmatched.
	const gone = new Set<string>();
	for (const entry of entries) {
		if (entry.kind !== "toc" || tocOf.has(entry)) continue;
		gone.add(entry.node._id);
		diff.removed.push(ref(entry.node));
		const loss = lossOf(entry.node, "removed");
		if (loss) diff.lost.push(loss);
	}

	for (const entry of entries) {
		if (entry.kind === "foreign") diff.unlisted.push(ref(entry.node));
	}

	// A vanished replacement leaves the nodes it covered plainly left out:
	// still `exclude`s, so the Title prints them no more than before, but
	// no longer stood in for — listed as losing it, as a cut run's are.
	const orphaned = new Set<string>();
	for (const entry of entries) {
		if (!gone.has(entry.node._id) || entry.node.intent !== "replace") continue;
		for (const id of entry.node.covers ?? []) {
			if (!gone.has(id)) orphaned.add(id);
		}
	}
	if (orphaned.size > 0) {
		const visit = (list: readonly Node[]) => {
			for (const node of list) {
				const loss = orphaned.has(node._id) && lossOf(node, "uncovered");
				if (loss) diff.lost.push(loss);
				visit(node.children ?? []);
			}
		};
		visit(tree);
	}

	diff.moved = movedByToc(entries, tocOf, newParent, tree);
	repairCovers(tree, gone, diff);
	return { value: tree, diff };
}

/**
 * The matched nodes the new table of contents moved: under another parent,
 * or out of order among the siblings that share their parent before and
 * after — those outside the longest common order, so one paragraph moved
 * names that one, not every sibling it passed.
 */
function movedByToc(
	entries: readonly OldEntry[],
	tocOf: ReadonlyMap<OldEntry, TocNode>,
	newParent: ReadonlyMap<string, string>,
	tree: readonly Node[],
): ReexpansionNodeRef[] {
	const moved = new Set<string>();
	const oldOrder = new Map<string, string[]>();
	for (const entry of entries) {
		if (entry.kind !== "toc" || entry.moved || !tocOf.has(entry)) continue;
		const id = entry.node._id;
		if (newParent.get(id) !== entry.parentId) {
			moved.add(id);
			continue;
		}
		const list = oldOrder.get(entry.parentId) ?? [];
		list.push(id);
		oldOrder.set(entry.parentId, list);
	}
	const newOrder = new Map<string, string[]>();
	const visit = (parent: Node) => {
		const kids = parent.children ?? [];
		const keep = oldOrder.get(parent._id);
		if (keep) {
			const wanted = new Set(keep);
			newOrder.set(
				parent._id,
				kids.map((kid) => kid._id).filter((id) => wanted.has(id)),
			);
		}
		for (const kid of kids) visit(kid);
	};
	for (const top of tree) visit(top);
	for (const [parentId, before] of oldOrder) {
		const after = newOrder.get(parentId) ?? [];
		const common = new Set(longestCommonOrder(before, after));
		for (const id of before) if (!common.has(id)) moved.add(id);
	}
	const refs: ReexpansionNodeRef[] = [];
	for (const entry of entries) {
		if (moved.has(entry.node._id)) refs.push(ref(entry.node));
	}
	return refs;
}

/** The longest subsequence two orders share. Quadratic in a parent's
 * children, which a table of contents keeps in the hundreds. */
function longestCommonOrder(a: readonly string[], b: readonly string[]) {
	const rows = a.length + 1;
	const cols = b.length + 1;
	const table = new Uint32Array(rows * cols);
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			table[i * cols + j] =
				a[i] === b[j]
					? table[(i + 1) * cols + j + 1] + 1
					: Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
		}
	}
	const common: string[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			common.push(a[i]);
			i++;
			j++;
		} else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) i++;
		else j++;
	}
	return common;
}

/** Whether a node takes itself out of the print: an `exclude` or `replace`
 * not `childrenOnly`. */
function leavesItselfOut(node: Node): boolean {
	return (
		(node.intent === "exclude" || node.intent === "replace") &&
		node.mode !== "childrenOnly"
	);
}

/** Whether a node takes its branch with it: an `exclude` or `replace` in any
 * mode but `itemOnly`. */
function takesBranch(node: Node): boolean {
	return (
		(node.intent === "exclude" || node.intent === "replace") &&
		node.mode !== "itemOnly"
	);
}

/**
 * Every `replace`'s `covers` made to hold again (ADR-0033): vanished nodes
 * leave it, and where a node now visible — a new one, or one the table of
 * contents moved — interrupts the run, the run ends before it. The nodes cut
 * off stay `exclude`s, so the Title still leaves them out; they are reported
 * as losing their replacement.
 */
function repairCovers(
	tree: Node[],
	gone: ReadonlySet<string>,
	diff: ReexpansionDiff,
) {
	const order: { node: Node; visible: boolean }[] = [];
	const read = (list: readonly Node[], hidden: boolean) => {
		for (const node of list) {
			order.push({ node, visible: !hidden && !leavesItselfOut(node) });
			if (node.children) read(node.children, hidden || takesBranch(node));
		}
	};
	read(tree, false);
	const at = new Map<string, number>();
	// visibleBefore[k]: how many of order[0..k) are visible, so the stretch
	// between two members of a run is checked in constant time.
	const visibleBefore = [0];
	for (const entry of order) {
		visibleBefore.push(
			visibleBefore[visibleBefore.length - 1] + (entry.visible ? 1 : 0),
		);
	}
	order.forEach(({ node }, index) => {
		if (!at.has(node._id)) at.set(node._id, index);
	});
	const covered = new Set<string>();
	order.forEach(({ node }, index) => {
		if (node.intent !== "replace" || !Array.isArray(node.covers)) return;
		const kept: string[] = [];
		const cut: string[] = [];
		let previous = index;
		for (const id of node.covers) {
			if (gone.has(id)) continue;
			const next = at.get(id);
			const holds =
				cut.length === 0 &&
				next !== undefined &&
				next > previous &&
				order[next].node.intent === "exclude" &&
				(order[next].node.mode ?? "itemWithChildren") === "itemWithChildren" &&
				!covered.has(id) &&
				visibleBefore[next] - visibleBefore[previous + 1] === 0;
			if (holds && next !== undefined) {
				kept.push(id);
				previous = next;
			} else {
				cut.push(id);
			}
		}
		for (const id of kept) covered.add(id);
		for (const id of cut) {
			const lost = order[at.get(id) ?? -1]?.node;
			const loss = lost && lossOf(lost, "uncovered");
			if (loss) diff.lost.push(loss);
		}
		if (kept.length > 0) node.covers = kept;
		else delete node.covers;
	});
}
