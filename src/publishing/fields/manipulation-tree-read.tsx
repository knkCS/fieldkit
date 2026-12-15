// src/publishing/fields/manipulation-tree-read.tsx
import { Box, Flex } from "@chakra-ui/react";
import { useMemo, useState } from "react";
import {
	ReferenceFind,
	useReferenceFindShortcut,
} from "../../renderer/fields/reference-find";
import {
	type ReferenceReveal,
	ReferenceTree,
} from "../../renderer/fields/reference-tree";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import { useFieldKit } from "../../renderer/provider";
import type { ReadProps } from "../../schema/plugin";
import { readReferenceTree } from "../../schema/reference-tree";
import type { ManipulationTreeSettings } from "../field-types/manipulation-tree";
import { useManipulationTreeLabels } from "./manipulation-tree-labels";
import {
	isOutdatedPin,
	type ManipulationCounter,
	manipulationMarks,
} from "./manipulation-tree-model";
import { useOutdatedPins } from "./manipulation-tree-outdated";
import {
	AsPrintedSwitch,
	ManipulationCounters,
	ManipulationFilterEmpty,
	ManipulationPin,
	ManipulationRowContent,
	useShownManipulationTree,
} from "./manipulation-tree-row";
import { annotationFields, annotationText } from "./manipulation-tree-values";

/** Nothing read mode does writes; the tree is handed this for its writes. */
const IGNORE_WRITES = () => {};

/**
 * A Manipulation Tree in read mode (ADR-0033): the same tree the editor
 * draws — the same rows, folds, Find and window, the same marks (Intent and
 * mode, `moved`, moved up, Gap, a newer release, a left-out branch greyed),
 * an annotated node's annotation beside its name, the same Pin labels, and
 * the "as printed" switch, the counters and their filter — with no editing
 * action: no grip, no strip, no
 * menu, no selection, no Pin choice, no "raise all".
 */
export function ManipulationTreeRead({
	field,
	value,
}: ReadProps<ManipulationTreeSettings>) {
	const { adapters, getAllPlugins } = useFieldKit();
	const plugins = getAllPlugins();
	const accessor = field.config.api_accessor;
	const annotation = useMemo(
		() => annotationFields(field.settings),
		[field.settings],
	);
	const labels = useManipulationTreeLabels();
	const rows = useMemo(() => readReferenceTree(value), [value]);
	const [printed, setPrinted] = useState(false);
	const [filter, setFilter] = useState<ManipulationCounter | null>(null);
	const outdated = useOutdatedPins(rows, accessor);
	const { shownValue, shown, stateAt, counts } = useShownManipulationTree(
		rows,
		value,
		printed,
		filter,
		outdated,
	);
	const { names, nameState } = useResolvedContentNames(
		rows.map((row) => row.reference.id),
		accessor,
	);
	const find = useReferenceFindShortcut();
	const [reveal, setReveal] = useState<ReferenceReveal | null>(null);
	// As the editor: a counter's filter and "as printed" are two views, never
	// both at once, and a Reveal belongs to the tree it was asked of.
	const showOnly = (next: ManipulationCounter | null) => {
		setFilter(next);
		if (next !== null) setPrinted(false);
		setReveal(null);
	};
	const showPrinted = (on: boolean) => {
		setPrinted(on);
		if (on) showOnly(null);
	};

	return (
		<Box onKeyDown={find.onKeyDown}>
			{rows.length > 0 && (
				<ManipulationCounters
					counts={counts}
					outdatedOffered={outdated !== null}
					filter={filter}
					onFilter={showOnly}
					labels={labels}
				/>
			)}
			{rows.length > 0 && (
				<Flex align="center" gap="3" mb="1" wrap="wrap">
					<AsPrintedSwitch
						checked={printed}
						onChange={showPrinted}
						labels={labels}
					/>
				</Flex>
			)}
			{filter !== null && shown.length === 0 && (
				<ManipulationFilterEmpty labels={labels} />
			)}
			<ReferenceTree
				// Mounted afresh for each filter, and opened unfolded on one: see
				// the editor.
				key={filter ?? "all"}
				opensFolded={filter === null}
				rows={shown}
				value={shownValue}
				names={names}
				hrefFor={adapters.reference?.hrefFor}
				readOnly
				onChange={IGNORE_WRITES}
				reveal={reveal}
				label={field.config.name}
				labelActions={
					<ReferenceFind
						rows={shown}
						names={names}
						nameState={nameState}
						searchRef={find.searchRef}
						onReveal={(key) =>
							setReveal((last) => ({
								key,
								token: (last?.token ?? 0) + 1,
								focus: false,
							}))
						}
					/>
				}
				renderRowContent={(row, context) => {
					const state = stateAt.get(row.key);
					return (
						<ManipulationRowContent
							name={context.defaultContent}
							marks={manipulationMarks(row.reference, labels, {
								...state,
								outdated: isOutdatedPin(outdated, row.reference),
							})}
							dimmed={state?.dimmed}
							annotation={annotationText(row.reference, annotation, plugins)}
						/>
					);
				}}
				renderRowActions={(row, context) => (
					<ManipulationPin
						contentId={row.reference.id}
						pin={row.reference.pin}
						name={context.name}
						fieldId={accessor}
						readOnly
						labels={labels}
						onChange={IGNORE_WRITES}
					/>
				)}
			/>
		</Box>
	);
}
ManipulationTreeRead.displayName = "ManipulationTreeRead";
