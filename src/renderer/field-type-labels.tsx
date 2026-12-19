// src/renderer/field-type-labels.tsx
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { mergeLabels } from "./merge-labels";

/**
 * A field type's own strings, keyed by the type's id: what `SpecForm`'s
 * `labels.fieldTypes` carries to the Fields it renders, so a Consumer
 * translates a field's controls the way it translates the form's
 * (`{ manipulation_tree: { gap: "Lücke" } }`).
 *
 * Keyed by type id rather than declared key by key on `SpecFormLabels`,
 * because the renderer knows no type by name (plugin-first): a type in an
 * opt-in package — the publishing ones — names its strings in its own
 * package, and SpecForm hands them through unread.
 */
export type FieldTypeLabels = Record<
	string,
	Record<string, string | undefined> | undefined
>;

const FieldTypeLabelsContext = createContext<FieldTypeLabels>({});

/**
 * Provides a form's field-type labels to the Fields below. SpecForm renders
 * one around both of its modes; a Consumer renders one around a
 * `SpecDataTable`, whose cells read their type's strings from it.
 *
 * Merged over the labels of any provider above, key by key, rather than
 * replacing them: a SpecForm nested inside another component's labels — the
 * one `SpecDataTable`'s row drawer renders, given no labels of its own —
 * would otherwise drop the Consumer's translations and fall back to English
 * in the drawer only.
 */
export function FieldTypeLabelsProvider({
	labels,
	children,
}: {
	labels: FieldTypeLabels | undefined;
	children: ReactNode;
}) {
	const inherited = useContext(FieldTypeLabelsContext);
	const value = useMemo(() => {
		if (!labels) return inherited;
		const merged: FieldTypeLabels = { ...inherited };
		for (const [typeId, overrides] of Object.entries(labels)) {
			const above = inherited[typeId];
			merged[typeId] =
				above && overrides
					? mergeLabels<Record<string, string | undefined>>(
							above as Required<Record<string, string | undefined>>,
							overrides,
						)
					: (overrides ?? above);
		}
		return merged;
	}, [inherited, labels]);
	return (
		<FieldTypeLabelsContext.Provider value={value}>
			{children}
		</FieldTypeLabelsContext.Provider>
	);
}
FieldTypeLabelsProvider.displayName = "FieldTypeLabelsProvider";

/**
 * One field type's strings: its `defaults`, overridden by whatever the form
 * was given for `typeId` — a key given as `undefined` keeps its default, as
 * every labels prop in fieldkit does (`mergeLabels`). Outside a SpecForm, the
 * defaults.
 *
 * Hold `defaults` at a stable identity (a module constant): the answer is
 * memoized on it.
 */
export function useFieldTypeLabels<T extends object>(
	typeId: string,
	defaults: Required<T>,
): Required<T> {
	const all = useContext(FieldTypeLabelsContext);
	const overrides = all[typeId];
	return useMemo(
		() => mergeLabels<T>(defaults, overrides as T | undefined),
		[defaults, overrides],
	);
}
