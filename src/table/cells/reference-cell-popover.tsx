// src/table/cells/reference-cell-popover.tsx
import { Box } from "@chakra-ui/react";
import { Button } from "@knkcs/anker/atoms";
import { pluralize } from "@knkcs/anker/components";
import {
	Popover,
	PopoverBody,
	PopoverContent,
	PopoverTrigger,
} from "@knkcs/anker/primitives";
import {
	createContext,
	type KeyboardEvent,
	type ReactNode,
	type SyntheticEvent,
	useContext,
	useRef,
	useState,
} from "react";
import { useFieldTypeLabels } from "../../renderer/field-type-labels";
import {
	type ReferenceHrefFor,
	ReferenceName,
	referenceHref,
} from "../../renderer/fields/reference-name";
import type { ReferenceFindState } from "../../schema/reference-find";
import {
	DEFAULT_REFERENCE_CELL_LABELS,
	type ReferenceCellLabels,
} from "./reference-cell-labels";

/**
 * How a Reference cell's popover opens the row its cell sits in, for "Edit".
 *
 * A cell is handed only its Field and its value (`CellProps`): it knows
 * nothing of the row, the table or whether that table edits at all. Only the
 * table that draws the row can say how to open it, so the answer reaches the
 * cell through this context rather than through the cell's props — which a
 * plugin's every Consumer would see. The Virtual Table's edit mode provides
 * it, per row (contenthub#967). A cell without it — read mode, a
 * `SpecDataTable`, a table outside a Virtual Table — offers no "Edit", which
 * is the point: a read page must never suggest it edits.
 *
 * Internal: not exported from any entry. A Consumer's own table has its own
 * way of opening a row.
 */
export interface ReferenceCellRowActions {
	/** Opens the cell's row for editing — the row's drawer. */
	editRow: () => void;
}

export const ReferenceCellRowContext =
	createContext<ReferenceCellRowActions | null>(null);

/**
 * The names a table has already resolved for every Reference cell it draws,
 * so its cells read them rather than each asking the Adapter for its own.
 *
 * A cell resolving its own value is one `fetch` per cell: a Virtual Table
 * page of twenty-five rows with two Reference columns would be fifty round
 * trips for what one batched lookup answers (name-references-in-a-table
 * AC9). The table knows the page; the cell knows only its value — so the
 * table collects the page's ids, resolves them once, and hands the answer
 * down here. A cell finding it does not fetch; one without it — a
 * `SpecDataTable`, any table outside a Virtual Table — resolves its own, as
 * before.
 *
 * The state travels with the names, as `useResolvedContentNames` answers
 * them: a cell shows its count while they are still arriving, exactly as it
 * would over its own lookup.
 *
 * Internal, like {@link ReferenceCellRowContext}.
 */
export interface ReferenceCellNames {
	/** Every id the table asked for. A cell holding one it did not ask for —
	 * a cell the table did not know would read these names — resolves its
	 * own rather than show an id where a name exists. */
	asked: ReadonlySet<string>;
	/** The names that have arrived, keyed by Content id. */
	names: Record<string, string>;
	/**
	 * How far these names can be relied on for one cell's ids.
	 *
	 * Per cell rather than the table's one state, because the table asks for
	 * its whole page again whenever the page's ids change — a saved row, a
	 * Reference added — and a cell whose ids were all answered already must
	 * not drop back to its count while the rest of the page is asked again.
	 * A cell resolving its own would not have; neither does it here.
	 */
	stateFor: (ids: readonly string[]) => ReferenceFindState;
}

export const ReferenceCellNamesContext =
	createContext<ReferenceCellNames | null>(null);

/** One Reference as the cell lists it: where it sits, and what it points at. */
export interface ReferenceCellEntry {
	/** Stable for as long as the value is: its path in the stored tree. */
	key: string;
	/** The referenced Content's id. */
	id: string;
	/** 0 for a root, 1 for its children, and so on. */
	depth: number;
}

/** A node of the nested list the popover draws, rebuilt from the depths. */
interface EntryNode {
	entry: ReferenceCellEntry;
	children: EntryNode[];
}

/**
 * The flat, depth-first entries nested back into a tree: each entry is the
 * child of the nearest entry above it one level up. Nested lists rather than
 * indentation alone, so the tree's shape is in the markup a screen reader
 * announces ("list, 2 items, level 2") and not only in the padding.
 */
function nest(entries: readonly ReferenceCellEntry[]): EntryNode[] {
	const roots: EntryNode[] = [];
	const stack: EntryNode[] = [];
	for (const entry of entries) {
		const node: EntryNode = { entry, children: [] };
		while (stack.length > 0 && stack.length > entry.depth) stack.pop();
		const parent = stack[stack.length - 1];
		(parent ? parent.children : roots).push(node);
		stack.push(node);
	}
	return roots;
}

/**
 * A cell sits in a row that may itself be clickable — an editable
 * `SpecDataTable` opens its row drawer on a click or Enter anywhere in the
 * row. A click meant for the count, a name in the list or a link must not
 * also open that drawer. React bubbles through the popover's portal too, so
 * its content stops them as well.
 */
const stopRowActivation = (event: SyntheticEvent) => event.stopPropagation();

/** Only the keys that activate a row (anker's DataTable: Enter and Space), so
 * a row's other keyboard handling still reaches it from inside the cell. */
const stopRowActivationKey = (event: KeyboardEvent) => {
	if (event.key === "Enter" || event.key === " ") event.stopPropagation();
};

/** Wraps an interactive part of a cell so the row under it does not also
 * react to it. */
export function CellInteractive({ children }: { children: ReactNode }) {
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: it only stops the row's own handlers; the control inside is what is interactive
		<span onClick={stopRowActivation} onKeyDown={stopRowActivationKey}>
			{children}
		</span>
	);
}
CellInteractive.displayName = "CellInteractive";

interface ReferenceListProps {
	nodes: EntryNode[];
	names: Record<string, string>;
	hrefFor: ReferenceHrefFor;
	nested?: boolean;
}

function ReferenceList({ nodes, names, hrefFor, nested }: ReferenceListProps) {
	return (
		<Box
			as="ul"
			listStyleType="none"
			margin="0"
			paddingInlineStart={nested ? "4" : "0"}
		>
			{nodes.map(({ entry, children }) => (
				<Box as="li" key={entry.key} paddingBlock="0.5">
					<ReferenceName
						name={names[entry.id] ?? entry.id}
						href={referenceHref(hrefFor, entry.id)}
						textStyle="sm"
					/>
					{children.length > 0 && (
						<ReferenceList
							nodes={children}
							names={names}
							hrefFor={hrefFor}
							nested
						/>
					)}
				</Box>
			))}
		</Box>
	);
}

export interface ReferenceCellPopoverProps {
	/** The cell's type id — whose field-type labels word it. */
	typeId: string;
	/** Every Reference of the tree, depth-first in stored order. */
	entries: readonly ReferenceCellEntry[];
	/** The names that have arrived; an id absent here shows as itself. */
	names: Record<string, string>;
	hrefFor: ReferenceHrefFor;
}

/**
 * Several References at table density: their count, as a button that opens
 * every one of them by name, nested as the tree nests them (contenthub#967).
 *
 * The count rather than the names in the cell, because a cell stays one line
 * high; the popover is where the names have the room. "Edit" appears only
 * where the table said how to open the row ({@link ReferenceCellRowContext}).
 */
export function ReferenceCellPopover({
	typeId,
	entries,
	names,
	hrefFor,
}: ReferenceCellPopoverProps) {
	const labels = useFieldTypeLabels<ReferenceCellLabels>(
		typeId,
		DEFAULT_REFERENCE_CELL_LABELS,
	);
	const rowActions = useContext(ReferenceCellRowContext);
	const [open, setOpen] = useState(false);
	// "Edit" closes the popover and opens the row's drawer — but only once
	// the popover has finished closing (`onExitComplete`), never in the same
	// click. Both are zag dismissable layers on one stack, and from zag 1.43
	// on removing a layer dismisses every layer stacked above it
	// (`layerStack.remove`). A drawer opened in the click pushes its layer
	// while the closing popover's is still on the stack, so the popover's
	// removal a moment later dismisses the drawer as "interact-outside": it
	// mounts and closes at once (fieldkit#596). zag 1.35, which this repo's
	// lockfile installs, did not do this; a Consumer's Chakra 3.37 brings
	// zag 1.43, which the peer ranges admit.
	// Opened after the exit, the drawer's layer is the only one. Turning off
	// the popover's focus restore instead was tried and does not help: focus
	// is not what closes it. The pending choice is a ref, not state — it only
	// carries "Edit was chosen" from the click to the exit, and nothing
	// renders from it. It is cleared whenever the popover opens: one
	// reopened before its exit completed never completes that exit, and a
	// pending Edit left over would open the row on the next Escape.
	const editPending = useRef(false);
	return (
		<CellInteractive>
			<Popover
				open={open}
				onOpenChange={(event) => {
					if (event.open) editPending.current = false;
					setOpen(event.open);
				}}
				onExitComplete={() => {
					if (!editPending.current) return;
					editPending.current = false;
					rowActions?.editRow();
				}}
				lazyMount
				unmountOnExit
			>
				<PopoverTrigger asChild>
					<Button size="xs" variant="ghost">
						{/* Worded as CountCell words it, so the count reads the same
						    whether or not it opens anything. */}
						{entries.length}{" "}
						{pluralize(
							entries.length,
							labels.countSingular,
							labels.countPlural,
						)}
					</Button>
				</PopoverTrigger>
				<PopoverContent
					aria-label={labels.popover}
					maxHeight="20rem"
					overflowY="auto"
					onClick={stopRowActivation}
					onKeyDown={stopRowActivationKey}
				>
					<PopoverBody>
						<ReferenceList
							nodes={nest(entries)}
							names={names}
							hrefFor={hrefFor}
						/>
						{rowActions && (
							<Box paddingTop="2">
								<Button
									size="xs"
									variant="outline"
									onClick={() => {
										editPending.current = true;
										setOpen(false);
									}}
								>
									{labels.edit}
								</Button>
							</Box>
						)}
					</PopoverBody>
				</PopoverContent>
			</Popover>
		</CellInteractive>
	);
}
ReferenceCellPopover.displayName = "ReferenceCellPopover";
