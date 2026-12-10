// src/schema/row-array.ts
import { type ZodTypeAny, z } from "zod";
import type {
	ComposeChildrenSchema,
	HeldRecord,
	MintIdsContext,
} from "./plugin";
import { mintRowIds, RowZodArray, rowIdSchema, rowRecords } from "./row-ids";
import type { Field } from "./types";

/** The two caps every row-array type offers. Named once so a Group and a
 * Virtual Table cannot drift into spelling them differently. */
export interface RowArrayCaps {
	/** Fewest rows the Field accepts. */
	min_items?: number;
	/** Most rows the Field accepts. */
	max_items?: number;
}

/**
 * The settings schema of {@link RowArrayCaps}: a cap is a whole number of
 * rows, zero or more. Strict, so a type whose settings are the caps alone —
 * a Group's — can use it as its `settingsSchema` as it stands; a type with
 * more settings `.extend()`s it.
 */
export const rowArrayCapsSchema = z
	.object({
		min_items: z.number().int().nonnegative().optional(),
		max_items: z.number().int().nonnegative().optional(),
	})
	.strict();

/**
 * The Zod type shared by every Field that holds **an array of rows all shaped
 * alike** — `group` and `virtual_table`. The two differ in how a row is
 * *edited* (stacked forms against a table) and in where the row's Fields may
 * come from (a Virtual Table's may be a linked Blueprint, ADR-0017), but the
 * value they produce is the same shape, so the rule that validates it lives in
 * one place.
 *
 * A row is the object `children` describes, composed through
 * `composeChildren` (ADR-0007), so a required Field in row 2 blocks submit and
 * reports at `authors.1.name` — the very path the renderer registers it under.
 *
 * `passthrough`, because a stored row carries more than the Spec edits — a
 * backend id most obviously — and validating rows must not start pruning them
 * on submit.
 *
 * `children != null` is "resolved" here, the same rule `resolveSpec()` and the
 * renderer read — not `children.length`, so an empty Blueprint resolved into
 * an empty array counts as resolved rather than falling back. The two agree
 * anyway on what they accept: an object schema with no keys, passed through,
 * takes exactly the rows an opaque record does.
 *
 * Unresolved, or called without `composeChildren` (both public API: a Consumer
 * may call `toZodType` with a Field alone, and a linked Row Spec a Consumer
 * never resolved has no children), the row stays the opaque record it always
 * was. Rejecting values on that path would fail a form over Fields fieldkit
 * was never told about.
 *
 * Every row carries an `_id` either way (ADR-0023): fieldkit's own key, not a
 * Field's, so it is required whether or not the row's Fields are known — and
 * unique within the array, `duplicate_id` at each repeat (`RowZodArray`).
 */
export function rowArrayZodType(
	field: Field<RowArrayCaps>,
	composeChildren?: ComposeChildrenSchema,
): ZodTypeAny {
	const children = field.children;

	const row = (
		composeChildren && children != null
			? composeChildren(children)
			: z.object({})
	)
		.extend({ _id: rowIdSchema })
		.passthrough();

	return RowZodArray.of(cappedRows(z.array(row), field.settings));
}

/**
 * An array of rows with {@link RowArrayCaps} applied: fewer than `min_items`
 * is Zod's `too_small`, more than `max_items` its `too_big` — `too_small` and
 * `too_many_items` in stored data. Shared by every type offering the caps, a
 * Blocks Field's included (ADR-0032), so none can read them differently.
 */
export function cappedRows<T extends ZodTypeAny>(
	rows: z.ZodArray<T>,
	caps: RowArrayCaps | null | undefined,
): z.ZodArray<T> {
	const { min_items, max_items } = caps ?? {};
	let schema = rows;
	if (min_items !== undefined) schema = schema.min(min_items);
	if (max_items !== undefined) schema = schema.max(max_items);
	return schema;
}

/** The `mintIds` every row-array type shares: each row gets its `_id`, and
 * its children — when the Field has them — theirs (ADR-0023). */
export function mintRowArrayIds(
	field: Field<RowArrayCaps>,
	value: unknown,
	context: MintIdsContext,
): unknown {
	return mintRowIds(value, context, () => field.children ?? undefined);
}

/**
 * The `records` of a row-array type: each row, against `children` — none
 * while a linked Row Spec is unresolved. Shared by `group` and
 * `virtual_table`.
 */
export function rowArrayRecords(
	field: Field<RowArrayCaps>,
	value: unknown,
): HeldRecord[] {
	return rowRecords(value, () => field.children ?? undefined);
}
