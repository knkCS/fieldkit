// src/publishing/fields/manipulation-tree-read.tsx
import { Box, Flex, Text } from "@chakra-ui/react";
import { useMemo, useState } from "react";
import { shownInRecord } from "../../renderer/condition-record";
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
import { referenceSpecFor } from "../../schema/reference";
import { declaredReferenceFields } from "../../schema/reference-spec";
import { readReferenceTree } from "../../schema/reference-tree";
import type { Field } from "../../schema/types";
import { isPlainObject, isUnset } from "../../schema/unset";
import type { ManipulationTreeSettings } from "../field-types/manipulation-tree";
import {
	fillLabel,
	referenceFindStrings,
	referenceTreeStrings,
	useManipulationTreeLabels,
} from "./manipulation-tree-labels";
import {
	isOutdatedPin,
	manipulationMarks,
	referenceValuesEditable,
	replacementContentId,
} from "./manipulation-tree-model";
import { useOutdatedPins } from "./manipulation-tree-outdated";
import {
	AsPrintedSwitch,
	ManipulationCounters,
	ManipulationFilterEmpty,
	ManipulationPin,
	ManipulationRowContent,
	useManipulationTreeView,
	useShownManipulationTree,
} from "./manipulation-tree-row";
import { annotationFields, annotationText } from "./manipulation-tree-values";

/** Nothing read mode does writes; the tree is handed this for its writes. */
const IGNORE_WRITES = () => {};

/**
 * A Manipulation Tree in read mode (ADR-0033): the same tree the editor
 * draws — the same rows, folds, Find and window, the same marks (Intent and
 * mode, `moved`, moved up, Gap, a newer release, a left-out branch greyed),
 * an annotated node's annotation beside its name, a replaced node's
 * replacing Content beside its mark, the same Pin labels, and
 * the "as printed" switch, the counters and their filter — with no editing
 * action: no grip, no strip, no
 * menu, no selection, no Pin choice, no "raise all".
 *
 * A document root's Reference Spec values — a law's Verlegerdaten, its
 * reference filter — read below its name, as the Reference read view shows
 * a Reference's (#540): each Field of the Spec its target's Blueprint
 * chooses, or the Field's `spec`, through `renderChild`, a Field whose
 * Condition does not hold in the node's values left out (ADR-0032).
 */
export function ManipulationTreeRead({
	field,
	value,
	renderChild,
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
	const [reveal, setReveal] = useState<ReferenceReveal | null>(null);
	// As the editor's: switching views drops the Reveal, which belongs to the
	// tree it was asked of.
	const { printed, filter, showOnly, showPrinted } = useManipulationTreeView(
		() => setReveal(null),
	);
	const outdated = useOutdatedPins(rows, accessor);
	const { shownValue, shown, stateAt, counts } = useShownManipulationTree(
		rows,
		value,
		printed,
		filter,
		outdated,
	);
	const {
		names,
		blueprints: targetBlueprints,
		nameState,
	} = useResolvedContentNames(
		rows.map((row) => row.reference.id),
		accessor,
	);
	// The Fields of each node's Reference Spec an Author was asked for —
	// embedded, or linked for its target's Blueprint (ADR-0008, amended) —
	// with the skip the values drawer makes, so read mode shows no value the
	// drawer does not offer. Held per Blueprint: a Title repeats a few.
	const settings = field.settings;
	const askedFor = useMemo(() => {
		const cache = new Map<string, Field[]>();
		return (id: string): Field[] => {
			const blueprint = targetBlueprints[id];
			const key = blueprint ?? "";
			let fields = cache.get(key);
			if (!fields) {
				fields = declaredReferenceFields(
					referenceSpecFor(settings, blueprint) ?? [],
				);
				cache.set(key, fields);
			}
			return fields;
		};
	}, [settings, targetBlueprints]);
	// The replacing Contents' names in a lookup of their own, not the rows':
	// Find reads the rows' lookup's state, and a replacement's name that fails
	// to arrive must not tell it the rows' names are incomplete. A tree with
	// no replacement asks nothing here — an empty list is no round trip.
	const { names: replacingNames } = useResolvedContentNames(
		rows.flatMap((row) => replacementContentId(row.reference) ?? []),
		accessor,
	);
	const find = useReferenceFindShortcut();
	const treeStrings = useMemo(() => referenceTreeStrings(labels), [labels]);
	const findStrings = useMemo(() => referenceFindStrings(labels), [labels]);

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
				fallbackLabel={labels.tree}
				strings={treeStrings}
				labelActions={
					<ReferenceFind
						rows={shown}
						names={names}
						nameState={nameState}
						searchRef={find.searchRef}
						label={labels.find}
						placeholder={labels.findPlaceholder}
						strings={findStrings}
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
					const replacing = replacementContentId(row.reference);
					// Only where the editor offers the values drawer: a document
					// root acting as an `include`. Below it a node's values are its
					// annotation, read beside its name already. A node holding no
					// values reads as it did before it could show any: a row of
					// empty Fields under every law of a Title is noise.
					const values =
						referenceValuesEditable(row) && holdsValues(row.reference.values)
							? row.reference.values
							: undefined;
					const specFields = values
						? shownInRecord(askedFor(row.reference.id), values)
						: [];
					const content = (
						<ManipulationRowContent
							name={context.defaultContent}
							marks={manipulationMarks(row.reference, labels, {
								...state,
								outdated: isOutdatedPin(outdated, row.reference),
							})}
							dimmed={state?.dimmed}
							annotation={annotationText(row.reference, annotation, plugins)}
							replacement={
								replacing === undefined
									? undefined
									: // The id until the name arrives, or where none
										// will, as a row's own name falls back.
										fillLabel(labels.replacedBy, {
											name: replacingNames[replacing] ?? replacing,
										})
							}
						/>
					);
					if (!values || specFields.length === 0) return content;
					return (
						<Flex direction="column" gap="1" minWidth="0">
							{content}
							<ManipulationReadValues
								fields={specFields}
								values={values}
								renderChild={renderChild}
							/>
						</Flex>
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

/** Whether a node's `values` hold anything: a record with a value that is
 * not Unset (ADR-0021) — `{verlag: ""}` holds as little as no record. */
function holdsValues(values: unknown): values is Record<string, unknown> {
	return (
		isPlainObject(values) &&
		Object.values(values).some((each) => !isUnset(each))
	);
}

/**
 * A node's Reference Spec values below its name: each Field's name, and its
 * value read as any Field's value reads — through its plugin's read view or
 * cell, by `renderChild` — so a reference filter reads as its list and a
 * text as itself. Nothing here has a case for a type.
 */
function ManipulationReadValues({
	fields,
	values,
	renderChild,
}: {
	/** The Fields to show, the hidden ones already left out. */
	fields: readonly Field[];
	values: Record<string, unknown>;
	renderChild: ReadProps["renderChild"];
}) {
	return (
		<Flex direction="column" gap="1" data-testid="manipulation-read-values">
			{fields.map((specField) => (
				<Flex
					key={specField.config.api_accessor}
					gap="2"
					align="baseline"
					minWidth="0"
					data-testid="manipulation-read-value"
				>
					<Text as="span" fontSize="sm" color="fg.muted" flexShrink={0}>
						{specField.config.name}
					</Text>
					<Box minWidth="0">
						{renderChild(specField, values[specField.config.api_accessor])}
					</Box>
				</Flex>
			))}
		</Flex>
	);
}
ManipulationReadValues.displayName = "ManipulationReadValues";
