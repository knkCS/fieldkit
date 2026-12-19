// src/renderer/condition-record.tsx
//
// The record a Field is rendered in, for its Condition (ADR-0032): whether a
// Field applies is read from a sibling's value in the same record — the
// form's root, a Group or Virtual Table row, a Block, a Fieldset's record or
// a Reference's values. The record's provider answers it for every Field it
// renders, and `FieldComponent`, read mode and the field search ask it beside
// `config.hidden`, so a Field whose Condition does not hold is treated
// exactly as a hidden one is (#223 D4).
//
// The answer comes from `/schema`'s `conditionHolds` alone — the same
// evaluator `validateValue`, `texts` and the form's Zod schema ask — so the
// form cannot show a Field its own schema does not require, or the reverse.

import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
} from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { isComputedField } from "../schema/computed";
import { conditionHolds, conditionOf } from "../schema/condition";
import type { Field } from "../schema/types";

/** Whether a Field of the record applies by its Condition. */
export type ConditionApplies = (field: Field) => boolean;

/**
 * `null` outside any record: nothing is hidden by its Condition. That is the
 * spec editor's canvas, which renders each top-level Field on its own so the
 * Author can select it — a conditional Field must stay there to be edited.
 * A container's preview on the canvas (a Fieldset's record, a Block) opens a
 * record of its own, so inside it Conditions hold as they do in the form.
 */
const ConditionRecordContext = createContext<ConditionApplies | null>(null);

/** The record's answer, or `null` outside any record. */
export function useConditionApplies(): ConditionApplies | null {
	return useContext(ConditionRecordContext);
}

/**
 * The Accessors a record's Conditions read: every `condition.field`, so a
 * provider watches only what decides a Condition — a keystroke in any other
 * Field re-renders none of the record's Fields. A chain needs no walk here:
 * each link is some Field's `condition.field`, and every Field is listed.
 */
function controllingAccessors(fields: readonly Field[]): string[] {
	const accessors = new Set<string>();
	for (const field of fields) {
		const controller = conditionOf(field)?.field;
		if (typeof controller === "string") accessors.add(controller);
	}
	return [...accessors];
}

/** The answer over a record's values: every Field without a Condition
 * applies, without reading anything. */
function appliesOver(
	values: Record<string, unknown>,
	fields: readonly Field[],
): ConditionApplies {
	return (field) =>
		conditionOf(field) === undefined || conditionHolds(field, values, fields);
}

/**
 * A record of the form: `name` is its path in the form's values (the root's
 * is none), `fields` its own Fields, Markers included — a Tab or a Card is no
 * boundary, so two Fields on different Tabs are siblings (ADR-0032).
 *
 * Fields rendered inside it may carry a rewritten Accessor (a row's
 * `items.0.title`); the answer reads only their `config.condition`, and that
 * names a sibling by its own, bare Accessor.
 */
export function FormConditionRecord({
	name,
	fields,
	children,
}: {
	name?: string;
	fields: readonly Field[];
	children: ReactNode;
}) {
	const { control } = useFormContext();
	const accessors = useMemo(() => controllingAccessors(fields), [fields]);
	const paths = useMemo(
		() => accessors.map((a) => (name ? `${name}.${a}` : a)),
		[accessors, name],
	);
	// An empty list watches nothing and never re-renders.
	const watched = useWatch({ control, name: paths }) as unknown[];
	// Keyed on what the values say, not on the array's identity: useWatch
	// hands back a fresh array on renders the values did not change, and a
	// new answer would re-render every Field of the record (FieldComponent is
	// memoised on its props, not on this context).
	const key = JSON.stringify(watched ?? []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `watched`, read through it
	const applies = useMemo(() => {
		const values: Record<string, unknown> = {};
		accessors.forEach((accessor, i) => {
			values[accessor] = watched?.[i];
		});
		return appliesOver(values, fields);
	}, [key, accessors, fields]);
	return (
		<ConditionRecordContext.Provider value={applies}>
			{children}
		</ConditionRecordContext.Provider>
	);
}
FormConditionRecord.displayName = "FormConditionRecord";

/** Read mode's root record: the Content's values, no form (read mode renders
 * without a FormProvider). */
export function ReadConditionRecord({
	values,
	fields,
	children,
}: {
	values: Record<string, unknown>;
	fields: readonly Field[];
	children: ReactNode;
}) {
	const applies = useMemo(() => appliesOver(values, fields), [values, fields]);
	return (
		<ConditionRecordContext.Provider value={applies}>
			{children}
		</ConditionRecordContext.Provider>
	);
}
ReadConditionRecord.displayName = "ReadConditionRecord";

/**
 * Whether a Field is shown: not `hidden`, and its Condition holds in the
 * record around it. Without a record, only `hidden` decides.
 */
export function useFieldShown(): (field: Field) => boolean {
	const applies = useConditionApplies();
	return useCallback((field: Field) => fieldShown(field, applies), [applies]);
}

/** The one rule of what is shown: not `hidden`, nor a Template Text, which
 * is hidden by its type (ADR-0034), and the Condition holds — without a
 * record to ask, `hidden` alone decides. */
function fieldShown(field: Field, applies: ConditionApplies | null): boolean {
	return (
		!field.config.hidden &&
		!isComputedField(field) &&
		(applies?.(field) ?? true)
	);
}

/** One record's Fields read in read mode, from that record's values — a
 * Group row's, say — rather than from the root's context. */
export function shownInRecord(
	fields: readonly Field[],
	values: unknown,
): Field[] {
	const record =
		values !== null && typeof values === "object" && !Array.isArray(values)
			? (values as Record<string, unknown>)
			: {};
	const applies = appliesOver(record, fields);
	return fields.filter((field) => fieldShown(field, applies));
}
