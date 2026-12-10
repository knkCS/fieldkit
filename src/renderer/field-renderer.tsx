// src/renderer/field-renderer.tsx
import { memo } from "react";
import { useFormContext } from "react-hook-form";
import type { Schema } from "../schema/types";
import { FormConditionRecord, useConditionApplies } from "./condition-record";
import { FieldComponent } from "./field-component";
import { FieldStack } from "./field-stack";

export interface FieldRendererProps {
	schema: Schema;
	readOnly?: boolean;
	loading?: boolean;
	values?: Record<string, unknown>;
}

function FieldRendererInner({ schema, readOnly, loading }: FieldRendererProps) {
	const form = useFormContext();
	const applies = useConditionApplies();

	if (loading) {
		return <div data-testid="field-renderer-loading">Loading...</div>;
	}

	const stack = (
		<FieldStack data-testid="field-renderer">
			{schema.map((field) => (
				<FieldComponent
					key={field.config.api_accessor}
					field={field}
					readOnly={readOnly}
				/>
			))}
		</FieldStack>
	);

	// Rendered in no record — a Consumer's own form over a flat Spec — its
	// Fields are the form's root record (ADR-0032). Inside one (SpecForm's
	// root, a row), the record around it already answers: a Tab's or Card's
	// Fields are not a record of their own.
	if (!applies && form) {
		return <FormConditionRecord fields={schema}>{stack}</FormConditionRecord>;
	}
	return stack;
}

/**
 * A flat list of Fields over the Consumer's form. Unlike `SpecForm`, it does
 * not mint `_id`s into rows loaded without them (ADR-0023) — it also renders
 * a row's own Fields, where there is no whole value to normalise — so a
 * Consumer using it directly passes its values through `mintMissingIds()`
 * before handing them to the form.
 */
export const FieldRenderer = memo(FieldRendererInner);
(FieldRenderer as { displayName?: string }).displayName = "FieldRenderer";
