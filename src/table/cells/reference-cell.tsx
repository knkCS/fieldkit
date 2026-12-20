import { CountCell } from "@knkcs/anker/components";
import { useContext, useMemo } from "react";
import { FieldKitContext } from "../../renderer/context";
import { useFieldTypeLabels } from "../../renderer/field-type-labels";
import {
	ReferenceName,
	referenceHref,
	useReferenceHrefFor,
} from "../../renderer/fields/reference-name";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import type { CellProps } from "../../schema/plugin";
import { readReferenceTree } from "../../schema/reference-tree";
import type { Field } from "../../schema/types";
import {
	DEFAULT_REFERENCE_CELL_LABELS,
	type ReferenceCellLabels,
} from "./reference-cell-labels";
import {
	CellInteractive,
	type ReferenceCellEntry,
	ReferenceCellNamesContext,
	ReferenceCellPopover,
} from "./reference-cell-popover";

/** What a cell hands its own lookup when its table already resolved the
 * names: nothing to ask, so nothing is fetched. One array, so the lookup's
 * question stays the same one render after render. */
const NO_IDS: string[] = [];

/**
 * How both Reference cells word a count, so the tree Field and the Single
 * Reference cannot read differently in the same table. Zero is `null` rather
 * than "0 references": an empty cell is the table's own convention for
 * nothing, and every other cell obeys it.
 *
 * The words are the cell's type's own labels (`ReferenceCellLabels`), read
 * under `typeId` — `reference` or `single_reference` — so a Consumer can word
 * the two alike or not.
 */
export function useReferenceCountProps(typeId: string, count: number) {
	const labels = useFieldTypeLabels<ReferenceCellLabels>(
		typeId,
		DEFAULT_REFERENCE_CELL_LABELS,
	);
	return {
		value: count === 0 ? null : count,
		singular: labels.countSingular,
		plural: labels.countPlural,
	} as const;
}

/**
 * Whether the cell can name its Content: inside a `FieldKitProvider` whose
 * reference Adapter has `fetch`. Read off the context directly rather than
 * through `useFieldKit`, which throws outside a provider — and a cell outside
 * one is a supported place to be, where it counts as it always has.
 */
export function useCanNameReferences(): boolean {
	const kit = useContext(FieldKitContext);
	return typeof kit?.adapters.reference?.fetch === "function";
}

interface ReferenceEntriesCellProps {
	field: Field;
	/** The cell's type id, whose labels word the count. */
	typeId: string;
	/** Every Reference, depth-first in stored order. */
	entries: readonly ReferenceCellEntry[];
}

/**
 * What both Reference cells render once they have read their value into
 * entries: the count where they cannot name — no Adapter, no provider, or
 * nothing to name — and the names where they can.
 */
export function ReferenceEntriesCell({
	field,
	typeId,
	entries,
}: ReferenceEntriesCellProps) {
	const countProps = useReferenceCountProps(typeId, entries.length);
	const canName = useCanNameReferences();
	if (!canName || entries.length === 0) return <CountCell {...countProps} />;
	return (
		<NamedReferencesCell field={field} typeId={typeId} entries={entries} />
	);
}
ReferenceEntriesCell.displayName = "ReferenceEntriesCell";

/**
 * The cell once it can name (ADR-0008, amended; after ADR-0029's MediaCell):
 * one Reference is its Content's name, several are their count as a button
 * opening them all by name.
 *
 * A separate component, not a branch in the cells, because it calls the
 * hooks that need a provider — and hooks cannot be called conditionally.
 *
 * Until the names arrive the cell shows its plain count, however many it
 * holds, so it is never blank and neither the cell nor a popover opened too
 * early flashes ids that are about to become names. An id the Adapter leaves
 * out — a Content that no longer exists — and every id after a failed lookup
 * show as the id itself: visible rather than gone. A failure is reported on
 * the provider's `onError`, attributed to the column's Field.
 */
function NamedReferencesCell({
	field,
	typeId,
	entries,
}: ReferenceEntriesCellProps) {
	const ids = useMemo(
		() => [...new Set(entries.map((entry) => entry.id))],
		[entries],
	);
	// The table's names where it resolved its page at once (a Virtual
	// Table), the cell's own lookup otherwise. Hooks cannot be skipped, so the
	// own lookup is asked for nothing rather than not called.
	const table = useContext(ReferenceCellNamesContext);
	const shared = table && ids.every((id) => table.asked.has(id)) ? table : null;
	const own = useResolvedContentNames(
		shared ? NO_IDS : ids,
		field.config.api_accessor,
	);
	const names = shared ? shared.names : own.names;
	const nameState = shared ? shared.stateFor(ids) : own.nameState;
	const hrefFor = useReferenceHrefFor();
	const countProps = useReferenceCountProps(typeId, entries.length);

	if (nameState === "resolving") return <CountCell {...countProps} />;
	if (entries.length > 1) {
		return (
			<ReferenceCellPopover
				typeId={typeId}
				entries={entries}
				names={names}
				hrefFor={hrefFor}
			/>
		);
	}
	const [{ id }] = entries;
	const href = referenceHref(hrefFor, id);
	const name = (
		<ReferenceName as="span" name={names[id] ?? id} href={href} truncate />
	);
	// Only a link is kept from the row: a plain name is the row's to click.
	return href ? <CellInteractive>{name}</CellInteractive> : name;
}
NamedReferencesCell.displayName = "NamedReferencesCell";

/**
 * The Reference Tree at table density.
 *
 * Inside a `FieldKitProvider` whose reference Adapter has `fetch`, one
 * Reference shows its Content's name, linked where `hrefFor` answers an
 * address (ADR-0031), and several show their count as a button that opens
 * every one of them by name, nested as stored (contenthub#967). Without the
 * Adapter, or outside a provider, the cell counts, as it always has — a
 * Reference stores only an id, and an id is not a name (ADR-0008, amended).
 *
 * Every Reference counts, at every level — a nested child is as real as a
 * root, and is what `max_items` counts too.
 *
 * SpecForm's read mode bypasses this cell and renders the resolved tree — see
 * `ReferenceReadValue`.
 */
export function ReferenceCell({ field, value }: CellProps) {
	const entries = useMemo(() => referenceCellEntries(value), [value]);
	return (
		<ReferenceEntriesCell field={field} typeId="reference" entries={entries} />
	);
}
ReferenceCell.displayName = "ReferenceCell";

/**
 * A Reference Tree's value as the cell lists it: every Reference, depth-first
 * in stored order. Exported so a table resolving its page's names at once
 * collects exactly the ids its cells will look up (`virtual-table-reference-
 * names.tsx`), rather than a second reading of the value that could differ.
 */
export function referenceCellEntries(value: unknown): ReferenceCellEntry[] {
	// A value that is not a list of References is a tree of none — form data is
	// only as well-formed as whatever produced it, and a cell must render the
	// empty dash rather than throw or print "[object Object]".
	if (!Array.isArray(value)) return [];
	return readReferenceTree(value).map((row) => ({
		key: row.key,
		id: row.reference.id,
		depth: row.depth,
	}));
}
