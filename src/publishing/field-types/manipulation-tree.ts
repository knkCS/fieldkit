import { ListTree } from "lucide-react";
import {
	addIssueToContext,
	type ParseInput,
	type ZodArray,
	ZodObject,
	type ZodRawShape,
	type ZodTypeAny,
	z,
} from "zod";
import { ManipulationTreeSettingsEditor } from "../../editor/field-settings/manipulation-tree-settings";
import {
	referenceDepthCeiling,
	referenceItemCap,
} from "../../schema/field-types/reference";
import type {
	ComposeChildrenSchema,
	FieldTypePlugin,
	HeldRecord,
	HeldSpec,
	MintIdsContext,
	SettingsRuleError,
	ValueContext,
	ValueEdge,
} from "../../schema/plugin";
import {
	type ReferenceSpecSettings,
	type ReferenceValuesSchema,
	referenceIdMinter,
	referenceSpecFor,
} from "../../schema/reference";
import {
	eachTreeNode,
	REFERENCE_SPEC_PIN,
	type ReferenceTreeCaps,
	ReferenceTreeZodArray,
	referenceHeldSpecs,
	referenceSettingsRules,
	referenceSpecSettingsShape,
	referenceValuesSchema,
} from "../../schema/reference-plugin";
import { referenceValuesZodType } from "../../schema/reference-spec";
import { rowIdSchema } from "../../schema/row-ids";
import type { Field } from "../../schema/types";
import { isPlainObject } from "../../schema/unset";
import { ReferenceCell } from "../../table/cells/reference-cell";
import { ManipulationTreeField } from "../fields/manipulation-tree-field";
import { ManipulationTreeRead } from "../fields/manipulation-tree-read";

/**
 * What a node of a Manipulation Tree does with the Content it names — the
 * edge kind it yields in the Content Graph (contenthub ADR 0009):
 *
 * - `include` — pulls the Content into the Title, its `values` following the
 *   Field's Reference Spec as a Reference's do;
 * - `exclude` — leaves it out;
 * - `replace` — puts `with` in its place;
 * - `annotate` — keeps it, with `values` following the node-level Reference
 *   Spec, `annotation_spec` (contenthub ADR 0007's `redtitel`).
 *
 * What an intent *does* to a Title is contenthub's manipulation engine; fieldkit
 * holds only its shape. A later intent is a Catalogue that grows (ADR-0019): a
 * value once refused as `invalid_value` becomes valid.
 */
export const MANIPULATION_INTENTS = [
	"include",
	"exclude",
	"replace",
	"annotate",
] as const;

export type ManipulationIntent = (typeof MANIPULATION_INTENTS)[number];

/**
 * How much of its branch an `exclude` or a `replace` node takes (ADR-0033) —
 * core's and knkboor/general's names, so migrating maps one to one:
 *
 * - `itemWithChildren` — the node and its branch; the default when `mode` is
 *   absent, so a node stored before modes reads as it always did;
 * - `itemOnly` — the node alone: an `exclude`'s children move up into its
 *   place, a `replace` keeps them;
 * - `childrenOnly` — the node stays and counts as included — it holds
 *   Reference Spec `values` and yields an `include` edge — while its children
 *   are left out, or replaced by `with` as one.
 *
 * An `include` or `annotate` holds none: a `mode` there is `invalid_value`.
 */
export const MANIPULATION_MODES = [
	"itemWithChildren",
	"itemOnly",
	"childrenOnly",
] as const;

export type ManipulationMode = (typeof MANIPULATION_MODES)[number];

/**
 * Where a node came from (ADR-0033): `toc` — expanded from a Content's table
 * of contents, excluded rather than deleted, so that a re-expansion does not
 * bring it back as new — or `manual`, placed by an Author. Absent says
 * nothing; under a document root it is read as `toc`.
 */
export const MANIPULATION_ORIGINS = ["toc", "manual"] as const;

export type ManipulationOrigin = (typeof MANIPULATION_ORIGINS)[number];

/** The Content a `replace` node puts in its target's place: a Content id and
 * its Pin, as a Reference names one. */
export interface ManipulationReplacement {
	id: string;
	pin?: string;
}

/**
 * One node of a Manipulation Tree: a Reference (ADR-0008, amended) —
 * `_id`, `id`, `pin`, `values`, `children` — with its `intent`, and a
 * `replace` node's `with`. Every node carries an `_id` unique across the whole
 * tree (ADR-0023). `values` belong to `include` and `annotate` nodes alone;
 * `with` to `replace` nodes alone.
 */
export interface ManipulationNode {
	_id: string;
	/** The Content the node names: the one included, excluded, replaced or
	 * annotated. */
	id: string;
	intent: ManipulationIntent;
	/** The Release of `id` the node is pinned to; absent for the Release In
	 * Force. */
	pin?: string;
	/** An `include` node's Reference Spec values, or an `annotate` node's
	 * node-level Reference Spec values, keyed by Accessor. */
	values?: Record<string, unknown>;
	/** What a `replace` node puts in `id`'s place. */
	with?: ManipulationReplacement;
	/** How much of its branch an `exclude` or `replace` takes; absent is
	 * `itemWithChildren`. */
	mode?: ManipulationMode;
	/** A `replace` standing for a run of nodes: the `_id`s of the run's other
	 * nodes in reading order (depth-first), each an `exclude` with
	 * `itemWithChildren` after it with no
	 * visible node between — the run may cross a parent's end — and none
	 * covered by two `replace`s. */
	covers?: string[];
	/** Where the node came from. */
	origin?: ManipulationOrigin;
	/** A `toc` node an Author moved by hand: re-expansion keeps it where it
	 * is. `true` only; absent when not moved. */
	moved?: true;
	children?: ManipulationNode[];
}

/**
 * A Manipulation Tree's settings: a Reference Field's — `blueprints` with
 * their linked Reference Specs, the embedded Reference Spec `spec`, and
 * `pin_mode` ({@link ReferenceSpecSettings}) — and the tree's two caps, plus:
 *
 * - `replacement_blueprints` — the Blueprints a `replace` node's `with` may
 *   name; advice for a picker, as `blueprints` is, never checked against a
 *   value (a value carries no Blueprint id).
 * - `annotation_spec` — the node-level Reference Spec: the Fields an
 *   `annotate` node's `values` follow, in the `reference_spec` Position.
 *   Embedded only; a per-Blueprint link, as `blueprints` has, would be a
 *   setting added beside it.
 */
export interface ManipulationTreeSettings extends ReferenceSpecSettings {
	replacement_blueprints?: string[];
	annotation_spec?: Field[];
	max_items?: number;
	max_depth?: number;
}

/** The segments of the node-level Reference Spec inside the settings. */
const ANNOTATION_SPEC = "annotation_spec";

function isIntent(value: unknown): value is ManipulationIntent {
	return (MANIPULATION_INTENTS as readonly unknown[]).includes(value);
}

function isMode(value: unknown): value is ManipulationMode {
	return (MANIPULATION_MODES as readonly unknown[]).includes(value);
}

/** Whether a node takes something out of the Title: an `exclude` or a
 * `replace`, whatever its mode. */
function removes(node: Record<string, unknown>): boolean {
	return node.intent === "exclude" || node.intent === "replace";
}

/** Whether a node counts as included though it is an `exclude` or a
 * `replace`: a `childrenOnly` one (ADR-0033). It holds an `include`'s values
 * and yields an `include` edge. */
function keepsItself(node: Record<string, unknown>): boolean {
	return removes(node) && node.mode === "childrenOnly";
}

/** The intent a node acts as: a `childrenOnly` `exclude` or `replace` an
 * `include` — for its values and its own edge — any other node its own. Go's
 * `valuesIntent`. */
function actsAs(node: Record<string, unknown>): unknown {
	return keepsItself(node) ? "include" : node.intent;
}

function isFieldShaped(value: unknown): boolean {
	return isPlainObject(value) && isPlainObject(value.config);
}

/** The node-level Reference Spec as stored: every entry that is a Field. */
function annotationFields(
	settings: ManipulationTreeSettings | null | undefined,
): Field[] {
	const spec = settings?.annotation_spec;
	return Array.isArray(spec) ? (spec.filter(isFieldShaped) as Field[]) : [];
}

/** Whether a string names something: not blank. */
function named(value: unknown): value is string {
	return typeof value === "string" && value.trim() !== "";
}

/**
 * One node, checked by its intent on the raw node whatever else it gets wrong
 * — as Go checks it: a `ZodObject` subclass rather than a refinement, which Zod
 * skips once any key fails (the precedent is `TargetValuesZodObject`).
 *
 * - a `replace` node without `with` is `required` there; any other node with
 *   one is `invalid_value` there;
 * - an `include` node's `values` follow the Reference Spec its target
 *   chooses — and so do a `childrenOnly` `exclude`'s or `replace`'s, which
 *   count as included — an `annotate` node's the node-level Reference Spec,
 *   and any other `exclude` or `replace` node holding some is
 *   `invalid_value` there;
 * - a `mode` (one of {@link MANIPULATION_MODES}) on an `include` or an
 *   `annotate` is `invalid_value` there, as is `covers` on anything but a
 *   `replace`. A `mode` outside the three is the shape's `invalid_value`
 *   already, and not reported twice.
 *
 * A node whose `intent` is not one of {@link MANIPULATION_INTENTS} is refused
 * at `intent`, and checked no further by intent — there is no branch to check
 * it against, as a Block naming no Block Type is not.
 */
class IntentZodObject<T extends ZodRawShape> extends ZodObject<T> {
	static of<T extends ZodRawShape>(
		object: ZodObject<T>,
		include: ReferenceValuesSchema,
		annotate: ZodTypeAny,
	): IntentZodObject<T> {
		const node = new IntentZodObject(object._def);
		node.include = include;
		node.annotate = annotate;
		return node;
	}

	include: ReferenceValuesSchema = z.unknown();
	annotate: ZodTypeAny = z.unknown();

	override _parse(input: ParseInput) {
		const result = super._parse(input);
		const { ctx } = this._processInputParams(input);
		const node = ctx.data;
		if (!isPlainObject(node) || !isIntent(node.intent)) return result;
		let failed = false;
		const issue = (path: string[], code: string, message: string) => {
			failed = true;
			addIssueToContext(ctx, {
				code: z.ZodIssueCode.custom,
				path,
				message,
				params: { code },
			});
		};
		if (!removes(node) && isMode(node.mode)) {
			issue(["mode"], "invalid_value", `An ${node.intent} takes no mode`);
		}
		if (node.intent !== "replace" && Array.isArray(node.covers)) {
			issue(["covers"], "invalid_value", "Only a replace covers nodes");
		}
		if (node.intent === "replace" && node.with === undefined) {
			issue(["with"], "required", "A replace names what replaces it");
		} else if (node.intent !== "replace" && node.with !== undefined) {
			issue(["with"], "invalid_value", "Only a replace holds with");
		}
		const values = this.valuesOf(node);
		if (values === "none") {
			if (node.values !== undefined) {
				issue(["values"], "invalid_value", `An ${node.intent} holds no values`);
			}
		} else if (values) {
			const checked = values.safeParse(node.values);
			if (!checked.success) {
				failed = true;
				for (const each of checked.error.issues) {
					addIssueToContext(ctx, { ...each, path: ["values", ...each.path] });
				}
			}
		}
		if (!failed) return result;
		const dirty = <R extends { status: string }>(r: R): R =>
			r.status === "valid" ? { ...r, status: "dirty" } : r;
		return result instanceof Promise ? result.then(dirty) : dirty(result);
	}

	/** The schema a node's `values` follow; `"none"` for an intent that holds
	 * none; `undefined` when it cannot be chosen (a target-chosen Reference
	 * Spec, and no target). */
	private valuesOf(
		node: Record<string, unknown>,
	): ZodTypeAny | "none" | undefined {
		switch (actsAs(node)) {
			case "include": {
				if (typeof this.include !== "function") return this.include;
				return typeof node.id === "string" && node.id
					? this.include({ id: node.id })
					: undefined;
			}
			case "annotate":
				return this.annotate;
			default:
				return "none";
		}
	}
}

/** A Manipulation Tree's node schema, `values` shaped per intent. */
function manipulationNodeSchema(
	include: ReferenceValuesSchema,
	annotate: ZodTypeAny,
): z.ZodType<ManipulationNode> {
	const node: z.ZodType<ManipulationNode> = z.lazy(
		() =>
			IntentZodObject.of(
				z.object({
					_id: rowIdSchema,
					id: z.string().min(1),
					intent: z.enum(MANIPULATION_INTENTS),
					pin: z.string().optional(),
					values: z.unknown(),
					with: z
						.object({ id: z.string().min(1), pin: z.string().optional() })
						.optional(),
					mode: z.enum(MANIPULATION_MODES).optional(),
					covers: z.array(z.string()).optional(),
					origin: z.enum(MANIPULATION_ORIGINS).optional(),
					moved: z.literal(true).optional(),
					children: z.array(node).optional(),
				}),
				include,
				annotate,
			) as unknown as z.ZodType<ManipulationNode>,
	);
	return node;
}

/** A node in reading order — depth-first, a node before its branch — with its
 * index path, its parent's place in that order (-1 for a root), and whether
 * it is visible: not left out by itself (an `exclude` or `replace` that is
 * not `childrenOnly`) nor by an ancestor (one whose branch goes with it: any
 * mode but `itemOnly`). */
interface ReadNode {
	node: Record<string, unknown>;
	path: (string | number)[];
	parent: number;
	visible: boolean;
}

/** What {@link coverRuns} reads off a tree. */
interface CoverRuns {
	order: ReadNode[];
	/** The paths of the failing `covers`, by index. */
	failures: (string | number)[][];
	/** Each run that holds, as its members' places in `order`: the `replace`
	 * first, then what it covers. */
	held: number[][];
	/** Each failing run, as the places of its `replace` and of the last node
	 * its `covers` names after it: the stretch an edit could make it hold
	 * over. */
	failing: [number, number][];
}

/**
 * The runs `covers` states (ADR-0033), checked across the whole tree: on each
 * `replace` whose `covers` is a list of strings, every entry must name — by
 * the first node holding that `_id` — an `exclude` with `itemWithChildren`
 * ({@link coverable}) after the previous member
 * of the run (the `replace` itself first) in reading order, with no visible
 * node between the two, and not one a `replace` earlier in reading order
 * already covers. A run may cross a parent's end: reading order runs on past
 * it. A failing run is one `invalid_value` at its `covers`, and covers
 * nothing. Go's `coversErrors`.
 */
function coverRuns(nodes: unknown[]): CoverRuns {
	const order: ReadNode[] = [];
	const at = new Map<string, number>();
	const read = (
		list: unknown[],
		prefix: (string | number)[],
		parent: number,
		hidden: boolean,
	) => {
		list.forEach((node, index) => {
			if (!isPlainObject(node)) return;
			const path = [...prefix, index];
			if (typeof node._id === "string" && !at.has(node._id)) {
				at.set(node._id, order.length);
			}
			const own = order.length;
			order.push({
				node,
				path,
				parent,
				visible: !hidden && !(removes(node) && !keepsItself(node)),
			});
			if (Array.isArray(node.children)) {
				read(
					node.children,
					[...path, "children"],
					own,
					hidden || (removes(node) && node.mode !== "itemOnly"),
				);
			}
		});
	};
	read(nodes, [], -1, false);

	// visibleBefore[k] — how many of order[0..k) are visible, so a stretch
	// between two members is checked in constant time.
	const visibleBefore = [0];
	for (const entry of order) {
		visibleBefore.push(
			visibleBefore[visibleBefore.length - 1] + (entry.visible ? 1 : 0),
		);
	}
	const covered = new Set<string>();
	const failures: (string | number)[][] = [];
	const held: number[][] = [];
	const failing: [number, number][] = [];
	order.forEach(({ node, path }, index) => {
		const covers = node.covers;
		if (node.intent !== "replace" || !Array.isArray(covers)) return;
		if (!covers.every((id) => typeof id === "string")) return;
		const members = [index];
		let previous = index;
		const holds = covers.every((id: string) => {
			const next = at.get(id);
			if (
				next === undefined ||
				next <= previous ||
				!coverable(order[next].node) ||
				covered.has(id) ||
				visibleBefore[next] - visibleBefore[previous + 1] > 0
			) {
				return false;
			}
			members.push(next);
			previous = next;
			return true;
		});
		if (holds) {
			for (const id of covers) covered.add(id);
			held.push(members);
		} else {
			failures.push([...path, "covers"]);
			let last = index;
			for (const id of covers) {
				const next = at.get(id as string);
				if (next !== undefined && next > last) last = next;
			}
			failing.push([index, last]);
		}
	});
	return { order, failures, held, failing };
}

/** The paths of the failing `covers` ({@link coverRuns}), by index — what the
 * value rule reports, and what the editor asks before it offers an edit. */
export function coversFailures(nodes: unknown[]): (string | number)[][] {
	return coverRuns(nodes).failures;
}

/**
 * The `_id`s of the nodes an edit could break a run through: each node
 * between two members of a holding run in reading order — which must stay
 * hidden for the run to hold — and every ancestor of one, whose branch goes
 * with it. A failing run's whole stretch counts too, up to the last node its
 * `covers` names: hiding a node there can make it hold, and then claim a node
 * a later run covers, which breaks that one. A holding run's members are not
 * among them unless they also lie in another run's stretch. Editing any other
 * node's Intent or mode cannot change what a stretch shows, so its result
 * keeps every run.
 */
export function coverStretchReach(nodes: unknown[]): Set<string> {
	const { order, held, failing } = coverRuns(nodes);
	const reach = new Set<number>();
	const add = (from: number, to: number, skip: ReadonlySet<number>) => {
		for (let index = from + 1; index < to; index++) {
			if (skip.has(index)) continue;
			for (let at = index; at >= 0 && !reach.has(at); at = order[at].parent) {
				reach.add(at);
			}
		}
	};
	for (const members of held) {
		add(members[0], members[members.length - 1], new Set(members));
	}
	for (const [from, to] of failing) add(from, to, new Set());
	const ids = new Set<string>();
	for (const index of reach) {
		const id = order[index].node._id;
		if (typeof id === "string") ids.add(id);
	}
	return ids;
}

/** Whether a node may be a run's covered member: an `exclude` with
 * `itemWithChildren` (ADR-0033), `mode` absent or stated, so that a reader
 * ignoring `covers` leaves it out with its branch all the same. */
function coverable(node: Record<string, unknown>): boolean {
	return (
		node.intent === "exclude" &&
		(node.mode === undefined || node.mode === "itemWithChildren")
	);
}

/** A Manipulation Tree's array: a Reference Tree's rules, and the runs its
 * `covers` state ({@link coversFailures}) — checked on the raw value whatever
 * else it gets wrong, as Go checks them. */
class ManipulationTreeZodArray<
	T extends ZodTypeAny,
> extends ReferenceTreeZodArray<T> {
	static of<T extends ZodTypeAny>(
		array: ZodArray<T>,
		caps: ReferenceTreeCaps,
	): ManipulationTreeZodArray<T> {
		const tree = new ManipulationTreeZodArray(array._def);
		tree.caps = caps;
		return tree;
	}

	override _parse(input: ParseInput) {
		const result = super._parse(input);
		const { ctx } = this._processInputParams(input);
		if (!Array.isArray(ctx.data)) return result;
		const failures = coversFailures(ctx.data);
		if (failures.length === 0) return result;
		for (const path of failures) {
			addIssueToContext(ctx, {
				code: z.ZodIssueCode.custom,
				path,
				message: "A replace covers a run of excluded nodes after it",
				params: { code: "invalid_value" },
			});
		}
		const dirty = <R extends { status: string }>(r: R): R =>
			r.status === "valid" ? { ...r, status: "dirty" } : r;
		return result instanceof Promise ? result.then(dirty) : dirty(result);
	}
}

/** The edge a Content and its Pin make, of a kind. */
function edgeTo(
	kind: string,
	id: unknown,
	pin: unknown,
	segments: string[],
): ValueEdge | undefined {
	if (!named(id)) return undefined;
	const target: ValueEdge["target"] = { content: id };
	if (named(pin)) target.pin = pin;
	return { kind, target, segments };
}

/**
 * A Manipulation Tree's edges (contenthub ADR 0009): one per node, of its
 * intent's kind — `include`, `exclude`, `replace`, `annotate` — at the node's
 * path, carrying its target and Pin; and a `replace` node's `with`, the Content
 * the Title then holds in its target's place, as an `include` edge at the
 * node's path plus `with`. A `childrenOnly` `exclude` or `replace` keeps its
 * own Content, so its own edge is an `include` (ADR-0033); its children yield
 * what their own intents say, and a run's covered nodes, being `exclude`s,
 * `exclude` edges. A node whose intent is none of the four yields none. Go's
 * `manipulationTreeEdges`.
 */
export function manipulationTreeEdges(value: unknown): ValueEdge[] {
	const edges: ValueEdge[] = [];
	eachTreeNode(value, (node, segments) => {
		if (!isIntent(node.intent)) return;
		const own = edgeTo(actsAs(node) as string, node.id, node.pin, segments);
		if (own) edges.push(own);
		if (node.intent === "replace" && isPlainObject(node.with)) {
			const replacement = edgeTo("include", node.with.id, node.with.pin, [
				...segments,
				"with",
			]);
			if (replacement) edges.push(replacement);
		}
	});
	return edges;
}

/** The Fields one node's `values` follow — `undefined` when not known. */
function nodeValuesSpec(
	node: Record<string, unknown>,
	settings: ManipulationTreeSettings | null | undefined,
	context?: ValueContext,
): Field[] | undefined {
	if (node.intent === "annotate") return annotationFields(settings);
	if (node.intent !== "include" && !keepsItself(node)) return undefined;
	const blueprint =
		typeof node.id === "string"
			? context?.targetBlueprint?.(node.id)
			: undefined;
	return referenceSpecFor(settings, blueprint);
}

/** A Manipulation Tree's records: each `include` node's values — and a
 * `childrenOnly` `exclude`'s or `replace`'s — against its Reference Spec, each `annotate` node's against the node-level one — for
 * `texts()` and `edges()`. Go's `manipulationTreeRecords`. */
export function manipulationTreeRecords(
	field: Field<ManipulationTreeSettings>,
	value: unknown,
	context?: ValueContext,
): HeldRecord[] {
	const records: HeldRecord[] = [];
	eachTreeNode(value, (node, segments) => {
		if (!isPlainObject(node.values)) return;
		const fields = nodeValuesSpec(node, field.settings, context);
		if (!fields?.length) return;
		records.push({
			fields,
			record: node.values,
			segments: [...segments, "values"],
		});
	});
	return records;
}

/** The `mintIds` of a Manipulation Tree (ADR-0023): every node at every level
 * given an `_id` where it needs one — unique across the whole tree — and its
 * `values` minted into where their Spec is known. Nothing else is normalised:
 * no stored shape of this type predates `_id`. The value itself when nothing
 * changed. */
export function mintManipulationTree(
	field: Field<ManipulationTreeSettings>,
	value: unknown,
	context: MintIdsContext,
): unknown {
	if (!Array.isArray(value)) return value;
	const ensureId = referenceIdMinter(context.fresh);
	const mintNodes = (nodes: unknown[]): unknown[] => {
		let changed = false;
		const next = nodes.map((node) => {
			if (!isPlainObject(node)) return node;
			let minted: Record<string, unknown> = node;
			const id = ensureId(node._id);
			if (id !== undefined) minted = { ...minted, _id: id };
			const spec = nodeValuesSpec(node, field.settings);
			if (spec?.length && minted.values !== undefined) {
				const values = context.mintChildren(spec, minted.values);
				if (values !== minted.values) minted = { ...minted, values };
			}
			if (Array.isArray(minted.children)) {
				const children = mintNodes(minted.children);
				if (children !== minted.children) minted = { ...minted, children };
			}
			if (minted !== node) changed = true;
			return minted;
		});
		return changed ? next : nodes;
	};
	return mintNodes(value);
}

/** The Specs a Manipulation Tree holds in its settings: a Reference Field's
 * (`spec`, each linked one) and the node-level `annotation_spec` — all in the
 * `reference_spec` Position (ADR-0022). */
export function manipulationTreeHeldSpecs(field: Field): HeldSpec[] {
	const held = referenceHeldSpecs(field);
	const spec = isPlainObject(field.settings)
		? field.settings[ANNOTATION_SPEC]
		: undefined;
	if (Array.isArray(spec) && spec.length > 0 && spec.every(isFieldShaped)) {
		held.push({
			segments: ["settings", ANNOTATION_SPEC],
			fields: spec as Field[],
			position: "reference_spec",
		});
	}
	return held;
}

/** A Reference Field's settings rules, and a node-level Reference Spec that is
 * a list but not of Fields — `invalid_setting` at the list. */
export function manipulationTreeSettingsRules(
	field: Field,
): SettingsRuleError[] {
	const errors = referenceSettingsRules(field);
	const spec = isPlainObject(field.settings)
		? field.settings[ANNOTATION_SPEC]
		: undefined;
	if (Array.isArray(spec) && spec.length > 0 && !spec.every(isFieldShaped)) {
		errors.push({
			segments: ["settings", ANNOTATION_SPEC],
			code: "invalid_setting",
			message: "The node-level Reference Spec is not a list of Fields",
		});
	}
	return errors;
}

/**
 * `manipulation_tree` — a Title's composition (contenthub ADRs 0007, 0009): a
 * Reference Tree whose every node says what it does with the Content it names
 * — include, exclude, replace or annotate ({@link MANIPULATION_INTENTS}) — and,
 * for an exclude or a replace, how much of its branch ({@link
 * MANIPULATION_MODES}); a replace may stand for a run of nodes (`covers`), and
 * a node records its `origin` and whether it was `moved` (ADR-0033).
 * It shares the Reference Tree's rules: every node carries an `_id` unique
 * across the tree, `max_items` counts every node, `max_depth` the levels, and
 * Compare and Merge go per node by `_id`, a node's parent and position counting
 * as its fields (ADR-0023) — `mode`, `covers`, `origin` and `moved` among
 * them.
 *
 * Its editor is {@link ManipulationTreeField}, built on the Reference Tree's
 * control (#486): adding a Content — with its table of contents where the
 * reference Adapter offers `toc` — inserting it at a place and depth, its
 * marks, Pins and delete; {@link ManipulationTreeRead} draws the same tree in
 * read mode, and {@link ManipulationTreeSettingsEditor} configures it in the
 * spec editor's panel (#494). Applying the intents for a Title's output stays contenthub's. A
 * Consumer still attaches its own `fieldComponent` by spreading the plugin
 * (`{ ...manipulationTreePlugin, fieldComponent: Mine }`).
 */
export const manipulationTreePlugin: FieldTypePlugin<ManipulationTreeSettings> =
	{
		id: "manipulation_tree",
		name: "Manipulation tree",
		description: "What a Title includes, leaves out, replaces and annotates",
		icon: ListTree,
		category: "reference",

		fieldComponent: ManipulationTreeField,
		readComponent: ManipulationTreeRead,
		// A count of nodes at every level, as a Reference Tree's cell counts
		// References.
		cellComponent:
			ReferenceCell as FieldTypePlugin<ManipulationTreeSettings>["cellComponent"],

		toZodType(
			field: Field<ManipulationTreeSettings>,
			composeChildren?: ComposeChildrenSchema,
			context?: ValueContext,
		) {
			const label = field.config.name;
			const node = manipulationNodeSchema(
				referenceValuesSchema(field.settings, composeChildren, context),
				referenceValuesZodType(
					annotationFields(field.settings),
					composeChildren,
				),
			);
			const array = field.config.required
				? z.array(node).min(1, `${label} is required`)
				: z.array(node);
			return ManipulationTreeZodArray.of(array, {
				label,
				maxItems: referenceItemCap(field.settings),
				depthCeiling: referenceDepthCeiling(field.settings),
			});
		},

		settingsSchema: z
			.object({
				...referenceSpecSettingsShape,
				replacement_blueprints: z.array(z.string()).optional(),
				annotation_spec: z.array(z.unknown()).optional(),
				max_items: z.number().int().nonnegative().optional(),
				max_depth: z.number().int().nonnegative().optional(),
			})
			.strict(),

		// No text of its own — a node's is its values', reached through
		// `records`. Each `blueprints` entry's linked Reference Spec is a Pin,
		// as a Reference Field's is.
		catalogue: { since: "0.18.0", hasText: false, pins: [REFERENCE_SPEC_PIN] },

		defaultSettings: { blueprints: [], pin_mode: "none", spec: [] },

		defaultValue: () => [],

		mintIds: mintManipulationTree,
		edges: (_field, value) => manipulationTreeEdges(value),
		records: manipulationTreeRecords,
		settingsRules: manipulationTreeSettingsRules,
		// A Reference Field's settings editor and the tree's two settings
		// beside it (configure-a-manipulation-tree-field).
		settingsComponent: ManipulationTreeSettingsEditor,
		heldSpecs: manipulationTreeHeldSpecs,

		consumers: ["blueprint"],
		positions: ["root"],
	};
