// src/schema/condition.ts
//
// The one evaluator of a Field's `config.condition` (ADR-0032): whether a
// Field applies, read from one sibling's value in the same record. The form,
// read mode, `validateValue`, `texts` and the Zod builder all ask it, so none
// of them can disagree about what a Condition means. Zero React: the renderer
// calls it with watched form values.

import type { Field, FieldCondition } from "./types";
import { canonicalValue, isPlainObject, isUnset } from "./unset";
import { fieldHoldsValue } from "./zod-builder";

/** The five operators a Condition may name (ADR-0032). */
export const CONDITION_OPERATORS: readonly FieldCondition["operator"][] = [
	"eq",
	"neq",
	"in",
	"not_in",
	"exists",
];

/**
 * The value-holding types a Condition may still not read (ADR-0032): their
 * value is no scalar to compare, so the Condition reading one would compare
 * rows, a tree or a document. Named, not derived from a plugin's shape: they
 * are ADR-0032's six words, which Go's list is to repeat (ADR-0018).
 */
export const CONDITION_CONTAINER_TYPES: ReadonlySet<string> = new Set([
	"group",
	"virtual_table",
	"blocks",
	"fieldset",
	"reference",
	"rich_text",
]);

/** Whether a Condition may read a Field's value: neither a Marker nor a
 * container. */
export function controlsCondition(field: Field): boolean {
	return (
		fieldHoldsValue(field) && !CONDITION_CONTAINER_TYPES.has(field.field_type)
	);
}

/** The Field's Condition, or `undefined` for none — Unset (ADR-0021), or not
 * an object at all. The latter is no Condition its type allows, and Go's
 * strict decoding refuses it (`DecodeSpec`); read here, it is ignored, as it
 * always was. */
export function conditionOf(field: Field): Record<string, unknown> | undefined {
	const condition = canonicalValue(field.config?.condition);
	return isPlainObject(condition) ? condition : undefined;
}

/**
 * Whether a Field applies by its Condition (ADR-0032): `true` without one,
 * else whether its operator holds against the controlling sibling's value in
 * `record` — and whether that sibling applies itself. A controlling Field that
 * is `hidden`, or whose own Condition does not hold, makes this one not apply
 * either: Conditions chain.
 *
 * - `record` holds the values of the Field's record: the data's root, a row,
 *   a Block, a Fieldset's record or a Reference's values. They are read in
 *   canonical form, so raw form values do (`""` is Unset).
 * - `fields` is that record's Fields, Markers and all: a Tab is no boundary,
 *   and two Fields on different Tabs are siblings.
 * - The Field's own `hidden` is not read: a caller asking whether a Field is
 *   shown checks that beside this.
 *
 * What `validateSpec` refuses is answered without throwing, so a draft still
 * renders: a controlling Field that is no sibling, or one holding no scalar
 * (a Marker, a container), reads as Unset; an unknown operator is ignored, as
 * every Condition was before ADR-0032; and a cycle stops where it closes, so
 * every Field on it applies exactly when every operator on it holds, from
 * whichever Field the walk starts.
 */
export function conditionHolds(
	field: Field,
	record: unknown,
	fields: readonly Field[],
): boolean {
	const values = isPlainObject(record) ? record : {};
	const visiting = new Set<Field>([field]);
	let current = field;
	for (;;) {
		const condition = conditionOf(current);
		if (!condition) return true;
		const controller = siblingNamed(fields, condition.field);
		const value =
			controller && controlsCondition(controller)
				? canonicalValue(values[controller.config.api_accessor])
				: undefined;
		if (!operatorHolds(condition.operator, value, condition.value)) {
			return false;
		}
		if (!controller) return true;
		if (controller.config.hidden) return false;
		// The cycle closes: every operator on it has been read.
		if (visiting.has(controller)) return true;
		visiting.add(controller);
		current = controller;
	}
}

function siblingNamed(
	fields: readonly Field[],
	accessor: unknown,
): Field | undefined {
	if (typeof accessor !== "string") return undefined;
	return fields.find(
		(f) => isPlainObject(f?.config) && f.config.api_accessor === accessor,
	);
}

/** ADR-0032's table. `value` is the controlling value, canonical: Unset is
 * `undefined`. An unknown operator holds — it is ignored. */
function operatorHolds(
	operator: unknown,
	value: unknown,
	expected: unknown,
): boolean {
	switch (operator) {
		case "eq":
			return isScalar(value) && value === expected;
		case "neq":
			return !(isScalar(value) && value === expected);
		case "in":
			return inList(value, expected);
		case "not_in":
			return !inList(value, expected);
		case "exists":
			return !isUnset(value);
		default:
			return true;
	}
}

/** `in`: the controlling value is one of `expected`'s items — or, for a
 * list-valued controlling Field (`checkboxes`, `list`), one of its items is. */
function inList(value: unknown, expected: unknown): boolean {
	if (!Array.isArray(expected)) return false;
	const items = Array.isArray(value) ? value : [value];
	return items.some(
		(item) => isScalar(item) && expected.some((e) => e === item),
	);
}

/** A string, a number or a boolean: what a Condition compares (ADR-0032). */
export function isScalar(value: unknown): value is string | number | boolean {
	return (
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	);
}
