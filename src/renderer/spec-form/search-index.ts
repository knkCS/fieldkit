import { isComputedField } from "../../schema/computed";
import type { SpecTab } from "../../schema/partition";
import type { Field } from "../../schema/types";

export interface FieldSearchResult {
	accessor: string;
	label: string;
	tabIndex: number;
	tabLabel: string;
}

export interface BuildSearchIndexOptions {
	/** Include fields marked `hidden` — the editor canvas renders them as
	 * selectable rows and must be able to jump to them; SpecForm never
	 * renders hidden fields, so its search must not surface them either. */
	includeHidden?: boolean;
	/** Whether a Field's Condition holds in the record (ADR-0032). A Field
	 * whose Condition does not hold is hidden exactly as a `hidden` one is,
	 * so it is left out with them — and kept by `includeHidden`. */
	applies?: (field: Field) => boolean;
}

export function buildSearchIndex(
	tabs: SpecTab[],
	defaultTabLabel: string,
	opts?: BuildSearchIndexOptions,
): FieldSearchResult[] {
	const includeHidden = opts?.includeHidden ?? false;
	const applies = opts?.applies;
	return tabs.flatMap((tab, tabIndex) =>
		tab.fields
			// Card markers are layout, not fields — they have no focusable
			// control or read-mode row to jump to, so (like section markers,
			// which never appear in tab.fields at all) they are not results.
			.filter((field) => field.field_type !== "card")
			// A Template Text has no control or read-mode row to jump to,
			// hidden or not (ADR-0034).
			.filter((field) => !isComputedField(field))
			.filter(
				(field) =>
					includeHidden || (!field.config.hidden && (applies?.(field) ?? true)),
			)
			.map((field) => ({
				accessor: field.config.api_accessor,
				label: field.config.name,
				tabIndex,
				tabLabel: tab.section?.config.name ?? defaultTabLabel,
			})),
	);
}

export function searchFields(
	index: FieldSearchResult[],
	query: string,
): FieldSearchResult[] {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	return index.filter(
		(r) =>
			r.label.toLowerCase().includes(q) || r.accessor.toLowerCase().includes(q),
	);
}
