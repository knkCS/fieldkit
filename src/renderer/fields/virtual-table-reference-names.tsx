// src/renderer/fields/virtual-table-reference-names.tsx

import { type ReactNode, useMemo, useState } from "react";
import type { FieldTypePlugin } from "../../schema/plugin";
import type { ReferenceFindState } from "../../schema/reference-find";
import type { Field as FieldDef } from "../../schema/types";
import {
	ReferenceCell,
	referenceCellEntries,
} from "../../table/cells/reference-cell";
import {
	type ReferenceCellEntry,
	type ReferenceCellNames,
	ReferenceCellNamesContext,
} from "../../table/cells/reference-cell-popover";
import {
	SingleReferenceCell,
	singleReferenceCellEntries,
} from "../../table/cells/single-reference-cell";
import { useResolvedContentNames } from "../hooks/use-resolved-content-names";
import { useFieldKit } from "../provider";

/**
 * How each Reference cell reads its value, keyed by the cell itself.
 *
 * By the column's cell rather than by its type id, because the cell is what
 * reads the names this table hands down: every column drawn by one of these
 * cells — `reference`, `single_reference`, a type minted with
 * `createReferencePlugin`, the publishing `manipulation_tree` — must have its
 * ids collected, or its cell would find the table's names without its own in
 * them and show ids. A Consumer that gave a type a cell of its own is not
 * collected; should its cell read these names all the same, it finds its
 * ids were not asked for and resolves its own.
 */
const ENTRIES_BY_CELL = new Map<
	FieldTypePlugin["cellComponent"],
	(value: unknown) => ReferenceCellEntry[]
>([
	[ReferenceCell, referenceCellEntries],
	[SingleReferenceCell, singleReferenceCellEntries],
]);

/**
 * Every Content id the Reference cells of these rows will name, each once,
 * in the order the page shows them: row by row, column by column, every
 * level of a tree.
 */
export function pageReferenceIds(
	rowSpec: FieldDef[],
	rows: Record<string, unknown>[],
	pluginFor: (fieldType: string) => FieldTypePlugin | undefined,
): string[] {
	const readers: [string, (value: unknown) => ReferenceCellEntry[]][] = [];
	for (const column of rowSpec) {
		const cell = pluginFor(column.field_type)?.cellComponent;
		const read = cell ? ENTRIES_BY_CELL.get(cell) : undefined;
		if (read) readers.push([column.config.api_accessor, read]);
	}
	const ids = new Set<string>();
	for (const row of rows) {
		for (const [accessor, read] of readers) {
			for (const entry of read(row[accessor])) ids.add(entry.id);
		}
	}
	return [...ids];
}

/** The ids a page's names last settled for, and the state they settled in. */
interface Answered {
	ids: ReadonlySet<string>;
	state: ReferenceFindState;
}

const NOTHING_ANSWERED: ReadonlySet<string> = new Set();

interface VirtualTableReferenceNamesProps {
	/** The Virtual Table Field, which a failed lookup is reported against. */
	field: FieldDef;
	/** The resolved Row Spec, hidden columns already dropped. */
	rowSpec: FieldDef[];
	/** The rows on the page shown — not the whole array. */
	pageRows: Record<string, unknown>[];
	children: ReactNode;
}

/**
 * Resolves the names of every Reference on the page a Virtual Table shows in
 * one lookup, and hands them to its cells (name-references-in-a-table AC9).
 *
 * One `useResolvedContentNames` call for the page rather than one per cell:
 * a page of N distinct ids is one `fetch` per batch, however many cells hold
 * them, and an id two rows share is asked for once. The page and not the
 * whole array, because the page is what is on screen; showing another page
 * asks for that page's ids. The lookup cuts them into batches itself.
 *
 * Both modes draw their table through this (`VirtualTableDataTable`), so the
 * edit table and the read table name alike. Only the table is wrapped, not
 * the row drawer beside it: what the drawer draws resolves its own names.
 */
export function VirtualTableReferenceNames({
	field,
	rowSpec,
	pageRows,
	children,
}: VirtualTableReferenceNamesProps) {
	const { getPlugin } = useFieldKit();
	const ids = useMemo(
		() => pageReferenceIds(rowSpec, pageRows, getPlugin),
		[rowSpec, pageRows, getPlugin],
	);
	const { names, nameState } = useResolvedContentNames(
		ids,
		field.config.api_accessor,
	);
	const asked = useMemo(() => new Set(ids), [ids]);

	// The ids the names last settled for, and how they settled. Held apart
	// from what is asked now: a page asked again — its ids changed with a
	// saved row — keeps every name it had, and a cell whose ids are all among
	// them is answered still, the way its own lookup would have kept them.
	// Set during render, React's way of deriving state from a changed input,
	// so no render shows the new answer without its ids.
	const [answered, setAnswered] = useState<Answered>(() => ({
		ids: nameState === "resolving" ? NOTHING_ANSWERED : asked,
		state: nameState,
	}));
	if (
		nameState !== "resolving" &&
		(answered.ids !== asked || answered.state !== nameState)
	) {
		setAnswered({ ids: asked, state: nameState });
	}

	const value = useMemo<ReferenceCellNames>(
		() => ({
			asked,
			names,
			stateFor: (cellIds) =>
				nameState !== "resolving"
					? nameState
					: cellIds.every((id) => answered.ids.has(id))
						? answered.state
						: "resolving",
		}),
		[asked, names, nameState, answered],
	);
	return (
		<ReferenceCellNamesContext.Provider value={value}>
			{children}
		</ReferenceCellNamesContext.Provider>
	);
}
VirtualTableReferenceNames.displayName = "VirtualTableReferenceNames";
