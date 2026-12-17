// src/publishing/fields/manipulation-tree-field.tsx
import { Box, Flex, Text } from "@chakra-ui/react";
import { Button } from "@knkcs/anker/atoms";
import { Modal } from "@knkcs/anker/components";
import { FormField } from "@knkcs/anker/forms";
import { CircleArrowUp, Plus, RefreshCw } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import type { ReferenceItem, TocNode } from "../../renderer/adapters";
import {
	FieldLabelRowProvider,
	labelWithSuffix,
	useFieldLabelRowHost,
} from "../../renderer/field-label-row";
import { NoSourceField } from "../../renderer/fields/no-source-field";
import { describeAppend } from "../../renderer/fields/reference-destination";
import {
	ReferenceFind,
	useReferenceFindShortcut,
} from "../../renderer/fields/reference-find";
import { ReferencePickerDrawer } from "../../renderer/fields/reference-picker-drawer";
import {
	type ReferenceInsertRequest,
	type ReferenceReveal,
	type ReferenceRowContext,
	ReferenceTree,
} from "../../renderer/fields/reference-tree";
import { ReferenceValuesDrawer } from "../../renderer/fields/reference-values-drawer";
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import { useStableValue } from "../../renderer/hooks/use-stable-value";
import { useFieldKit } from "../../renderer/provider";
import {
	referenceDepthCeiling,
	referenceItemCap,
} from "../../schema/field-types/reference";
import type { FieldProps } from "../../schema/plugin";
import {
	referenceBlueprintIds,
	referenceSpecFor,
} from "../../schema/reference";
import { declaredReferenceFields } from "../../schema/reference-spec";
import {
	type ReferenceRow,
	readReferenceTree,
} from "../../schema/reference-tree";
import type { Field } from "../../schema/types";
import type {
	ManipulationMode,
	ManipulationNode,
	ManipulationTreeSettings,
} from "../field-types/manipulation-tree";
import {
	type FreshToc,
	type ReexpansionDiff,
	reexpandAll,
} from "../field-types/manipulation-tree-reexpand";
import {
	fillLabel,
	type ManipulationTreeLabels,
	referenceFindStrings,
	referenceTreeStrings,
	useManipulationTreeLabels,
} from "./manipulation-tree-labels";
import {
	addedNode,
	annotatable,
	annotationOf,
	coversGuard,
	expansionCapBreach,
	hasAuthoredIntentsBelow,
	isDeletable,
	isMoved,
	isOutdatedPin,
	leaveOutOptions,
	losesValues,
	manipulationDropBounds,
	manipulationMarks,
	markMovedAt,
	type ReplacementDraft,
	referenceValuesEditable,
	replaceable,
	replacementOf,
	selectionRun,
	storedTreeSize,
	topLevelContentIds,
	withAnnotationAt,
	withBroughtBackAt,
	withLeftOutAt,
	withoutMovedAt,
	withoutReplacement,
	withPinAt,
	withPinsRaised,
	withReplacement,
} from "./manipulation-tree-model";
import { useOutdatedPins } from "./manipulation-tree-outdated";
import { ManipulationReexpandDialog } from "./manipulation-tree-reexpand-dialog";
import { ManipulationReplaceDrawer } from "./manipulation-tree-replace-drawer";
import {
	AsPrintedSwitch,
	ManipulationCounters,
	ManipulationFilterEmpty,
	ManipulationPin,
	type ManipulationRowAction,
	ManipulationRowContent,
	ManipulationRowMenu,
	ManipulationRowSelect,
	useManipulationTreeView,
	useShownManipulationTree,
} from "./manipulation-tree-row";
import {
	annotationFields,
	annotationText,
	linkedSpecName,
	ManipulationAnnotationDrawer,
	useLinkedSpecNames,
} from "./manipulation-tree-values";

/** An action that asks first: what the dialog says, and what to do on yes. */
interface PendingConfirmation {
	title: string;
	message: string;
	confirmLabel: string;
	apply: () => void;
}

/** The replace drawer while it is open: the replacement it starts from, the
 * run as it stood in the value when it edits one, and a token that remounts
 * it fresh for each opening. */
interface ReplaceSession {
	token: number;
	initial: ReplacementDraft;
	previous: string[] | null;
}

/** The values drawer while it is open on a document root: where the node
 * is, and the drawer's title. */
interface ValuesSession {
	path: readonly number[];
	id: string;
	title: string;
}

/** The editorial details drawer while it is open: where the node is, its
 * annotation as it stands, and the drawer's title. */
interface AnnotationSession {
	path: readonly number[];
	title: string;
	initial: Record<string, unknown> | undefined;
}

/** The re-expansion dialog while it is open: its title, and — once every
 * table of contents asked for has answered — the tree they make of the value
 * they were applied to, and the diff it shows. A token tells a late answer
 * of an earlier session from this one's. */
interface ReexpandSession {
	token: number;
	title: string;
	ready: {
		tocs: FreshToc[];
		basis: unknown;
		value: ManipulationNode[];
		diff: ReexpansionDiff;
	} | null;
}

/** The label of each leave-out mode's row action. */
function leaveOutLabel(
	mode: ManipulationMode,
	labels: Required<ManipulationTreeLabels>,
): string {
	if (mode === "itemOnly") return labels.leaveOutItemOnly;
	if (mode === "childrenOnly") return labels.leaveOutChildrenOnly;
	return labels.leaveOut;
}

/**
 * A Title's Manipulation Tree, editable (ADR-0033) — the first slice of its
 * editor (#486), built on the Reference Tree's control: the rows, folds, drag,
 * insertion strips, Find and the window for a large tree are
 * {@link ReferenceTree}'s; what this adds is what a node of a Manipulation
 * Tree is.
 *
 * - **Adding** opens the picker drawer — from the Add control, appending a
 *   top-level node, or from an insertion strip, at exactly that place and
 *   depth. It offers Contents of the Field's `blueprints` and none already at
 *   the top level. Where the reference Adapter offers `toc`, the Content
 *   arrives with its whole table of contents (every node `include`,
 *   `origin: toc`, Pinned as the host returned); without it, as one node.
 *   Where that branch would pass `max_items` or `max_depth` at the place
 *   chosen, a warning asks first, and Cancel leaves the value as it was
 *   ({@link expansionCapBreach}, #521).
 * - **Marks**: a node's Intent and mode, `moved`, and a Gap for a node
 *   without a Pin ({@link manipulationMarks}).
 * - **Pins**: each node shows its Pin's label from `listPinTargets`, and
 *   changes it from the same list.
 * - **Moving** (#487) is the Reference Tree's drag, by pointer and keyboard,
 *   with its drop rules (in-place re-indent, Adoption, Spring), bounded by
 *   {@link manipulationDropBounds}: a document root stays at the top level,
 *   every other node stays off it. A `toc` node a drop moves — the dragged
 *   one, or one it adopts — carries `moved: true` ({@link markMovedAt});
 *   "back to original place" takes it off again, and the next re-expansion
 *   returns the node to where its table of contents has it.
 * - **Delete** is offered on a top-level and an `origin: manual` node only —
 *   a `toc` node is left out, never deleted — and asks first when nodes below
 *   carry an Intent an Author set (`exclude`, `replace`, `annotate`).
 * - **Leaving out** (#488) is a row action in three modes —
 *   `itemWithChildren`, `itemOnly`, `childrenOnly` — on every node below the
 *   top level ({@link leaveOutOptions}), and "bring back" on a left-out one.
 *   Several nodes are selected by their boxes and left out with their
 *   branches in one action. Where leaving out would lose a node's `values`,
 *   it asks first. A left-out node stays in the tree, greyed out with its
 *   mode; {@link manipulationRowStates} greys a branch it takes along and
 *   marks an `itemOnly` node's children moved up.
 * - **As printed** switches the tree to what the Title prints
 *   ({@link asPrinted}) — a view only, so the tree is not edited while on.
 * - **Values and annotations** (#490): a document root edits its Reference
 *   Spec values — the one its target's Blueprint chooses, its action named
 *   after a linked Spec — in the Reference Tree's values drawer, straight
 *   into its `values`. A node below it, where the Field has an
 *   `annotation_spec`, offers "editorial details": a drawer on a draft,
 *   saved with a value the node is an `annotate`, with none an `include`
 *   again ({@link withAnnotationAt}). An annotated node shows its
 *   annotation beside its name.
 * - **Re-Expansion** (#491): where the Adapter offers `toc`, a document root
 *   offers "re-read table of contents" and the toolbar re-reads every root.
 *   {@link reexpandAll} (one {@link reexpandManipulationTree} per root)
 *   makes the tree and its diff, which a
 *   dialog shows; confirming writes the tree, cancelling nothing.
 * - **Outdated Pins** (#492): where the Adapter offers `outdatedPins`, each
 *   node whose Content and Pin it names shows a "newer release" mark, and
 *   the toolbar counts them and offers "raise all", writing each proposed
 *   Pin into the form value ({@link withPinsRaised}) — an unsaved change,
 *   saved with the form like any other.
 * - **Counters** (#493): above the tree, how many nodes are left out,
 *   replaced, annotated, Gaps and outdated ({@link manipulationCounts}); a
 *   counter filters the tree to its nodes and their ancestors
 *   ({@link filteredManipulationRows}), again shows the whole tree. Find
 *   searches what the tree shows, so its Reveal lands in a filtered tree too.
 */
export function ManipulationTreeField({
	field,
	readOnly,
}: FieldProps<ManipulationTreeSettings>) {
	const { adapters, getAllPlugins } = useFieldKit();
	const plugins = getAllPlugins();
	const { config, settings } = field;
	const accessor = config.api_accessor;
	const adapter = adapters.reference;
	const labels = useManipulationTreeLabels();
	// Memoised on the labels, which useFieldTypeLabels keeps stable, so the
	// tree's own merge of its strings runs once rather than on every render.
	const treeStrings = useMemo(() => referenceTreeStrings(labels), [labels]);
	const findStrings = useMemo(() => referenceFindStrings(labels), [labels]);
	const reportToc = useAdapterErrorReporter(
		accessor,
		"Reference adapter failed",
	);

	const [picking, setPicking] = useState(false);
	const [insertRequest, setInsertRequest] =
		useState<ReferenceInsertRequest | null>(null);
	const [reveal, setReveal] = useState<ReferenceReveal | null>(null);
	const [pending, setPending] = useState<PendingConfirmation | null>(null);
	const [replacing, setReplacing] = useState<ReplaceSession | null>(null);
	const [filling, setFilling] = useState<ValuesSession | null>(null);
	const [annotating, setAnnotating] = useState<AnnotationSession | null>(null);
	const [reexpanding, setReexpanding] = useState<ReexpandSession | null>(null);
	const reexpandToken = useRef(0);
	// By `_id` (ADR-0023), not by row key: a move renames rows, and the nodes
	// an Author picked stay picked.
	const [selected, setSelected] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	// "As printed" or a counter's filter. Switching drops the Reveal, which
	// belongs to the tree it was asked of, and the selection: nodes the new
	// view hides must not be left out by "Leave out selected" unseen.
	const { printed, filter, showOnly, showPrinted } = useManipulationTreeView(
		() => {
			setReveal(null);
			setSelected(new Set());
		},
	);
	// A pick whose table of contents is still on its way: a second pick in
	// the meantime would land a second node in a place the first one moved.
	const expanding = useRef(false);

	const blueprints = useStableValue(referenceBlueprintIds(settings));
	const replacementBlueprints = useStableValue(
		Array.isArray(settings?.replacement_blueprints)
			? settings.replacement_blueprints.filter(
					(id): id is string => typeof id === "string",
				)
			: [],
	);
	const { getValues } = useFormContext();
	const value = useWatch({ name: accessor });
	const entries: unknown[] = Array.isArray(value) ? value : [];
	const rows = useMemo(() => readReferenceTree(value), [value]);
	const outdated = useOutdatedPins(rows, accessor);
	const { shownValue, shown, stateAt, counts } = useShownManipulationTree(
		rows,
		value,
		printed,
		filter,
		outdated,
	);
	const guard = useMemo(() => coversGuard(entries), [entries]);
	const rowAt = useMemo(
		() => new Map(rows.map((row) => [row.key, row])),
		[rows],
	);
	const {
		names,
		blueprints: targetBlueprints,
		nameState,
	} = useResolvedContentNames(
		rows.map((row) => row.reference.id),
		accessor,
	);

	// A document root's Reference Spec — embedded, or linked for its target's
	// Blueprint (ADR-0008, amended) — as the Reference Field reads it, and
	// held per Blueprint, because `NestedItemFields` memoizes the Spec by
	// identity. Until the target's Blueprint is known a Field that links one
	// asks for nothing.
	const specSettings = useStableValue({
		blueprints: settings?.blueprints,
		spec: settings?.spec,
	});
	const referenceSpecOf = useMemo(() => {
		const cache = new Map<string, Field[] | undefined>();
		return (id: string): Field[] | undefined => {
			const blueprint = targetBlueprints[id];
			const key = blueprint ?? "";
			if (!cache.has(key)) {
				cache.set(key, referenceSpecFor(specSettings, blueprint));
			}
			return cache.get(key);
		};
	}, [specSettings, targetBlueprints]);
	const specNames = useLinkedSpecNames(specSettings, accessor);
	const annotation = useStableValue(annotationFields(settings));

	// Only the top level: a law is not added to a Title twice, while one law's
	// paragraph may well be placed under another (User Story 5).
	const excludeIds = useStableValue(topLevelContentIds(value));

	const itemCap = referenceItemCap(settings);
	const atCap = itemCap !== undefined && rows.length >= itemCap;
	const depthCeiling = referenceDepthCeiling(settings);
	const find = useReferenceFindShortcut();
	const labelRow = useFieldLabelRowHost();
	const label =
		rows.length > 0
			? labelWithSuffix(config.name, String(rows.length))
			: config.name;

	const destination = insertRequest
		? insertRequest.destination
		: describeAppend(
				rows,
				(row) => names[row.reference.id] ?? row.reference.id,
				treeStrings.insert,
			);

	if (!adapter) {
		return (
			<NoSourceField
				field={field}
				readOnly={readOnly}
				message="Reference adapter not configured"
			/>
		);
	}
	const toc = adapter.toc;
	// Editing the printed view would write a tree that is not the value.
	const editable = !readOnly && !printed;
	// A filtered tree is missing rows, so nothing that writes the tree from
	// its rows — a drag, an insert, a delete — is offered on it; an action on
	// one node (leave out, bring back, replace, a Pin) still is: a filtered
	// row keeps the path of the node it stands for.
	const filtered = filter !== null;
	// The row as the whole tree has it: a filtered row's `height` is measured
	// in what the filter kept, and the leave-out modes a node offers depend
	// on the branch it really has.
	const wholeRow = (row: ReferenceRow) => rowAt.get(row.key) ?? row;
	const optionsOf = (row: ReferenceRow) =>
		leaveOutOptions(wholeRow(row), guard);
	const selectable = (row: ReferenceRow) => {
		const options = optionsOf(row);
		return !options.bringBack && options.modes.length > 0;
	};
	const selection = rows.filter(
		(row) => selected.has(row.reference._id) && selectable(row),
	);
	// Each selected node passing the guard alone is not enough: together they
	// can make a failing run hold and claim a node another run covers (#543).
	// The guard caches its answer per value, so a re-render asks nothing anew.
	const selectionLeavable = guard.keepsLeftOut(
		selection.map((row) => row.reference._id),
		"itemWithChildren",
	);
	const nameOf = (row: ReferenceRow) =>
		names[row.reference.id] ?? row.reference.id;
	// The run the selection forms, if it forms one: what "Replace selected"
	// replaces by one Content (ADR-0033).
	const selectedRun = selectionRun(
		rows,
		new Set(selection.map((row) => row.reference._id)),
	);
	const roots = rows.filter((row) => row.depth === 0);
	/** Asks `toc` for each root given, then opens the diff for confirming.
	 * A rejected call is reported and closes the dialog: a diff missing a law
	 * would be one the Author did not ask for. */
	const startReexpand = (targets: readonly ReferenceRow[], title: string) => {
		if (!toc || targets.length === 0) return;
		reexpandToken.current += 1;
		const token = reexpandToken.current;
		setReexpanding({ token, title, ready: null });
		Promise.all(
			targets.map(async (row) => ({
				rootId: row.reference._id,
				toc: await toc.call(adapter, row.reference.id),
			})),
		).then(
			(tocs) => {
				if (reexpandToken.current !== token) return;
				const basis = getValues(accessor);
				const result = reexpandAll(basis, tocs);
				setReexpanding({ token, title, ready: { tocs, basis, ...result } });
			},
			(error) => {
				if (reexpandToken.current !== token) return;
				reportToc(error);
				setReexpanding(null);
			},
		);
	};
	const closeReexpand = () => {
		reexpandToken.current += 1;
		setReexpanding(null);
	};
	const openReplace = (initial: ReplacementDraft, previous: string[] | null) =>
		setReplacing((last) => ({
			token: (last?.token ?? 0) + 1,
			initial,
			previous,
		}));

	return (
		<FormField
			name={accessor}
			label={label}
			actions={labelRow.slot}
			helperText={config.instructions || undefined}
			required={config.required}
			readOnly={readOnly}
		>
			{(formField) => {
				function closePicker() {
					setPicking(false);
					setInsertRequest(null);
				}

				async function handleAdd(content: ReferenceItem, pin: string | null) {
					if (expanding.current) return;
					expanding.current = true;
					const request = insertRequest;
					let fromToc: TocNode | null = null;
					try {
						if (toc) {
							try {
								fromToc = await toc.call(adapter, content.id);
							} catch (error) {
								// Reported, and added as one node all the same: the
								// Author asked for the Content, and its table of
								// contents can be re-read later.
								reportToc(error);
							}
						}
						const depth = request?.depth ?? 0;
						const node = addedNode({ id: content.id, pin, fromToc, depth });
						const apply = () => {
							if (request) request.commit(node);
							else {
								// Read again after the await, and after a warning: the
								// value the pick was made against may have moved on
								// while `toc` answered.
								const current = getValues(accessor);
								formField.onChange([
									...(Array.isArray(current) ? current : []),
									node,
								]);
							}
						};
						// The strips and Add are disabled only for the one node
						// they place; the branch a table of contents brings is
						// measured here, before the value changes (#521).
						const breach = expansionCapBreach({
							node,
							depth,
							treeSize: storedTreeSize(getValues(accessor)),
							itemCap,
							depthCeiling,
						});
						closePicker();
						if (!breach) {
							apply();
							return;
						}
						const name = content.display_name || content.id;
						setPending({
							title: fillLabel(labels.capConfirmTitle, { name }),
							message: [
								breach.items &&
									fillLabel(labels.capItemsMessage, {
										name,
										adding: String(breach.items.adding),
										total: String(breach.items.total),
										cap: String(breach.items.cap),
									}),
								breach.depth &&
									fillLabel(labels.capDepthMessage, {
										name,
										levels: String(breach.depth.levels),
										cap: String(breach.depth.cap),
									}),
							]
								.filter(Boolean)
								.join(" "),
							confirmLabel: labels.capConfirm,
							apply,
						});
					} finally {
						expanding.current = false;
					}
				}

				function requestDelete(
					row: ReferenceRow,
					name: string,
					remove: () => void,
				) {
					if (hasAuthoredIntentsBelow(rows, rows.indexOf(row))) {
						setPending({
							title: fillLabel(labels.deleteConfirmTitle, { name }),
							message: fillLabel(labels.deleteConfirmMessage, { name }),
							confirmLabel: labels.deleteConfirm,
							apply: remove,
						});
					} else {
						remove();
					}
				}

				/** Leaves out the rows given in `mode`, in one change, asking
				 * first where a node's values would be lost. */
				function requestLeaveOut(
					targets: readonly ReferenceRow[],
					mode: ManipulationMode,
				) {
					const apply = () => {
						// Read when applied, not when asked: a confirmation applies
						// later, and the value may have moved on meanwhile.
						const current = getValues(accessor);
						const paths = targets.map((row) => row.path);
						const ids = targets.map((row) => row.reference._id);
						// Refused as a whole when together the nodes break a run
						// that holds now, which none may do alone (#543). The button
						// is disabled then already; this catches a value that moved
						// on while a confirmation was open.
						if (!coversGuard(current).keepsLeftOut(ids, mode)) return;
						formField.onChange(withLeftOutAt(current, paths, mode));
						setSelected(new Set());
					};
					const losing = targets.filter((row) =>
						losesValues(row.reference, mode),
					);
					if (losing.length === 0) {
						apply();
						return;
					}
					const name = losing.map(nameOf).join(", ");
					setPending({
						title: fillLabel(labels.leaveOutConfirmTitle, { name }),
						message: fillLabel(labels.leaveOutConfirmMessage, { name }),
						confirmLabel: labels.leaveOutConfirm,
						apply,
					});
				}

				/** Writes a replacement, asking first where a node of it would
				 * lose its values. */
				function saveReplacement(
					draft: ReplacementDraft,
					previous: string[] | null,
				) {
					setReplacing(null);
					const apply = () => {
						formField.onChange(
							withReplacement(getValues(accessor), draft, previous ?? []),
						);
						setSelected(new Set());
					};
					const run = draft.ids.length > 1;
					const losing = rows.filter((row) => {
						const at = draft.ids.indexOf(row.reference._id);
						if (at < 0) return false;
						// Only a lone replace keeps the mode chosen; a run's nodes
						// all take their branches with them.
						const mode = at === 0 && !run ? draft.mode : "itemWithChildren";
						return losesValues(row.reference, mode);
					});
					if (losing.length === 0) {
						apply();
						return;
					}
					const name = losing.map(nameOf).join(", ");
					setPending({
						title: fillLabel(labels.replaceConfirmTitle, { name }),
						message: fillLabel(labels.replaceConfirmMessage, { name }),
						confirmLabel: labels.replaceConfirm,
						apply,
					});
				}

				function requestUndoReplacement(draft: ReplacementDraft) {
					const first = rows.find((row) => row.reference._id === draft.ids[0]);
					const name = first ? nameOf(first) : draft.ids[0];
					setPending({
						title: fillLabel(labels.undoReplacementConfirmTitle, { name }),
						message: fillLabel(labels.undoReplacementConfirmMessage, {
							name,
						}),
						confirmLabel: labels.undoReplacementConfirm,
						apply: () =>
							formField.onChange(
								withoutReplacement(getValues(accessor), draft.ids),
							),
					});
				}

				function rowActions(
					shownRow: ReferenceRow,
					context: ReferenceRowContext,
				): ManipulationRowAction[] {
					if (!editable) return [];
					// What a node allows is read off the whole tree's row, whose
					// branch is the node's own (see `wholeRow`).
					const row = wholeRow(shownRow);
					const actions: ManipulationRowAction[] = [];
					const options = optionsOf(row);
					for (const mode of options.modes) {
						actions.push({
							value: `leave-out-${mode}`,
							label: leaveOutLabel(mode, labels),
							onSelect: () => requestLeaveOut([row], mode),
						});
					}
					if (replaceable(row, stateAt.get(row.key)?.dimmed)) {
						actions.push({
							value: "replace",
							label: labels.replace,
							onSelect: () =>
								openReplace(
									{ ids: [row.reference._id], mode: "itemWithChildren" },
									null,
								),
						});
					}
					const replacement = replacementOf(rows, row.reference._id);
					if (replacement) {
						actions.push(
							{
								value: "edit-replacement",
								label: labels.editReplacement,
								onSelect: () => openReplace(replacement, replacement.ids),
							},
							{
								value: "undo-replacement",
								label: labels.undoReplacement,
								onSelect: () => requestUndoReplacement(replacement),
							},
						);
					}
					if (referenceValuesEditable(row)) {
						const spec = referenceSpecOf(row.reference.id);
						// Only a Spec that asks for something: a drawer saying "no
						// values" is not an action.
						if (spec && declaredReferenceFields(spec).length > 0) {
							const specName = linkedSpecName(
								specSettings,
								targetBlueprints[row.reference.id],
								specNames,
							);
							actions.push({
								value: "edit-values",
								label: specName
									? fillLabel(labels.editNamedValues, { spec: specName })
									: labels.editValues,
								onSelect: () =>
									setFilling({
										path: row.path,
										id: row.reference.id,
										title: fillLabel(labels.valuesTitle, {
											spec: specName ?? labels.values,
											name: context.name,
										}),
									}),
							});
						}
					}
					if (annotation.length > 0 && annotatable(row)) {
						actions.push({
							value: "editorial-details",
							label: labels.editorialDetails,
							onSelect: () => {
								setAnnotating({
									path: row.path,
									title: fillLabel(labels.editorialDetailsTitle, {
										name: context.name,
									}),
									// An `include`'s values are its Reference Spec's,
									// not an annotation to start from.
									initial: annotationOf(row.reference),
								});
							},
						});
					}
					if (options.bringBack) {
						actions.push({
							value: "bring-back",
							label: labels.bringBack,
							onSelect: () =>
								formField.onChange(withBroughtBackAt(entries, row.path)),
						});
					}
					if (isMoved(row.reference)) {
						actions.push({
							value: "back-to-original-place",
							label: labels.backToOriginalPlace,
							onSelect: () =>
								formField.onChange(withoutMovedAt(entries, row.path)),
						});
					}
					if (toc && row.depth === 0) {
						actions.push({
							value: "reexpand",
							label: labels.reexpand,
							onSelect: () =>
								startReexpand(
									[row],
									fillLabel(labels.reexpandTitle, { name: context.name }),
								),
						});
					}
					if (isDeletable(row) && !filtered) {
						actions.push({
							value: "delete",
							label: labels.delete,
							danger: true,
							onSelect: () => requestDelete(row, context.name, context.remove),
						});
					}
					return actions;
				}

				return (
					<Box onKeyDown={find.onKeyDown}>
						{rows.length === 0 && (
							<Text fontSize="sm" color="fg.muted" fontStyle="italic">
								{labels.empty}
							</Text>
						)}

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
								{editable && toc && roots.length > 0 && (
									<Button
										size="xs"
										variant="outline"
										disabled={reexpanding !== null}
										onClick={() =>
											startReexpand(roots, labels.reexpandAllTitle)
										}
									>
										<RefreshCw size={12} />
										{labels.reexpandAll}
									</Button>
								)}
								{editable && outdated && counts.outdated > 0 && (
									<Button
										size="xs"
										variant="outline"
										onClick={() =>
											formField.onChange(
												withPinsRaised(getValues(accessor), outdated),
											)
										}
									>
										<CircleArrowUp size={12} />
										{labels.raiseAll}
									</Button>
								)}
								{editable && selection.length > 0 && (
									<>
										<Button
											size="xs"
											variant="outline"
											disabled={!selectionLeavable}
											onClick={() =>
												requestLeaveOut(selection, "itemWithChildren")
											}
										>
											{fillLabel(labels.leaveOutSelected, {
												count: String(selection.length),
											})}
										</Button>
										{selectedRun && (
											<Button
												size="xs"
												variant="outline"
												onClick={() =>
													openReplace(
														{ ids: selectedRun, mode: "itemWithChildren" },
														null,
													)
												}
											>
												{fillLabel(labels.replaceSelected, {
													count: String(selectedRun.length),
												})}
											</Button>
										)}
										<Button
											size="xs"
											variant="ghost"
											onClick={() => setSelected(new Set())}
										>
											{labels.clearSelection}
										</Button>
									</>
								)}
							</Flex>
						)}

						{filtered && shown.length === 0 && (
							<ManipulationFilterEmpty labels={labels} />
						)}

						<FieldLabelRowProvider row={labelRow.row}>
							<ReferenceTree
								// Mounted afresh for each filter: its folds are kept by
								// row, and a filter changes which rows there are. A
								// filtered tree opens unfolded — the nodes counted are
								// the answer, and folding them away would hide it.
								key={filter ?? "all"}
								opensFolded={!filtered}
								reorderable={!filtered}
								rows={shown}
								value={printed ? shownValue : entries}
								names={names}
								hrefFor={adapter.hrefFor}
								readOnly={!editable}
								// A document root dragged below another would read as a
								// `toc` node of that law: roots stay at the top level.
								dropDepthBounds={manipulationDropBounds}
								// An insert keeps every node under the parent it has:
								// adopting would move `toc` nodes without marking them
								// `moved` (ADR-0033), and take them out of their law.
								insertAdopts={false}
								onChange={(next, move) =>
									formField.onChange(
										move ? markMovedAt(next, move.paths) : next,
									)
								}
								depthCeiling={depthCeiling}
								onInsert={filtered ? undefined : setInsertRequest}
								atItemCap={atCap}
								reveal={reveal}
								label={config.name}
								fallbackLabel={labels.tree}
								strings={treeStrings}
								labelActions={
									<ReferenceFind
										// What the tree shows — filtered, or as printed — so
										// a match is a row the Reveal can land on.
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
									const id = row.reference._id;
									return (
										<ManipulationRowContent
											name={context.defaultContent}
											marks={manipulationMarks(row.reference, labels, {
												...state,
												outdated: isOutdatedPin(outdated, row.reference),
											})}
											dimmed={state?.dimmed}
											annotation={annotationText(
												row.reference,
												annotation,
												plugins,
											)}
											select={
												editable && selectable(row) ? (
													<ManipulationRowSelect
														name={context.name}
														checked={selected.has(id)}
														labels={labels}
														onChange={(checked) =>
															setSelected((last) => {
																const next = new Set(last);
																if (checked) next.add(id);
																else next.delete(id);
																return next;
															})
														}
													/>
												) : undefined
											}
										/>
									);
								}}
								renderRowActions={(row, context) => (
									<>
										<ManipulationPin
											contentId={row.reference.id}
											pin={row.reference.pin}
											name={context.name}
											fieldId={accessor}
											readOnly={context.readOnly}
											labels={labels}
											onChange={(next) =>
												formField.onChange(withPinAt(entries, row.path, next))
											}
										/>
										<ManipulationRowMenu
											name={context.name}
											actions={rowActions(row, context)}
											labels={labels}
										/>
									</>
								)}
							/>
						</FieldLabelRowProvider>

						{/* Off while printed, like every other edit: a Content added
						    there may not show in the printed view. */}
						{editable && (
							<Button
								size="sm"
								variant="outline"
								mt="1"
								disabled={atCap}
								onClick={() => setPicking(true)}
							>
								<Plus size={14} />
								{labels.addContent}
							</Button>
						)}

						{editable && (
							<ReferencePickerDrawer
								open={picking || insertRequest !== null}
								onClose={closePicker}
								onPick={(content, pin) => {
									void handleAdd(content, pin);
								}}
								blueprintIds={blueprints}
								excludeIds={excludeIds}
								fieldId={accessor}
								// With `toc` the host pins every node it returns, the
								// added one included, so the picker asks for no Pin.
								pinMode={toc ? "none" : settings?.pin_mode}
								destination={destination}
								title={labels.pickerTitle}
							/>
						)}

						{editable && replacing && (
							<ManipulationReplaceDrawer
								key={replacing.token}
								initial={replacing.initial}
								editing={replacing.previous !== null}
								rows={rows}
								names={names}
								replacementBlueprints={replacementBlueprints}
								fieldId={accessor}
								labels={labels}
								onClose={() => setReplacing(null)}
								onSave={(draft) => saveReplacement(draft, replacing.previous)}
							/>
						)}

						{editable && filling && (
							// Keyed by the path, so another node mounts a fresh drawer
							// rather than one still registered under the last one's
							// values.
							<ReferenceValuesDrawer
								key={filling.path.join(".")}
								open
								onClose={() => setFilling(null)}
								referenceSpec={referenceSpecOf(filling.id) ?? []}
								accessor={accessor}
								path={filling.path}
								name={filling.title}
								doneLabel={labels.valuesDone}
								emptyLabel={labels.valuesEmpty}
							/>
						)}

						{editable && annotating && (
							<ManipulationAnnotationDrawer
								key={annotating.path.join(".")}
								spec={annotation}
								initialValues={annotating.initial}
								title={annotating.title}
								labels={labels}
								onClose={() => setAnnotating(null)}
								onSave={(values) => {
									const path = annotating.path;
									setAnnotating(null);
									formField.onChange(
										withAnnotationAt(getValues(accessor), path, values),
									);
								}}
							/>
						)}

						{editable && (
							// Kept mounted, driven by `open` (anker's Modal mount
							// pattern); the session's token keys its body.
							<ManipulationReexpandDialog
								open={reexpanding !== null}
								session={reexpanding?.token ?? 0}
								title={reexpanding?.title ?? ""}
								diff={reexpanding?.ready?.diff ?? null}
								fieldId={accessor}
								labels={labels}
								onClose={closeReexpand}
								onConfirm={() => {
									const ready = reexpanding?.ready;
									if (!reexpanding || !ready) return;
									const current = getValues(accessor);
									if (current !== ready.basis) {
										// The value moved on while the dialog was open: the
										// Author confirms what applies (ADR-0033), so the
										// dialog shows the difference against it first.
										setReexpanding({
											...reexpanding,
											ready: {
												tocs: ready.tocs,
												basis: current,
												...reexpandAll(current, ready.tocs),
											},
										});
										return;
									}
									closeReexpand();
									formField.onChange(ready.value);
									setSelected(new Set());
								}}
							/>
						)}

						<Confirmation
							pending={pending}
							labels={labels}
							onClose={() => setPending(null)}
						/>
					</Box>
				);
			}}
		</FormField>
	);
}
ManipulationTreeField.displayName = "ManipulationTreeField";

/** Asks before an action would lose an Author's work: a delete with
 * Intents below, leaving out a node with values. */
function Confirmation({
	pending,
	labels,
	onClose,
}: {
	pending: PendingConfirmation | null;
	labels: Required<ManipulationTreeLabels>;
	onClose: () => void;
}) {
	return (
		<Modal
			open={pending !== null}
			onClose={onClose}
			header={pending?.title ?? ""}
			saveLabel={pending?.confirmLabel}
			cancelLabel={labels.cancel}
			onSave={() => {
				pending?.apply();
				onClose();
			}}
		>
			<Text fontSize="sm">{pending?.message}</Text>
		</Modal>
	);
}
Confirmation.displayName = "Confirmation";
