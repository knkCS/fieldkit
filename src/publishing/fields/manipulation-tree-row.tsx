// src/publishing/fields/manipulation-tree-row.tsx
/**
 * What a Manipulation Tree's row draws beyond a Reference Tree's: its marks,
 * its Pin, and its action menu. One set of pieces for the editor and read
 * mode, so both show a node the same way (ADR-0033); the editor adds the
 * controls, read mode leaves them out.
 */
import { Box, Flex, Text } from "@chakra-ui/react";
import { Button, IconButton } from "@knkcs/anker/atoms";
import {
	Badge,
	Checkbox,
	MenuContent,
	MenuItem,
	MenuRoot,
	MenuTrigger,
	Switch,
} from "@knkcs/anker/primitives";
import { ChevronDown, Ellipsis } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import type { PinTarget } from "../../renderer/adapters";
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useFieldKit } from "../../renderer/provider";
import {
	type ReferenceRow,
	readReferenceTree,
} from "../../schema/reference-tree";
import {
	fillLabel,
	type ManipulationTreeLabels,
} from "./manipulation-tree-labels";
import {
	asPrinted,
	countedBy,
	filteredManipulationRows,
	MANIPULATION_COUNTERS,
	type ManipulationCounter,
	type ManipulationMark,
	type ManipulationRowState,
	manipulationCounts,
	manipulationRowStates,
} from "./manipulation-tree-model";

/**
 * What the tree shows, for the editor and read mode alike: the rows and value
 * as stored, or — "as printed" on — as the Title prints them ({@link
 * asPrinted}), or — a counter's filter on — only the nodes that counter
 * counts and their ancestors ({@link filteredManipulationRows}); each shown
 * row's {@link ManipulationRowState} by row key; and what each counter counts
 * in the stored tree. Memoised on the value, so a 10,000-node tree is walked
 * once per change.
 *
 * A filtered row keeps its key and path, so it still names the node it
 * stands for in the stored value; the state is worked out on the whole tree
 * first, so a node below a left-out one stays greyed when its ancestor is all
 * the filter keeps of the branch.
 */
export function useShownManipulationTree(
	rows: readonly ReferenceRow[],
	value: unknown,
	printed: boolean,
	filter: ManipulationCounter | null,
	outdated: ReadonlyMap<string, string> | null,
): {
	shownValue: unknown;
	shown: readonly ReferenceRow[];
	stateAt: ReadonlyMap<string, ManipulationRowState>;
	counts: Record<ManipulationCounter, number>;
} {
	const shownValue = useMemo(
		() => (printed ? asPrinted(value) : value),
		[printed, value],
	);
	const unfiltered = useMemo(
		() => (printed ? readReferenceTree(shownValue) : rows),
		[printed, shownValue, rows],
	);
	const stateAt = useMemo(() => {
		const states = manipulationRowStates(unfiltered);
		return new Map(unfiltered.map((row, index) => [row.key, states[index]]));
	}, [unfiltered]);
	const shown = useMemo(
		() =>
			filter === null
				? unfiltered
				: filteredManipulationRows(unfiltered, (row) =>
						countedBy(filter, row.reference, outdated),
					),
		[unfiltered, filter, outdated],
	);
	const counts = useMemo(
		() => manipulationCounts(rows, outdated),
		[rows, outdated],
	);
	return { shownValue, shown, stateAt, counts };
}

/**
 * Which view of the tree is on, for the editor and read mode alike: "as
 * printed" ({@link asPrinted}), a counter's filter, or neither — never both,
 * since the printed tree has no left-out node left to count. `onSwitch` runs
 * on every switch, for what belongs to the view switched from (a Reveal, a
 * selection).
 */
export function useManipulationTreeView(onSwitch: () => void): {
	printed: boolean;
	filter: ManipulationCounter | null;
	showOnly: (filter: ManipulationCounter | null) => void;
	showPrinted: (printed: boolean) => void;
} {
	const [printed, setPrinted] = useState(false);
	const [filter, setFilter] = useState<ManipulationCounter | null>(null);
	return {
		printed,
		filter,
		showOnly: (next) => {
			setFilter(next);
			if (next !== null) setPrinted(false);
			onSwitch();
		},
		showPrinted: (on) => {
			setPrinted(on);
			if (on) setFilter(null);
			onSwitch();
		},
	};
}

/**
 * Each Adapter's answers to `listPinTargets`, per Content: asked once, however
 * often a row showing that Content mounts. A windowed tree mounts rows as they
 * scroll into view, and a Title holds the same law's paragraphs many times
 * over — asking again for each would be a round trip per scroll.
 *
 * Keyed by the Adapter object, so a Consumer that hands a new Adapter gets
 * fresh answers, and the cache goes with it.
 */
const pinTargetCache = new WeakMap<object, Map<string, Promise<PinTarget[]>>>();

interface PinTargetsState {
	targets: PinTarget[];
	loading: boolean;
}

const NO_TARGETS: PinTargetsState = { targets: [], loading: false };

/**
 * The Releases one Content offers to be pinned to, through the reference
 * Adapter's `listPinTargets` — always asked for `"release"`: a Manipulation
 * Tree's Pins are Releases (ADR-0033, contenthub ADR 0025). Without the method
 * nothing is asked and nothing offered (ADR-0009); a rejected call is reported
 * through `onError` and asked again by the next row that wants it.
 */
export function useNodePinTargets(
	contentId: string,
	fieldId: string,
): PinTargetsState {
	const { adapters } = useFieldKit();
	const adapter = adapters.reference;
	const report = useAdapterErrorReporter(fieldId, "Reference adapter failed");
	const [state, setState] = useState<PinTargetsState>(NO_TARGETS);

	useEffect(() => {
		const list = adapter?.listPinTargets;
		if (!adapter || !list || !contentId) {
			setState(NO_TARGETS);
			return;
		}
		let cache = pinTargetCache.get(adapter);
		if (!cache) {
			cache = new Map();
			pinTargetCache.set(adapter, cache);
		}
		let pending = cache.get(contentId);
		if (!pending) {
			pending = list.call(adapter, contentId, "release");
			cache.set(contentId, pending);
		}
		const asked = cache;
		let cancelled = false;
		setState({ targets: [], loading: true });
		pending
			.then((targets) => {
				if (!cancelled) setState({ targets, loading: false });
			})
			.catch((error: unknown) => {
				asked.delete(contentId);
				if (cancelled) return;
				setState(NO_TARGETS);
				report(error);
			});
		return () => {
			cancelled = true;
		};
	}, [adapter, contentId, report]);

	return state;
}

/** A node's marks, as badges after its name. */
export function ManipulationMarks({ marks }: { marks: ManipulationMark[] }) {
	return (
		<>
			{marks.map((mark) => (
				<Badge
					key={mark.kind}
					size="sm"
					flexShrink={0}
					// A Gap wants noticing before release (User Story 3); every
					// other mark is a fact about the composition.
					colorPalette={mark.kind === "gap" ? "secondary" : "gray"}
					data-mark={mark.kind}
				>
					{mark.label}
				</Badge>
			))}
		</>
	);
}
ManipulationMarks.displayName = "ManipulationMarks";

/** Each counter's label, by what it counts. */
function counterLabel(
	counter: ManipulationCounter,
	labels: Required<ManipulationTreeLabels>,
): string {
	switch (counter) {
		case "exclude":
			return labels.countExcluded;
		case "replace":
			return labels.countReplaced;
		case "annotate":
			return labels.countAnnotated;
		case "gap":
			return labels.countGap;
		case "outdated":
			return labels.outdatedCount;
	}
}

/**
 * The counters above the tree (User Story 30, the stand-in for core's
 * "Operationen" view): how many nodes are left out, replaced, annotated,
 * Gaps and — where the reference Adapter offers `outdatedPins` — outdated.
 * Each is a toggle: pressed, the tree shows only the nodes it counts and
 * their ancestors; pressed again, the whole tree.
 *
 * Every counter stays in its place at zero, disabled, so the row does not
 * shift as an Author works — but the one filtering stays pressable, so a
 * filter whose last node was brought back can still be switched off.
 */
export function ManipulationCounters({
	counts,
	outdatedOffered,
	filter,
	onFilter,
	labels,
}: {
	counts: Record<ManipulationCounter, number>;
	/** Whether the reference Adapter offers `outdatedPins`: without it there
	 * is nothing to count, and no counter (ADR-0009). */
	outdatedOffered: boolean;
	filter: ManipulationCounter | null;
	onFilter: (filter: ManipulationCounter | null) => void;
	labels: Required<ManipulationTreeLabels>;
}) {
	return (
		<Flex role="group" aria-label={labels.counters} gap="1" wrap="wrap">
			{MANIPULATION_COUNTERS.filter(
				(counter) => counter !== "outdated" || outdatedOffered,
			).map((counter) => {
				const active = filter === counter;
				return (
					<Button
						key={counter}
						size="xs"
						variant={active ? "subtle" : "ghost"}
						aria-pressed={active}
						disabled={counts[counter] === 0 && !active}
						onClick={() => onFilter(active ? null : counter)}
						data-counter={counter}
						data-testid={
							counter === "outdated" ? "manipulation-outdated-count" : undefined
						}
					>
						{fillLabel(counterLabel(counter, labels), {
							count: String(counts[counter]),
						})}
					</Button>
				);
			})}
		</Flex>
	);
}
ManipulationCounters.displayName = "ManipulationCounters";

/** What a counter's filter says once it counts no node any more — the last
 * one brought back, say — rather than an empty box. */
export function ManipulationFilterEmpty({
	labels,
}: {
	labels: Required<ManipulationTreeLabels>;
}) {
	return (
		<Text fontSize="sm" color="fg.muted" fontStyle="italic">
			{labels.filterEmpty}
		</Text>
	);
}
ManipulationFilterEmpty.displayName = "ManipulationFilterEmpty";

/** What a row's content is: its selection box where it has one, its name,
 * its annotation, then its marks, and beside them the Content replacing it. */
export function ManipulationRowContent({
	name,
	marks,
	dimmed,
	select,
	annotation,
	replacement,
}: {
	name: ReactNode;
	marks: ManipulationMark[];
	/** A node the Title leaves out — itself, or with an ancestor's branch —
	 * drawn muted (User Story 10). */
	dimmed?: boolean;
	/** The row's selection box, for leaving out several nodes at once. */
	select?: ReactNode;
	/** An `annotate` node's annotation as one line, beside the name. */
	annotation?: string;
	/** A `replace` node's replacing Content, read beside its mark ("by …"). */
	replacement?: string;
}) {
	return (
		<Flex align="center" gap="2" minWidth="0">
			{select}
			<Flex
				align="center"
				gap="2"
				minWidth="0"
				opacity={dimmed ? 0.6 : undefined}
				data-dimmed={dimmed ? "true" : undefined}
				data-testid="manipulation-row-content"
			>
				{name}
				{annotation && (
					<Text
						as="span"
						fontSize="sm"
						color="fg.muted"
						truncate
						data-testid="manipulation-annotation"
					>
						{annotation}
					</Text>
				)}
				<ManipulationMarks marks={marks} />
				{replacement && (
					<Text
						as="span"
						fontSize="sm"
						color="fg.muted"
						truncate
						data-testid="manipulation-replacement"
					>
						{replacement}
					</Text>
				)}
			</Flex>
		</Flex>
	);
}
ManipulationRowContent.displayName = "ManipulationRowContent";

/**
 * A node's Pin: the label of the Release it is pinned to — the id until the
 * targets arrive, or where none of them is it — and, editable, a menu to
 * change it to another of the Content's Releases. A node without a Pin (a
 * Gap) shows nothing here in read mode; its mark says so.
 */
export function ManipulationPin({
	contentId,
	pin,
	name,
	fieldId,
	readOnly,
	onChange,
	labels,
}: {
	contentId: string;
	pin: string | undefined;
	name: string;
	fieldId: string;
	readOnly: boolean;
	onChange: (pin: string) => void;
	labels: Required<ManipulationTreeLabels>;
}) {
	const { adapters } = useFieldKit();
	const { targets, loading } = useNodePinTargets(contentId, fieldId);
	const current = pin
		? (targets.find((target) => target.id === pin)?.label ?? pin)
		: undefined;
	const canChoose = !readOnly && adapters.reference?.listPinTargets;

	if (!canChoose) {
		if (!current) return null;
		return (
			<Text
				as="span"
				fontSize="xs"
				color="fg.muted"
				data-testid="manipulation-pin"
			>
				{current}
			</Text>
		);
	}

	const triggerName = current
		? fillLabel(labels.pinOf, { name, label: current })
		: fillLabel(labels.choosePin, { name });

	return (
		<MenuRoot>
			<MenuTrigger asChild>
				<Button
					size="xs"
					variant="ghost"
					aria-label={triggerName}
					data-testid="manipulation-pin"
				>
					<Text as="span" fontSize="xs" color="fg.muted">
						{current ?? "—"}
					</Text>
					<ChevronDown size={12} />
				</Button>
			</MenuTrigger>
			<MenuContent>
				{loading && (
					<Box px="2" py="1">
						<Text fontSize="xs" color="fg.muted">
							{labels.pinTargetsLoading}
						</Text>
					</Box>
				)}
				{!loading && targets.length === 0 && (
					<Box px="2" py="1">
						<Text fontSize="xs" color="fg.muted">
							{labels.noPinTargets}
						</Text>
					</Box>
				)}
				{targets.map((target) => (
					<MenuItem
						key={target.id}
						value={target.id}
						onSelect={() => {
							if (target.id !== pin) onChange(target.id);
						}}
						aria-current={target.id === pin ? "true" : undefined}
					>
						<Flex direction="column">
							<Text as="span" fontSize="sm">
								{target.label}
							</Text>
							{target.description && (
								<Text as="span" fontSize="xs" color="fg.muted">
									{target.description}
								</Text>
							)}
						</Flex>
					</MenuItem>
				))}
			</MenuContent>
		</MenuRoot>
	);
}
ManipulationPin.displayName = "ManipulationPin";

/**
 * One action of a row's menu. The list is built by the field from what the
 * node allows, so the later slices — leave out, replace, annotate, re-expand —
 * add theirs to it rather than another control to the row.
 */
export interface ManipulationRowAction {
	value: string;
	label: string;
	onSelect: () => void;
	/** Destructive: drawn in the danger colour. */
	danger?: boolean;
}

/** A row's action menu; nothing at all when the node allows no action. */
export function ManipulationRowMenu({
	name,
	actions,
	labels,
}: {
	name: string;
	actions: ManipulationRowAction[];
	labels: Required<ManipulationTreeLabels>;
}) {
	if (actions.length === 0) return null;
	return (
		<MenuRoot>
			<MenuTrigger asChild>
				<IconButton
					aria-label={fillLabel(labels.rowActions, { name })}
					size="xs"
					variant="ghost"
				>
					<Ellipsis size={14} />
				</IconButton>
			</MenuTrigger>
			<MenuContent>
				{actions.map((action) => (
					<MenuItem
						key={action.value}
						value={action.value}
						color={action.danger ? "danger.600" : undefined}
						onSelect={action.onSelect}
					>
						{action.label}
					</MenuItem>
				))}
			</MenuContent>
		</MenuRoot>
	);
}
ManipulationRowMenu.displayName = "ManipulationRowMenu";

/**
 * Ids of a box of its own. Inside the Field's `FormField`, Chakra's checkbox
 * and switch take the Field's ids from its context — the hidden input the
 * Field's control id, its name the Field's label — so every box would share
 * one id and be called "Composition". Stated ids take precedence over the
 * context's, and the box keeps its own name.
 */
function useOwnIds() {
	const id = useId();
	return {
		root: `${id}-root`,
		hiddenInput: `${id}-input`,
		label: `${id}-label`,
	};
}

/** A row's selection box: the node joins the nodes left out together. */
export function ManipulationRowSelect({
	name,
	checked,
	onChange,
	labels,
}: {
	name: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
	labels: Required<ManipulationTreeLabels>;
}) {
	const ids = useOwnIds();
	return (
		<Checkbox
			ids={ids}
			invalid={false}
			size="sm"
			checked={checked}
			onCheckedChange={(details) => onChange(details.checked === true)}
			inputProps={{ "aria-label": fillLabel(labels.selectNode, { name }) }}
		/>
	);
}
ManipulationRowSelect.displayName = "ManipulationRowSelect";

/**
 * The "as printed" switch (User Story 31): on, the tree shows what the Title
 * prints — left-out nodes hidden, an `itemOnly` node's children in its place.
 */
export function AsPrintedSwitch({
	checked,
	onChange,
	labels,
}: {
	checked: boolean;
	onChange: (checked: boolean) => void;
	labels: Required<ManipulationTreeLabels>;
}) {
	const ids = useOwnIds();
	return (
		<Switch
			ids={ids}
			invalid={false}
			size="sm"
			checked={checked}
			onCheckedChange={(details) => onChange(details.checked)}
		>
			{labels.asPrinted}
		</Switch>
	);
}
AsPrintedSwitch.displayName = "AsPrintedSwitch";
