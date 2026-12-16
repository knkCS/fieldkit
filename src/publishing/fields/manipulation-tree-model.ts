// src/publishing/fields/manipulation-tree-model.ts
/**
 * The Manipulation Tree's editing rules as pure functions (ADR-0033): what an
 * added Content becomes, which nodes may be deleted and when that asks first,
 * and which marks a node carries. No React — the field and the read view
 * draw what these answer, so the two cannot disagree, and the rules are
 * tested as data.
 */
import type { ContentPin, TocNode } from "../../renderer/adapters";
import type { DepthBounds, FlatReference } from "../../schema/reference-tree";
import { mintId } from "../../schema/row-ids";
import { canonicalValue, isPlainObject } from "../../schema/unset";
import {
	coverStretchReach,
	coversFailures,
	type ManipulationMode,
	type ManipulationNode,
	type ManipulationOrigin,
	type ManipulationReplacement,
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

/** Which of the Field's caps an added node would break, and by how much:
 * `items` in References over the whole tree (`max_items`), `depth` in levels
 * (`max_depth`), as the Schema counts them. */
export interface ExpansionCapBreach {
	items?: { adding: number; total: number; cap: number };
	depth?: { levels: number; cap: number };
}

/**
 * Whether an added node — with the branch its table of contents brought —
 * would break `max_items` or `max_depth` placed at `depth`, or null where it
 * fits (#521).
 *
 * The Add control and the insert strips are disabled only for the one node
 * they place (`atItemCap`, `depthCeiling`); a law's table of contents can
 * bring hundreds of nodes and several levels with it, which the Schema would
 * report only on submit. Asking here lets the Field warn before the value
 * changes. The caps are taken as `referenceItemCap` and
 * `referenceDepthCeiling` read them: absent is no cap, and the ceiling is a
 * depth index, roots being 0. The answer's `depth` is in levels again, as
 * `max_depth` counts them, because that is what the Author configured and
 * reads in the warning.
 */
export function expansionCapBreach({
	node,
	depth,
	treeSize,
	itemCap,
	depthCeiling,
}: {
	node: ManipulationNode;
	/** The depth index the node lands at. */
	depth: number;
	/** How many References the tree holds before the add, at every level. */
	treeSize: number;
	itemCap?: number;
	depthCeiling?: number;
}): ExpansionCapBreach | null {
	let adding = 0;
	let deepest = 0;
	const walk = (each: ManipulationNode, below: number) => {
		adding++;
		deepest = Math.max(deepest, below);
		for (const child of each.children ?? []) walk(child, below + 1);
	};
	walk(node, 0);
	const breach: ExpansionCapBreach = {};
	const total = treeSize + adding;
	if (itemCap !== undefined && total > itemCap) {
		breach.items = { adding, total, cap: itemCap };
	}
	if (depthCeiling !== undefined && depth + deepest > depthCeiling) {
		breach.depth = { levels: depth + deepest + 1, cap: depthCeiling + 1 };
	}
	return breach.items || breach.depth ? breach : null;
}

/** How many References a stored value holds for `max_items`: every array
 * item at every level, a malformed one too, as `ReferenceTreeZodArray`
 * counts — the rows a tree reads back drop what is not a Reference, and a
 * warning counting those would stay silent where submit fails. */
export function storedTreeSize(value: unknown): number {
	if (!Array.isArray(value)) return 0;
	let count = 0;
	for (const item of value) {
		count++;
		if (isPlainObject(item)) count += storedTreeSize(item.children);
	}
	return count;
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
	kind:
		| "gap"
		| "exclude"
		| "replace"
		| "annotate"
		| "moved"
		| "movedUp"
		| "outdated";
	label: string;
}

/**
 * The marks a node carries, in the order a row shows them: its Intent with
 * its mode (an `include` shows none), `moved`, and a Gap for a node without a
 * Pin, or a "newer release" where the host found its Pin outdated
 * (`outdated`, from the reference Adapter's `outdatedPins`). Later slices add
 * theirs here, so the editor and read mode keep showing the same ones.
 */
export function manipulationMarks(
	node: object,
	labels: Required<ManipulationTreeLabels>,
	state?: Partial<Pick<ManipulationRowState, "movedUp">> & {
		/** The host proposes a newer Pin for the node's Content and Pin. */
		outdated?: boolean;
	},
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
	if (state?.movedUp) {
		marks.push({ kind: "movedUp", label: labels.movedUp });
	}
	if (isGap(node)) {
		marks.push({ kind: "gap", label: labels.gap });
	}
	if (state?.outdated) {
		marks.push({ kind: "outdated", label: labels.outdated });
	}
	return marks;
}

/**
 * The key an outdated pair is held by: a Content and the Pin a node holds
 * for it. JSON rather than a joined string, so no id holding the separator
 * can make two pairs one.
 */
export function outdatedPinKey(id: string, pin: string): string {
	return JSON.stringify([id, pin]);
}

/**
 * Whether the host proposes a newer Pin for the node's Content and Pin —
 * `outdated` being what the reference Adapter's `outdatedPins` answered, by
 * {@link outdatedPinKey}, or `null` where the Adapter has no such method.
 */
export function isOutdatedPin(
	outdated: ReadonlyMap<string, string> | null,
	node: object,
): boolean {
	if (!outdated || outdated.size === 0) return false;
	const { id, pin } = node as { id?: unknown; pin?: unknown };
	return (
		typeof id === "string" &&
		typeof pin === "string" &&
		outdated.has(outdatedPinKey(id, pin))
	);
}

/**
 * Every distinct Content and Pin the rows hold, in tree order — what the
 * reference Adapter's `outdatedPins` is asked about. A Content placed twice
 * at one Pin is asked about once; a Gap has no Pin to be outdated and is
 * left out.
 */
export function pinnedContents(
	rows: readonly ManipulationRowLike[],
): ContentPin[] {
	const seen = new Set<string>();
	const pins: ContentPin[] = [];
	for (const row of rows) {
		const { id, pin } = row.reference as { id?: unknown; pin?: unknown };
		if (typeof id !== "string" || typeof pin !== "string" || pin === "") {
			continue;
		}
		const key = outdatedPinKey(id, pin);
		if (seen.has(key)) continue;
		seen.add(key);
		pins.push({ id, pin });
	}
	return pins;
}

/**
 * The stored value with every node whose Content and Pin `proposed` names
 * (by {@link outdatedPinKey}) given the Pin proposed for it — "raise all".
 * Only `pin` changes: the node's Intent, mode and values stay, and a
 * replacement's `with` keeps the Pin it was chosen at.
 */
export function withPinsRaised(
	value: unknown,
	proposed: ReadonlyMap<string, string>,
): unknown[] {
	const entries: unknown[] = Array.isArray(value) ? value : [];
	return entries.map((entry) => {
		if (!isPlainObject(entry)) return entry;
		let next: Record<string, unknown> = entry;
		if (typeof entry.id === "string" && typeof entry.pin === "string") {
			const raised = proposed.get(outdatedPinKey(entry.id, entry.pin));
			if (raised !== undefined) next = { ...next, pin: raised };
		}
		if (Array.isArray(entry.children)) {
			next = { ...next, children: withPinsRaised(entry.children, proposed) };
		}
		return next;
	});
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

/** The modes in the order a node's menu offers them (ADR-0033). */
const LEAVE_OUT_MODES: readonly ManipulationMode[] = [
	"itemWithChildren",
	"itemOnly",
	"childrenOnly",
];

/** What a row's menu offers for leaving out: the modes it may be left out in
 * — or switched to, when it is left out already — and whether it may be
 * brought back. */
export interface LeaveOutOptions {
	modes: ManipulationMode[];
	bringBack: boolean;
}

/**
 * What leaving out offers on a row (ADR-0033):
 *
 * - a document root nothing — a law the Title does not want is deleted, and
 *   leaving out its every node is "leave out its children" on each;
 * - an `include` or `annotate` below it every mode, or only
 *   `itemWithChildren` on a leaf, where the other two would mean the same or
 *   nothing;
 * - an `exclude` the modes it is not in, and bringing it back;
 * - a `replace`, and an `exclude` a replacement covers, nothing: undoing or
 *   changing those is the replacement's, and an edit here would break the
 *   run its `covers` states;
 * - and on a node whose branch reaches into a run's stretch — an uncovered
 *   `exclude` between a `replace` and a node it covers, say — none of the
 *   above whose result would show a node in that stretch, which would break
 *   the run as well (#518): {@link CoversGuard} tries each.
 */
export function leaveOutOptions(
	row: ManipulationRowLike & { height: number },
	guard: CoversGuard,
): LeaveOutOptions {
	const none: LeaveOutOptions = { modes: [], bringBack: false };
	if (row.depth === 0) return none;
	const node = row.reference;
	const intent = nodeKey(node, "intent");
	const id = nodeKey(node, "_id");
	const offered =
		row.height > 0 ? LEAVE_OUT_MODES : LEAVE_OUT_MODES.slice(0, 1);
	const keeps = (mode: ManipulationMode) => guard.keeps(id, mode);
	if (intent === "include" || intent === "annotate") {
		return { modes: offered.filter(keeps), bringBack: false };
	}
	if (intent === "exclude") {
		if (typeof id === "string" && guard.covered.has(id)) return none;
		const mode = nodeKey(node, "mode") ?? "itemWithChildren";
		return {
			modes: offered.filter((each) => each !== mode && keeps(each)),
			bringBack: guard.keeps(id, "bringBack"),
		};
	}
	return none;
}

/**
 * What {@link leaveOutOptions} needs of the whole value to keep its runs
 * (ADR-0033): the nodes a replacement covers, and whether an edit of one
 * node leaves every run that holds now holding. Built once per value by
 * {@link coversGuard}.
 */
export interface CoversGuard {
	/** {@link coveredNodeIds} of the value. */
	covered: ReadonlySet<string>;
	/** Whether leaving the node with `_id` `id` out in a mode, or bringing
	 * it back, breaks no run that holds now. */
	keeps(id: unknown, change: ManipulationMode | "bringBack"): boolean;
	/** Whether leaving every node with an `_id` in `ids` out in `mode`, in one
	 * change, breaks no run that holds now. Each node passing {@link keeps}
	 * alone is not enough: hiding two nodes inside a failing run's stretch can
	 * make the run hold, and it then claims a node a later run covers, which
	 * no single one of them does (#543). */
	keepsLeftOut(ids: readonly unknown[], mode: ManipulationMode): boolean;
}

/**
 * The {@link CoversGuard} of a value. Only a node whose branch reaches into a
 * run's stretch ({@link coverStretchReach}) can break a run by its Intent or
 * mode, so only an edit of one of those is tried — against the value's rule
 * itself ({@link coversFailures}), so the editor and the validator cannot
 * disagree. Any other edit keeps every run without a look, which keeps a
 * 10,000-node tree's rows cheap. A run failing already is no reason to refuse
 * an edit elsewhere: only a failure the value does not have yet counts.
 */
export function coversGuard(value: unknown): CoversGuard {
	const entries: unknown[] = Array.isArray(value) ? value : [];
	const covered = coveredNodeIds(entries);
	const reach = coverStretchReach(entries);
	// Read only once a node in reach asks.
	let paths: Map<string, number[]> | undefined;
	let failing: Set<string> | undefined;
	// Each answer once per value: the field asks for every row it draws, on
	// every render, and each try walks the whole tree.
	const answers = new Map<string, boolean>();
	return {
		covered,
		keeps(id, change) {
			if (typeof id !== "string" || !reach.has(id)) return true;
			const asked = `${change}\u0000${id}`;
			const known = answers.get(asked);
			if (known !== undefined) return known;
			paths ??= idPaths(entries);
			failing ??= failureKeys(entries);
			const path = paths.get(id);
			const answer =
				!path ||
				addsNoFailure(
					failing,
					change === "bringBack"
						? withBroughtBackAt(entries, path)
						: withLeftOutAt(entries, [path], change),
				);
			answers.set(asked, answer);
			return answer;
		},
		keepsLeftOut(ids, mode) {
			const inReach = ids.filter(
				(id): id is string => typeof id === "string" && reach.has(id),
			);
			if (inReach.length === 0) return true;
			if (inReach.length === 1) return this.keeps(inReach[0], mode);
			const asked = `${mode}\u0000${inReach.join("\u0000")}`;
			const known = answers.get(asked);
			if (known !== undefined) return known;
			paths ??= idPaths(entries);
			failing ??= failureKeys(entries);
			const answer = addsNoFailure(
				failing,
				withLeftOutAt(
					entries,
					inReach.flatMap((id) => {
						const path = paths?.get(id);
						return path ? [path] : [];
					}),
					mode,
				),
			);
			answers.set(asked, answer);
			return answer;
		},
	};
}

/** The failing `covers` of a value ({@link coversFailures}), each as one
 * comparable key. An Intent edit moves no node, so a key names the same run
 * before and after it. */
function failureKeys(entries: unknown[]): Set<string> {
	return new Set(coversFailures(entries).map((path) => path.join("/")));
}

/** Whether `after` fails no run beyond those `before` fails already. */
function addsNoFailure(before: ReadonlySet<string>, after: unknown[]): boolean {
	return coversFailures(after).every((path) => before.has(path.join("/")));
}

/** Each `_id`'s index path — the first node holding it, as the runs read. */
function idPaths(entries: readonly unknown[]): Map<string, number[]> {
	const paths = new Map<string, number[]>();
	const walk = (list: readonly unknown[], prefix: number[]) => {
		list.forEach((node, index) => {
			if (!isPlainObject(node)) return;
			const path = [...prefix, index];
			if (typeof node._id === "string" && !paths.has(node._id)) {
				paths.set(node._id, path);
			}
			if (Array.isArray(node.children)) walk(node.children, path);
		});
	};
	walk(entries, []);
	return paths;
}

/** The `_id`s every `replace` of the nodes given covers — read off the nodes
 * themselves, wherever they sit, so a flat row list and a tree both do. */
export function coveredNodeIds(nodes: readonly unknown[]): Set<string> {
	const covered = new Set<string>();
	const walk = (entries: readonly unknown[]) => {
		for (const node of entries) {
			if (!isPlainObject(node)) continue;
			if (node.intent === "replace" && Array.isArray(node.covers)) {
				for (const id of node.covers) {
					if (typeof id === "string") covered.add(id);
				}
			}
			if (Array.isArray(node.children)) walk(node.children);
		}
	};
	walk(nodes);
	return covered;
}

function hasValues(node: object): boolean {
	const values = nodeKey(node, "values");
	return isPlainObject(values) && Object.keys(values).length > 0;
}

/**
 * Whether leaving a node out in `mode` loses the `values` it holds, so the
 * editor asks first (User Story 23). Only a `childrenOnly` node keeps values,
 * and then an `include`'s — the Reference Spec's — alone: an `annotate`
 * node's follow the annotation Spec, which a left-out node has no place for.
 */
export function losesValues(node: object, mode: ManipulationMode): boolean {
	if (!hasValues(node)) return false;
	if (mode !== "childrenOnly") return true;
	return !actsAsInclude(node);
}

/** An `include`, or a node a `childrenOnly` keeps as one: whose `values`, if
 * any, are the Reference Spec's. */
function actsAsInclude(node: object): boolean {
	const intent = nodeKey(node, "intent");
	return (
		intent === "include" ||
		((intent === "exclude" || intent === "replace") &&
			nodeKey(node, "mode") === "childrenOnly")
	);
}

/**
 * The stored value with every node at `paths` left out in `mode` — `intent:
 * exclude` and `mode` stated, `itemWithChildren` included, so the value says
 * what the Author chose. Values the mode cannot hold go
 * ({@link losesValues}); the editor has asked by then.
 */
export function withLeftOutAt(
	value: unknown,
	paths: readonly (readonly number[])[],
	mode: ManipulationMode,
): unknown[] {
	let next: unknown[] = Array.isArray(value) ? value : [];
	for (const path of paths) {
		next = editAt(next, path, (node) => {
			const { values, mode: _mode, intent: _intent, ...rest } = node;
			const left: Record<string, unknown> = {
				...rest,
				intent: "exclude",
				mode,
			};
			if (values !== undefined && !losesValues(node, mode))
				left.values = values;
			return left;
		});
	}
	return next;
}

/**
 * The stored value with the node at `path` brought back: an `include`, its
 * `mode` gone. A `childrenOnly` node's values are an `include`'s already, so
 * they stay; any other left-out node holds none.
 */
export function withBroughtBackAt(
	value: unknown,
	path: readonly number[],
): unknown[] {
	return editAt(value, path, (node) => {
		const { values, mode: _mode, intent: _intent, ...rest } = node;
		const back: Record<string, unknown> = { ...rest, intent: "include" };
		if (values !== undefined && actsAsInclude(node)) back.values = values;
		return back;
	});
}

/** How a row is drawn beyond its own marks: what its ancestors do to it. */
export interface ManipulationRowState {
	/** Greyed out: the Title leaves it out — by its own Intent, or by an
	 * ancestor's that takes its branch (User Story 10). */
	dimmed: boolean;
	/** A child of an `itemOnly` `exclude`: printed one level up, in its
	 * parent's place. */
	movedUp: boolean;
}

/** Whether a node takes its branch out of the print: an `exclude` or
 * `replace` in any mode but `itemOnly`. */
function takesBranch(node: object): boolean {
	const intent = nodeKey(node, "intent");
	return (
		(intent === "exclude" || intent === "replace") &&
		nodeKey(node, "mode") !== "itemOnly"
	);
}

/**
 * Each row's {@link ManipulationRowState}, `rows` being the depth-first flat
 * list: greyed when it is {@link leftOut} itself or below a node that takes
 * its branch — `itemWithChildren`, or `childrenOnly`, which keeps the node
 * itself normal — and marked moved up when its parent is an `itemOnly`
 * `exclude` (ADR-0033). One pass, so a 10,000-row tree costs one walk.
 */
export function manipulationRowStates(
	rows: readonly ManipulationRowLike[],
): ManipulationRowState[] {
	// The ancestors of the current row, nearest last.
	const stack: { depth: number; node: object; dims: boolean }[] = [];
	return rows.map((row) => {
		while (stack.length > 0 && stack[stack.length - 1].depth >= row.depth) {
			stack.pop();
		}
		const parent = stack[stack.length - 1];
		const inherited = parent?.dims ?? false;
		const dimmed = inherited || leftOut(row.reference);
		const movedUp =
			!dimmed &&
			parent !== undefined &&
			nodeKey(parent.node, "intent") === "exclude" &&
			nodeKey(parent.node, "mode") === "itemOnly";
		stack.push({
			depth: row.depth,
			node: row.reference,
			dims: inherited || takesBranch(row.reference),
		});
		return { dimmed, movedUp };
	});
}

/**
 * The tree as the Title prints it (User Story 31): an `exclude` with its
 * branch gone, an `itemOnly` `exclude`'s children in its place, a
 * `childrenOnly` node without its children. A `replace` stays where it is —
 * what prints in its place is its `with` — its branch going as its mode says.
 * Entries that are no node are left out. A view only: nothing is written
 * from it, and it is no rendering — applying the Intents for print stays
 * contenthub's and the template service's (ADR-0033); this shows the
 * structure an Author asked for.
 */
export function asPrinted(value: unknown): unknown[] {
	if (!Array.isArray(value)) return [];
	const printed: unknown[] = [];
	for (const entry of value) {
		if (!isPlainObject(entry)) continue;
		const { children, ...node } = entry;
		const intent = node.intent;
		const mode = node.mode ?? "itemWithChildren";
		if (intent === "exclude" && mode === "itemOnly") {
			printed.push(...asPrinted(children));
			continue;
		}
		if (intent === "exclude" && mode === "itemWithChildren") continue;
		const kept = takesBranch(entry) ? [] : asPrinted(children);
		printed.push(kept.length > 0 ? { ...node, children: kept } : node);
	}
	return printed;
}

/**
 * A replacement as the replace drawer edits it (ADR-0033): the nodes it
 * stands for by `_id`, in reading order — the `replace` node first, then
 * every node its `covers` names — what replaces them, and the `replace`
 * node's mode. A run of more than one node is always `itemWithChildren`: any
 * other mode would leave a visible node between the run's members.
 */
export interface ReplacementDraft {
	ids: string[];
	with?: ManipulationReplacement;
	mode: ManipulationMode;
}

/** A row as the replace rules read it: a {@link ManipulationRowLike} that
 * knows how deep its branch is. */
type RunRow = ManipulationRowLike & { height: number };

function idOf(node: object): string | undefined {
	const id = nodeKey(node, "_id");
	return typeof id === "string" ? id : undefined;
}

/**
 * Whether "Replace" is offered on a row: a node below the top level — a law
 * the Title does not want is deleted — that the Title includes, as an
 * `include` or an `annotate`. A node left out or replaced already is
 * brought back, or its replacement edited, first; and a node inside a
 * left-out branch (`dimmed`, {@link manipulationRowStates}) is not offered:
 * its replacement would go with the branch and never print.
 */
export function replaceable(row: ManipulationRowLike, dimmed = false): boolean {
	if (row.depth === 0 || dimmed) return false;
	const intent = nodeKey(row.reference, "intent");
	return intent === "include" || intent === "annotate";
}

/** Whether a run may take a node in by extending: an `include` below the top
 * level holding no values — taking it in makes it an `exclude`, and an
 * extension must not drop an Author's values without asking. */
function joinable(row: ManipulationRowLike): boolean {
	return (
		row.depth > 0 &&
		nodeKey(row.reference, "intent") === "include" &&
		!hasValues(row.reference)
	);
}

/** The index of each row by its node's `_id`, the first holding it. */
function indexById(rows: readonly ManipulationRowLike[]): Map<string, number> {
	const at = new Map<string, number>();
	rows.forEach((row, index) => {
		const id = idOf(row.reference);
		if (id !== undefined && !at.has(id)) at.set(id, index);
	});
	return at;
}

/** The index just past the branch of `rows[index]`. */
function pastBranch(
	rows: readonly ManipulationRowLike[],
	index: number,
): number {
	let at = index + 1;
	while (at < rows.length && rows[at].depth > rows[index].depth) at++;
	return at;
}

/**
 * The run a selection forms, its `_id`s in reading order — or null when it
 * forms none: every selected node {@link replaceable}, none inside another's
 * branch, and between two of them no node the Title shows — only the
 * earlier one's branch, which goes with it, and nodes left out already
 * ({@link manipulationRowStates}). A run may cross a parent's end: reading
 * order runs on past it (ADR-0033). The same rule `validateValue` holds a
 * `replace`'s `covers` to.
 */
export function selectionRun(
	rows: readonly RunRow[],
	selected: ReadonlySet<string>,
): string[] | null {
	const members: number[] = [];
	rows.forEach((row, index) => {
		const id = idOf(row.reference);
		if (id !== undefined && selected.has(id)) members.push(index);
	});
	if (members.length === 0) return null;
	const states = manipulationRowStates(rows);
	for (let k = 0; k < members.length; k++) {
		const index = members[k];
		if (!replaceable(rows[index], states[index].dimmed)) return null;
		const next = members[k + 1];
		if (next === undefined) break;
		const end = pastBranch(rows, index);
		if (next < end) return null;
		for (let at = end; at < next; at++) {
			if (!states[at].dimmed) return null;
		}
	}
	return members.map((index) => idOf(rows[index].reference) as string);
}

/**
 * The run of the replacement a node takes part in — the `replace` node
 * itself, or one its `covers` names — read back as a
 * {@link ReplacementDraft}; null when the node takes part in none.
 */
export function replacementOf(
	rows: readonly ManipulationRowLike[],
	id: string,
): ReplacementDraft | null {
	const at = indexById(rows);
	let index = at.get(id);
	if (index === undefined) return null;
	if (nodeKey(rows[index].reference, "intent") !== "replace") {
		const owner = rows.findIndex((row) => {
			const covers = nodeKey(row.reference, "covers");
			return (
				nodeKey(row.reference, "intent") === "replace" &&
				Array.isArray(covers) &&
				covers.includes(id)
			);
		});
		if (owner < 0) return null;
		index = owner;
	}
	const node = rows[index].reference;
	const covers = nodeKey(node, "covers");
	const replacement = nodeKey(node, "with");
	const mode = nodeKey(node, "mode");
	const draft: ReplacementDraft = {
		ids: [
			idOf(node) as string,
			...(Array.isArray(covers)
				? covers.filter((each): each is string => typeof each === "string")
				: []),
		],
		mode:
			typeof mode === "string"
				? (mode as ManipulationMode)
				: "itemWithChildren",
	};
	if (isPlainObject(replacement) && typeof replacement.id === "string") {
		draft.with =
			typeof replacement.pin === "string"
				? { id: replacement.id, pin: replacement.pin }
				: { id: replacement.id };
	}
	return draft;
}

/**
 * The run grown by the neighbouring node on one side (User Story 17), or
 * null where there is none to take — the same rule `validateValue` holds a
 * `replace`'s `covers` to (ADR-0033), so every run offered saves:
 *
 * - `below`: the first node after the last member's branch that the Title
 *   shows, stepping over nodes already left out between ({@link
 *   manipulationRowStates}), which stay as they are.
 * - `above`: the first row before the first member that the Title shows,
 *   stepping over left-out ones the same way — the last of a branch above,
 *   when there is one, so a run grows across a parent's end either way.
 * - `aboveBranch`: that row's outermost ancestor that is not the run's own
 *   — the previous sibling, rather than its last descendant — taken with
 *   its whole branch, which goes with it as the run's `itemWithChildren`
 *   says. Null where that row has no such ancestor: `above` takes it already.
 *
 * Never an ancestor of the run, which would take the run into its own
 * branch, nor a law, nor a node that is not a plain `include` ({@link
 * joinable}), nor one inside a left-out branch: taken in above, it would
 * become the `replace`, which that branch takes out of the print, and the run
 * would print nothing in its place. A visible node is never stepped over;
 * the run's own parent is, when it is an `itemOnly` `exclude`: its children
 * print in its place, beside what comes before it, and the covers rule reads
 * it as the left-out node it is.
 *
 * `previous` is the run as it is stored, when an existing replacement is
 * edited: its nodes are read as {@link withReplacement} leaves those the
 * draft drops — plain includes again — so a node shrunk out of the run is
 * taken back in rather than stepped over as left out.
 */
export function extendRun(
	rows: readonly RunRow[],
	ids: readonly string[],
	side: "above" | "below" | "aboveBranch",
	previous: readonly string[] = [],
): string[] | null {
	if (ids.length === 0) return null;
	const released = new Set(previous);
	const view: readonly RunRow[] =
		released.size === 0
			? rows
			: rows.map((row) => {
					const id = idOf(row.reference);
					return id !== undefined && released.has(id)
						? {
								...row,
								reference: asInclude(row.reference as Record<string, unknown>),
							}
						: row;
				});
	const at = indexById(view);
	const states = manipulationRowStates(view);
	const takes = (index: number) =>
		joinable(view[index]) ? [idOf(view[index].reference) as string] : null;

	if (side === "below") {
		const last = at.get(ids[ids.length - 1]);
		if (last === undefined) return null;
		let index = pastBranch(view, last);
		while (index < view.length && states[index].dimmed) index++;
		if (index >= view.length) return null;
		const taken = takes(index);
		return taken && [...ids, ...taken];
	}

	const first = at.get(ids[0]);
	if (first === undefined) return null;
	// Whether the row at `index` holds the run's first node in its branch.
	const holdsRun = (index: number) => pastBranch(view, index) > first;
	let index = first - 1;
	while (index >= 0 && states[index].dimmed) index--;
	if (index < 0 || holdsRun(index)) return null;
	if (side === "above") {
		const taken = takes(index);
		return taken && [...taken, ...ids];
	}
	// Climb to the outermost ancestor of that row not holding the run: the
	// nearest shallower row before a row is its parent.
	let outer = index;
	for (let k = index - 1; k >= 0; k--) {
		if (view[k].depth >= view[outer].depth) continue;
		if (holdsRun(k)) break;
		outer = k;
	}
	if (outer === index || states[outer].dimmed) return null;
	const taken = takes(outer);
	return taken && [...taken, ...ids];
}

/** The run without its first or last node; null where only one is left —
 * a replacement covering nothing is undone instead. */
export function shrinkRun(
	ids: readonly string[],
	side: "above" | "below",
): string[] | null {
	if (ids.length < 2) return null;
	return side === "above" ? ids.slice(1) : ids.slice(0, -1);
}

/** Rewrites every node whose `_id` `edits` names, anywhere in the tree. */
function editByIds(
	value: unknown,
	edits: ReadonlyMap<
		string,
		(node: Record<string, unknown>) => Record<string, unknown>
	>,
): unknown[] {
	const entries: unknown[] = Array.isArray(value) ? value : [];
	return entries.map((entry) => {
		if (!isPlainObject(entry)) return entry;
		const edit =
			typeof entry._id === "string" ? edits.get(entry._id) : undefined;
		let next = edit ? edit(entry) : entry;
		if (Array.isArray(entry.children)) {
			next = { ...next, children: editByIds(entry.children, edits) };
		}
		return next;
	});
}

/** A node brought back as an `include`: its `mode`, `with` and `covers`
 * gone, its values kept where they are an `include`'s already. */
function asInclude(node: Record<string, unknown>): Record<string, unknown> {
	const {
		values,
		mode: _mode,
		intent: _intent,
		with: _with,
		covers: _covers,
		...rest
	} = node;
	const back: Record<string, unknown> = { ...rest, intent: "include" };
	if (values !== undefined && actsAsInclude(node)) back.values = values;
	return back;
}

/**
 * The stored value with a replacement saved (ADR-0033): the run's first node
 * a `replace` with `mode` and `with` — and `covers` naming the others, in
 * reading order, where there are others — and every other node an `exclude`
 * with `itemWithChildren`, so a reader ignoring `covers` leaves it out all
 * the same. Values the `replace` cannot hold go ({@link losesValues}).
 *
 * `previous` is the run as it stood before an edit: a node it held that the
 * draft no longer does comes back as an `include`.
 */
export function withReplacement(
	value: unknown,
	draft: ReplacementDraft,
	previous: readonly string[] = [],
): unknown[] {
	const [first, ...covers] = draft.ids;
	const mode: ManipulationMode =
		covers.length > 0 ? "itemWithChildren" : draft.mode;
	const edits = new Map<
		string,
		(node: Record<string, unknown>) => Record<string, unknown>
	>();
	for (const id of previous) {
		if (!draft.ids.includes(id)) edits.set(id, asInclude);
	}
	edits.set(first, (node) => {
		const {
			values,
			mode: _mode,
			intent: _intent,
			with: _with,
			covers: _covers,
			...rest
		} = node;
		const replaced: Record<string, unknown> = {
			...rest,
			intent: "replace",
			mode,
		};
		if (draft.with) replaced.with = draft.with;
		if (covers.length > 0) replaced.covers = covers;
		if (values !== undefined && !losesValues(node, mode)) {
			replaced.values = values;
		}
		return replaced;
	});
	for (const id of covers) {
		edits.set(id, (node) => {
			const {
				values: _values,
				mode: _mode,
				intent: _intent,
				with: _with,
				covers: _covers,
				...rest
			} = node;
			return { ...rest, intent: "exclude", mode: "itemWithChildren" };
		});
	}
	return editByIds(value, edits);
}

/** The stored value with a replacement undone: every node of its run an
 * `include` again (User Story 19). The editor has asked first. */
export function withoutReplacement(
	value: unknown,
	ids: readonly string[],
): unknown[] {
	return editByIds(value, new Map(ids.map((id) => [id, asInclude])));
}

/**
 * The Contents a replacement stands for, in reading order, each with its Pin
 * — what the reference Adapter's `previewReplacement` is told it covers. A
 * host has no use for `_id`s; it renders an NA-Vermerk from the Contents.
 */
export function replacedContents(
	rows: readonly ManipulationRowLike[],
	ids: readonly string[],
): ManipulationReplacement[] {
	const at = indexById(rows);
	const contents: ManipulationReplacement[] = [];
	for (const id of ids) {
		const index = at.get(id);
		if (index === undefined) continue;
		const node = rows[index].reference;
		const content = nodeKey(node, "id");
		if (typeof content !== "string") continue;
		const pin = nodeKey(node, "pin");
		contents.push(
			typeof pin === "string" && pin !== ""
				? { id: content, pin }
				: { id: content },
		);
	}
	return contents;
}

/**
 * Whether a row offers editing its Reference Spec values — the Spec its
 * target's Blueprint chooses (ADR-0008, amended), a law's `verlegerdaten`
 * (contenthub ADR 0007): a document root, while it acts as an `include`.
 * Below the top level a node's own data is its annotation instead
 * ({@link annotatable}).
 */
export function referenceValuesEditable(row: ManipulationRowLike): boolean {
	return row.depth === 0 && actsAsInclude(row.reference);
}

/**
 * Whether a row offers "editorial details" — the Field's `annotation_spec`,
 * an `annotate` node's values (ADR-0033): a node below the top level the
 * Title keeps, an `include` or an `annotate`. A node left out or replaced has
 * nothing printed to annotate; a `childrenOnly` one holds an `include`'s
 * values, which an annotation would replace. Whether the Field has an
 * `annotation_spec` at all is the caller's to ask.
 */
export function annotatable(row: ManipulationRowLike): boolean {
	if (row.depth === 0) return false;
	const intent = nodeKey(row.reference, "intent");
	return intent === "include" || intent === "annotate";
}

/**
 * The stored value with editorial details saved on the node at `path`
 * (ADR-0033), `values` as the drawer handed them back:
 *
 * - at least one value left once Unset is stripped (ADR-0021): the node is
 *   an `annotate` holding exactly those values — an `include`'s Reference
 *   Spec values it held before give way, an `annotate` holding the
 *   annotation Spec's alone;
 * - none: an `annotate` goes back to an `include` without values, and an
 *   `include` stays as it was — saving an empty drawer on it annotates
 *   nothing.
 */
export function withAnnotationAt(
	value: unknown,
	path: readonly number[],
	values: Record<string, unknown>,
): unknown[] {
	const canonical = canonicalValue(values);
	return editAt(value, path, (node) => {
		const { values: _values, intent, ...rest } = node;
		if (isPlainObject(canonical)) {
			return { ...rest, intent: "annotate", values: canonical };
		}
		if (intent !== "annotate") return node;
		return { ...rest, intent: "include" };
	});
}

/** An `annotate` node's annotation — its values — or `undefined` for any
 * other node, or one holding none. */
export function annotationOf(
	node: object,
): Record<string, unknown> | undefined {
	const values = nodeKey(node, "values");
	return nodeKey(node, "intent") === "annotate" && isPlainObject(values)
		? values
		: undefined;
}

/**
 * The Content a `replace` node puts in its own place — its `with`'s `id`
 * (ADR-0033) — or `undefined` for any other node, and for a `with` too
 * malformed to name one: read mode draws what is stored, never refuses it.
 */
export function replacementContentId(node: object): string | undefined {
	if (nodeKey(node, "intent") !== "replace") return undefined;
	const replacement = nodeKey(node, "with");
	return isPlainObject(replacement) &&
		typeof replacement.id === "string" &&
		replacement.id !== ""
		? replacement.id
		: undefined;
}

/** Whether a node is a Gap: it holds no Pin — nothing was In Force to pin it
 * to (User Story 3). */
export function isGap(node: object): boolean {
	const pin = nodeKey(node, "pin");
	return typeof pin !== "string" || pin === "";
}

/**
 * What a counter above the tree counts (User Story 30, core's "Operationen"
 * view): the left-out, replaced, annotated, Gap and outdated nodes — each the
 * mark of the same kind a row shows ({@link manipulationMarks}).
 */
export type ManipulationCounter =
	| "exclude"
	| "replace"
	| "annotate"
	| "gap"
	| "outdated";

/** The counters, in the order the tree shows them. */
export const MANIPULATION_COUNTERS: readonly ManipulationCounter[] = [
	"exclude",
	"replace",
	"annotate",
	"gap",
	"outdated",
];

/**
 * Whether `counter` counts a node: by the node's own mark, never by an
 * ancestor's — a paragraph inside a left-out section is greyed, not left out
 * itself, and counting it would make one Intent a hundred. A replacement's
 * covered nodes are `exclude`s (ADR-0033) and count as left out, as their
 * marks say. `outdated` is what the reference Adapter's `outdatedPins`
 * answered, `null` without it.
 */
export function countedBy(
	counter: ManipulationCounter,
	node: object,
	outdated: ReadonlyMap<string, string> | null,
): boolean {
	switch (counter) {
		case "gap":
			return isGap(node);
		case "outdated":
			return isOutdatedPin(outdated, node);
		default:
			return nodeKey(node, "intent") === counter;
	}
}

/** How many nodes each counter counts, in one walk of the rows. */
export function manipulationCounts(
	rows: readonly ManipulationRowLike[],
	outdated: ReadonlyMap<string, string> | null,
): Record<ManipulationCounter, number> {
	const counts: Record<ManipulationCounter, number> = {
		exclude: 0,
		replace: 0,
		annotate: 0,
		gap: 0,
		outdated: 0,
	};
	for (const row of rows) {
		for (const counter of MANIPULATION_COUNTERS) {
			if (countedBy(counter, row.reference, outdated)) counts[counter] += 1;
		}
	}
	return counts;
}

/**
 * The rows a counter's filter shows: every row `keep` answers for, and the
 * ancestors that place it — nothing else, in tree order. A row keeps its
 * `key` and `path`, so an action on it edits the stored value where the row
 * sits; its `height` is measured again in what is kept, so a row whose branch
 * was filtered away offers nothing to fold.
 *
 * One walk with the ancestors on a stack: a kept row keeps its ancestors up
 * to the first one already kept, which keeps the rest.
 */
export function filteredManipulationRows<
	T extends Pick<FlatReference, "depth" | "height">,
>(rows: readonly T[], keep: (row: T) => boolean): T[] {
	const kept = new Array<boolean>(rows.length).fill(false);
	const stack: number[] = [];
	rows.forEach((row, index) => {
		while (
			stack.length > 0 &&
			rows[stack[stack.length - 1]].depth >= row.depth
		) {
			stack.pop();
		}
		if (keep(row)) {
			kept[index] = true;
			for (let at = stack.length - 1; at >= 0 && !kept[stack[at]]; at--) {
				kept[stack[at]] = true;
			}
		}
		stack.push(index);
	});
	const shown = rows.filter((_, index) => kept[index]);
	// Heights in what is kept: each row raises its ancestors' to its depth
	// below them.
	const heights = shown.map(() => 0);
	const above: number[] = [];
	shown.forEach((row, index) => {
		while (
			above.length > 0 &&
			shown[above[above.length - 1]].depth >= row.depth
		) {
			above.pop();
		}
		for (const at of above) {
			heights[at] = Math.max(heights[at], row.depth - shown[at].depth);
		}
		above.push(index);
	});
	return shown.map((row, index) =>
		row.height === heights[index] ? row : { ...row, height: heights[index] },
	);
}
