// src/renderer/field-component.tsx
import { Alert } from "@knkcs/anker/primitives";
import { memo } from "react";
import { isComputedField } from "../schema/computed";
import type { Field } from "../schema/types";
import { useConditionApplies } from "./condition-record";
import { FieldErrorBoundary } from "./field-error-boundary";
import { useFieldKit } from "./provider";

export interface FieldComponentProps {
	field: Field;
	readOnly?: boolean;
}

function FieldComponentInner({ field, readOnly }: FieldComponentProps) {
	const { getPlugin, onError } = useFieldKit();
	const applies = useConditionApplies();

	// A Field whose Condition does not hold in its record is hidden exactly
	// as a `hidden` one is (ADR-0032): not rendered, and not unregistered —
	// its value stays in the form and in what it submits. A Template Text is
	// hidden by its type, whatever `config` says (ADR-0034).
	if (
		field.config.hidden ||
		isComputedField(field) ||
		(applies && !applies(field))
	)
		return null;

	const plugin = getPlugin(field.field_type);

	if (!plugin) {
		return (
			<Alert role="alert" status="error" title="Unknown field type">
				<code>{field.field_type}</code>
			</Alert>
		);
	}

	const Component = plugin.fieldComponent;

	return (
		<FieldErrorBoundary
			fieldId={field.config.api_accessor}
			fieldName={field.config.name}
			onError={onError}
		>
			<Component field={field} readOnly={readOnly || field.config.read_only} />
		</FieldErrorBoundary>
	);
}

export const FieldComponent = memo(FieldComponentInner, (prev, next) => {
	// Identity comparison: draft-ops replace only the edited field object,
	// so exactly the edited field re-renders. Renderer consumers pass
	// stable field objects and are unaffected.
	return prev.field === next.field && prev.readOnly === next.readOnly;
});
(FieldComponent as { displayName?: string }).displayName = "FieldComponent";
