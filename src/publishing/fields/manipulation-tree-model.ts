// src/publishing/fields/manipulation-tree-model.ts
/**
 * The Manipulation Tree's editing rules as pure functions (ADR-0033): what an
 * added Content becomes, which nodes may be deleted and when that asks first,
 * and which marks a node carries. No React — the field and the read view
 * draw what these answer, so the two cannot disagree, and the rules are
 * tested as data.
 */
import type { TocNode } from "../../renderer/adapters";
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
	if (nodeKey(node, "moved") === true) {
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
	const entries: unknown[] = Array.isArray(value) ? value : [];
	const [index, ...rest] = path;
	return entries.map((entry, at) => {
		if (at !== index || !isPlainObject(entry)) return entry;
		if (rest.length === 0) return { ...entry, pin };
		return { ...entry, children: withPinAt(entry.children, rest, pin) };
	});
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
