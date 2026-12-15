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
	type ManipulationMark,
	type ManipulationRowState,
	manipulationRowStates,
} from "./manipulation-tree-model";

/**
 * What the tree shows, for the editor and read mode alike: the rows and value
 * as stored, or — "as printed" on — as the Title prints them ({@link
 * asPrinted}), and each shown row's {@link ManipulationRowState} by row key.
 * Memoised on the value, so a 10,000-node tree is walked once per change.
 */
export function useShownManipulationTree(
	rows: readonly ReferenceRow[],
	value: unknown,
	printed: boolean,
): {
	shownValue: unknown;
	shown: readonly ReferenceRow[];
	stateAt: ReadonlyMap<string, ManipulationRowState>;
} {
	const shownValue = useMemo(
		() => (printed ? asPrinted(value) : value),
		[printed, value],
	);
	const shown = useMemo(
		() => (printed ? readReferenceTree(shownValue) : rows),
		[printed, shownValue, rows],
	);
	const stateAt = useMemo(() => {
		const states = manipulationRowStates(shown);
		return new Map(shown.map((row, index) => [row.key, states[index]]));
	}, [shown]);
	return { shownValue, shown, stateAt };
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

/** How many nodes have a newer release (the reference Adapter's
 * `outdatedPins`), in the toolbar of the editor and read mode; nothing at
 * none. */
export function ManipulationOutdatedCount({
	count,
	labels,
}: {
	count: number;
	labels: Required<ManipulationTreeLabels>;
}) {
	if (count === 0) return null;
	return (
		<Text
			fontSize="sm"
			color="fg.muted"
			data-testid="manipulation-outdated-count"
		>
			{fillLabel(labels.outdatedCount, { count: String(count) })}
		</Text>
	);
}
ManipulationOutdatedCount.displayName = "ManipulationOutdatedCount";

/** What a row's content is: its selection box where it has one, its name,
 * its annotation, then its marks. */
export function ManipulationRowContent({
	name,
	marks,
	dimmed,
	select,
	annotation,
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
