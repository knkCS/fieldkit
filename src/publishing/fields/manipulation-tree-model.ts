// src/publishing/fields/manipulation-tree-model.ts
/**
 * The Manipulation Tree's editing rules as pure functions (ADR-0033): what an
 * added Content becomes, which nodes may be deleted and when that asks first,
 * and which marks a node carries. No React — the field and the read view
 * draw what these answer, so the two cannot disagree, and the rules are
 * tested as data.
 */
import type { TocNode } from "../../renderer/adapters";
import type { DepthBounds } from "../../schema/reference-tree";
import { mintId } from "../../schema/row-ids";
import { isPlainObject } from "../../schema/unset";
import type {
	ManipulationNode,
	ManipulationOrigin,
} from "../field-types/manipulation-tree";
import type { ManipulationTreeLabels } from "./manipulation-tree-labels";

/**
 * The node an added Content becomes: an `include` with a fresh `_id`, and —
 * where the Adapter's `toc` answered — its table of contents below it, every
 * node of it an `include` of `origin: toc` with the Pin the host returned (a
 * Gap where it returned none).
 *
 * The added node's own `origin` is where it was placed: none at the top level
 * (a document root is neither expanded nor placed inside one), `manual` below
 * it — an Author put it there by hand, so it may be deleted again.
 *
 * Without a `toc` answer, `fromToc` is null and the node stands alone, with
 * the Pin the picker chose.
 */
export function addedNode({
	id,
	pin,
	fromToc,
	depth,
	fresh = mintId,
}: {
	id: string;
	pin: string | null;
	fromToc: TocNode | null;
	depth: number;
	fresh?: () => string;
}): ManipulationNode {
	const placed: ManipulationOrigin | undefined =
		depth > 0 ? "manual" : undefined;
	const expand = (toc: TocNode): ManipulationNode => {
		const node: ManipulationNode = {
			_id: fresh(),
			id: toc.id,
			intent: "include",
			origin: "toc",
		};
		if (typeof toc.pin === "string" && toc.pin !== "") node.pin = toc.pin;
		const children = (toc.children ?? []).filter(isTocNode).map(expand);
		if (children.length > 0) node.children = children;
		return node;
	};
	if (fromToc && isTocNode(fromToc)) {
		const { origin: _toc, ...root } = expand(fromToc);
		// The root is the Content the Author picked, whatever id the Adapter
		// echoed: a toc answering another Content would otherwise put one in
		// the tree nobody chose.
		root.id = id;
		return placed ? { ...root, origin: placed } : root;
	}
	const node: ManipulationNode = { _id: fresh(), id, intent: "include" };
	if (pin) node.pin = pin;
	if (placed) node.origin = placed;
	return node;
}

function isTocNode(value: unknown): value is TocNode {
	return (
		isPlainObject(value) && typeof value.id === "string" && value.id !== ""
	);
}

/** The Contents at the top level of a stored value — what the picker stops
 * offering, so a law is not added to a Title twice. Only the top level: a
 * paragraph of one law may well be placed under another. */
export function topLevelContentIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const ids: string[] = [];
	for (const node of value) {
		if (isPlainObject(node) && typeof node.id === "string" && node.id) {
			ids.push(node.id);
		}
	}
	return ids;
}

/** What the rules below read of a row: its depth, and the node. */
export interface ManipulationRowLike {
	depth: number;
	reference: object;
}

function nodeKey(node: object, key: string): unknown {
	return (node as Record<string, unknown>)[key];
}

/**
 * Whether a node may be deleted (ADR-0033): a document root — a top-level
 * node — and a node an Author placed by hand (`origin: manual`). A node
 * expanded from a table of contents is left out instead, never deleted:
 * deleting it would bring it back as new on the next re-expansion. A node
 * below the top level without an `origin` reads as `toc`.
 */
export function isDeletable(row: ManipulationRowLike): boolean {
	return row.depth === 0 || nodeKey(row.reference, "origin") === "manual";
}

/** The Intents an Author sets on a node, beyond the `include` it arrives
 * with: what deleting the node above them would lose. */
const AUTHORED_INTENTS = new Set(["exclude", "replace", "annotate"]);

/**
 * Whether any node in the branch below `rows[index]` carries an Intent an
 * Author set — `exclude`, `replace` or `annotate` — so deleting the node would lose an
 * Author's work and asks first. `rows` is the depth-first flat list.
 */
export function hasAuthoredIntentsBelow(
	rows: readonly ManipulationRowLike[],
	index: number,
): boolean {
	const own = rows[index];
	if (!own) return false;
	for (let at = index + 1; at < rows.length; at++) {
		if (rows[at].depth <= own.depth) break;
		if (AUTHORED_INTENTS.has(nodeKey(rows[at].reference, "intent") as string)) {
			return true;
		}
	}
	return false;
}

/** One mark a row shows. `kind` is stable, for a test and a Consumer's
 * styling (`data-mark`); `label` is what an Author reads. */
export interface ManipulationMark {
	kind: "gap" | "exclude" | "replace" | "annotate" | "moved";
	label: string;
}

/**
 * The marks a node carries, in the order a row shows them: its Intent with
 * its mode (an `include` shows none), `moved`, and a Gap for a node without a
 * Pin. Later slices add theirs here — outdated Pins among them — so the
 * editor and read mode keep showing the same ones.
 */
export function manipulationMarks(
	node: object,
	labels: Required<ManipulationTreeLabels>,
): ManipulationMark[] {
	const marks: ManipulationMark[] = [];
	const intent = nodeKey(node, "intent");
	const mode = nodeKey(node, "mode");
	const withMode = (label: string) =>
		mode === "itemOnly"
			? `${label} · ${labels.modeItemOnly}`
			: mode === "childrenOnly"
				? `${label} · ${labels.modeChildrenOnly}`
				: label;
	if (intent === "exclude") {
		marks.push({ kind: "exclude", label: withMode(labels.excluded) });
	} else if (intent === "replace") {
		marks.push({ kind: "replace", label: withMode(labels.replaced) });
	} else if (intent === "annotate") {
		marks.push({ kind: "annotate", label: labels.annotated });
	}
	if (isMoved(node)) {
		marks.push({ kind: "moved", label: labels.moved });
	}
	const pin = nodeKey(node, "pin");
	if (typeof pin !== "string" || pin === "") {
		marks.push({ kind: "gap", label: labels.gap });
	}
	return marks;
}

/**
 * The stored value with the node at `path` given a new Pin — everything else
 * as it stands. `path` is a row's index path (`[1, 0]` is
 * `value[1].children[0]`).
 */
export function withPinAt(
	value: unknown,
	path: readonly number[],
	pin: string,
): unknown[] {
	return editAt(value, path, (node) => ({ ...node, pin }));
}

/** Whether the Title leaves a node out, so its row is drawn muted: an
 * `exclude` or `replace` taking the node itself (any mode but
 * `childrenOnly`). */
export function leftOut(node: object): boolean {
	const { intent, mode } = node as { intent?: unknown; mode?: unknown };
	return (
		(intent === "exclude" || intent === "replace") && mode !== "childrenOnly"
	);
}

/**
 * Where a dragged node may land (ADR-0033): a document root — a top-level
 * node — stays at the top level, so the Title's laws reorder but none drops
 * below another; every other node stays off it, and may otherwise go
 * anywhere, under another law included. A root adopts nothing: dropped
 * inside a law as a leaf it would take the rest of that law's nodes with it.
 * Handed to the Reference Tree as
 * `dropDepthBounds`, which refuses a slot these leave no depth in.
 */
export function manipulationDropBounds(
	row: Pick<ManipulationRowLike, "depth">,
): DepthBounds {
	return row.depth === 0 ? { min: 0, max: 0, adopts: false } : { min: 1 };
}

/** Rewrites the node at `path`, leaving everything else as it stands. */
function editAt(
	value: unknown,
	path: readonly number[],
	edit: (
		node: Record<string, unknown>,
		depth: number,
	) => Record<string, unknown>,
	depth = 0,
): unknown[] {
	const entries: unknown[] = Array.isArray(value) ? value : [];
	const [index, ...rest] = path;
	return entries.map((entry, at) => {
		if (at !== index || !isPlainObject(entry)) return entry;
		if (rest.length === 0) return edit(entry, depth);
		return {
			...entry,
			children: editAt(entry.children, rest, edit, depth + 1),
		};
	});
}

/**
 * The stored value after a drop moved the nodes at `paths` (index paths into
 * that value): each `toc` node among them now carries `moved: true`, so a
 * re-expansion keeps it where the Author put it (ADR-0033). A node below a
 * root without an `origin` reads as `toc`. A `manual` node has no
 * table-of-contents place to return to, and a document root none either, so
 * neither is marked.
 */
export function markMovedAt(
	value: unknown,
	paths: readonly (readonly number[])[],
): unknown[] {
	let next: unknown[] = Array.isArray(value) ? value : [];
	for (const path of paths) {
		next = editAt(next, path, (node, depth) =>
			depth === 0 || node.origin === "manual" || node.moved === true
				? node
				: { ...node, moved: true },
		);
	}
	return next;
}

/**
 * The stored value with `moved` taken off the node at `path` — "back to its
 * original place". The node stays where it is until the next re-expansion
 * puts it where the table of contents has it (ADR-0033): the editor has no
 * table of contents to read that place from.
 */
export function withoutMovedAt(
	value: unknown,
	path: readonly number[],
): unknown[] {
	return editAt(value, path, ({ moved: _moved, ...node }) => node);
}

/** Whether a node carries `moved` — what offers "back to original place". */
export function isMoved(node: object): boolean {
	return nodeKey(node, "moved") === true;
}
