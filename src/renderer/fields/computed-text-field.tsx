// src/renderer/fields/computed-text-field.tsx
import type { FieldProps } from "../../schema/plugin";

/**
 * A Template Text has no control (ADR-0034): the server sets its value.
 * `FieldComponent` skips the Field before it reaches this, as it skips a
 * hidden one; this stands only because a plugin must name a component, and
 * renders nothing should anything call it directly.
 */
export function ComputedTextField(_props: FieldProps): null {
	return null;
}
ComputedTextField.displayName = "ComputedTextField";
