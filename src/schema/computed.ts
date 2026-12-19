// src/schema/computed.ts
//
// The Field Types whose value the server sets (ADR-0034): `computed_text`, the
// Template Text, rendered in Go by `Compute` on every save. Such a Field is
// hidden and read-only by its type, whatever its `config` says: no form asks
// for it, read mode and the table show nothing of it, and it is never
// required — a render that fails stores Unset, and the save must still go
// through. Its stored value is read like any other's: `texts()` yields it,
// validation checks it is a string.
//
// A set of ids rather than a plugin flag: the places that hide a Field —
// `FieldComponent`, read mode's `shownInRecord`, the field search, the table's
// columns, the Zod builder — decide from the Field alone, as they do for
// `config.hidden`, and most have no registry to ask. Go's `computedTypes`
// (go/compute.go) is the same list.

import type { Field } from "./types";

/** The id of the Template Text Field Type (ADR-0034). */
export const COMPUTED_TEXT = "computed_text";

const COMPUTED_TYPES: ReadonlySet<string> = new Set([COMPUTED_TEXT]);

/** Whether a Field's value is computed by the server (ADR-0034): hidden,
 * read-only and never required by its type. */
export function isComputedField(field: Pick<Field, "field_type">): boolean {
	return COMPUTED_TYPES.has(field.field_type);
}
