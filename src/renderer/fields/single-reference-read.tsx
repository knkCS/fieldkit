// src/renderer/fields/single-reference-read.tsx
import type { SingleReferenceSettings } from "../../schema/field-types/single-reference";
import type { ReadProps } from "../../schema/plugin";
import { asReference } from "../../schema/reference";
import { useResolvedContentName } from "../hooks/use-resolved-content-name";
import { EmptyReadValue } from "./empty-value";
import {
	ReferenceName,
	referenceHref,
	useReferenceHrefFor,
} from "./reference-name";

/**
 * A Single Reference in read mode: the referenced Content's *current* name,
 * resolved through the Adapter, falling back to its id when it cannot be
 * resolved so the Reference is visible rather than gone.
 *
 * The type's cell names the Content too, where the provider's reference
 * Adapter can fetch it, and counts (`1 reference`) where it cannot; read mode
 * is its own component so it reads as every other read value does, and says
 * which Content it is wherever an Adapter is (ADR-0008, amended).
 */
export function SingleReferenceReadValue({
	field,
	value,
}: ReadProps<SingleReferenceSettings>) {
	const reference = asReference(value);
	const hrefFor = useReferenceHrefFor();
	const name = useResolvedContentName(
		reference?.id ?? null,
		field.config.api_accessor,
	);
	if (!reference) return <EmptyReadValue />;
	return (
		<ReferenceName
			name={name ?? reference.id}
			href={referenceHref(hrefFor, reference.id)}
		/>
	);
}
SingleReferenceReadValue.displayName = "SingleReferenceReadValue";
