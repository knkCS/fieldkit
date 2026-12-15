// src/publishing/fields/manipulation-tree-field.tsx
import { Box, Flex, Text } from "@chakra-ui/react";
import { Button } from "@knkcs/anker/atoms";
import { Modal } from "@knkcs/anker/components";
import { FormField } from "@knkcs/anker/forms";
import { Plus } from "lucide-react";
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
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import { useStableValue } from "../../renderer/hooks/use-stable-value";
import { useFieldKit } from "../../renderer/provider";
import {
	referenceDepthCeiling,
	referenceItemCap,
} from "../../schema/field-types/reference";
import type { FieldProps } from "../../schema/plugin";
import { referenceBlueprintIds } from "../../schema/reference";
import {
	type ReferenceRow,
	readReferenceTree,
} from "../../schema/reference-tree";
import type {
	ManipulationMode,
	ManipulationTreeSettings,
} from "../field-types/manipulation-tree";
import {
	fillLabel,
	type ManipulationTreeLabels,
	useManipulationTreeLabels,
} from "./manipulation-tree-labels";
import {
	addedNode,
	asPrinted,
	coveredNodeIds,
	hasAuthoredIntentsBelow,
	isDeletable,
	isMoved,
	leaveOutOptions,
	losesValues,
	manipulationDropBounds,
	manipulationMarks,
	manipulationRowStates,
	markMovedAt,
	topLevelContentIds,
	withBroughtBackAt,
	withLeftOutAt,
	withoutMovedAt,
	withPinAt,
} from "./manipulation-tree-model";
import {
	AsPrintedSwitch,
	ManipulationPin,
	type ManipulationRowAction,
	ManipulationRowContent,
	ManipulationRowMenu,
	ManipulationRowSelect,
} from "./manipulation-tree-row";

/** An action that asks first: what the dialog says, and what to do on yes. */
interface PendingConfirmation {
	title: string;
	message: string;
	confirmLabel: string;
	apply: () => void;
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
 */
export function ManipulationTreeField({
	field,
	readOnly,
}: FieldProps<ManipulationTreeSettings>) {
	const { adapters } = useFieldKit();
	const { config, settings } = field;
	const accessor = config.api_accessor;
	const adapter = adapters.reference;
	const labels = useManipulationTreeLabels();
	const reportToc = useAdapterErrorReporter(
		accessor,
		"Reference adapter failed",
	);

	const [picking, setPicking] = useState(false);
	const [insertRequest, setInsertRequest] =
		useState<ReferenceInsertRequest | null>(null);
	const [reveal, setReveal] = useState<ReferenceReveal | null>(null);
	const [pending, setPending] = useState<PendingConfirmation | null>(null);
	const [printed, setPrinted] = useState(false);
	// By `_id` (ADR-0023), not by row key: a move renames rows, and the nodes
	// an Author picked stay picked.
	const [selected, setSelected] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	// A pick whose table of contents is still on its way: a second pick in
	// the meantime would land a second node in a place the first one moved.
	const expanding = useRef(false);

	const blueprints = useStableValue(referenceBlueprintIds(settings));
	const { getValues } = useFormContext();
	const value = useWatch({ name: accessor });
	const entries: unknown[] = Array.isArray(value) ? value : [];
	const rows = useMemo(() => readReferenceTree(value), [value]);
	const shown = useMemo(
		() => (printed ? readReferenceTree(asPrinted(value)) : rows),
		[printed, value, rows],
	);
	const states = useMemo(() => manipulationRowStates(shown), [shown]);
	const stateAt = useMemo(
		() => new Map(shown.map((row, index) => [row.key, states[index]])),
		[shown, states],
	);
	const covered = useMemo(() => coveredNodeIds(entries), [entries]);
	const { names, nameState } = useResolvedContentNames(
		rows.map((row) => row.reference.id),
		accessor,
	);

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
	const optionsOf = (row: ReferenceRow) => leaveOutOptions(row, covered);
	const selectable = (row: ReferenceRow) => {
		const options = optionsOf(row);
		return !options.bringBack && options.modes.length > 0;
	};
	const selection = rows.filter(
		(row) => selected.has(row.reference._id) && selectable(row),
	);
	const nameOf = (row: ReferenceRow) =>
		names[row.reference.id] ?? row.reference.id;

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
						const node = addedNode({
							id: content.id,
							pin,
							fromToc,
							depth: request?.depth ?? 0,
						});
						if (request) request.commit(node);
						else {
							// Read again after the await: the value the pick was made
							// against may have moved on while `toc` answered.
							const current = getValues(accessor);
							formField.onChange([
								...(Array.isArray(current) ? current : []),
								node,
							]);
						}
						closePicker();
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
						formField.onChange(
							withLeftOutAt(
								getValues(accessor),
								targets.map((row) => row.path),
								mode,
							),
						);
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

				function rowActions(
					row: ReferenceRow,
					context: ReferenceRowContext,
				): ManipulationRowAction[] {
					if (!editable) return [];
					const actions: ManipulationRowAction[] = [];
					const options = optionsOf(row);
					for (const mode of options.modes) {
						actions.push({
							value: `leave-out-${mode}`,
							label: leaveOutLabel(mode, labels),
							onSelect: () => requestLeaveOut([row], mode),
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
					if (isDeletable(row)) {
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
							<Flex align="center" gap="3" mb="1" wrap="wrap">
								<AsPrintedSwitch
									checked={printed}
									onChange={setPrinted}
									labels={labels}
								/>
								{editable && selection.length > 0 && (
									<>
										<Button
											size="xs"
											variant="outline"
											onClick={() =>
												requestLeaveOut(selection, "itemWithChildren")
											}
										>
											{fillLabel(labels.leaveOutSelected, {
												count: String(selection.length),
											})}
										</Button>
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

						<FieldLabelRowProvider row={labelRow.row}>
							<ReferenceTree
								rows={shown}
								value={printed ? asPrinted(entries) : entries}
								names={names}
								hrefFor={adapter.hrefFor}
								readOnly={!editable}
								// A document root dragged below another would read as a
								// `toc` node of that law: roots stay at the top level.
								dropDepthBounds={manipulationDropBounds}
								// An insert keeps every node under the parent it has:
								// adopting would re-parent `toc` nodes without `moved`
								// (ADR-0033), and take them out of their law.
								insertAdopts={false}
								onChange={(next, move) =>
									formField.onChange(
										move ? markMovedAt(next, move.paths) : next,
									)
								}
								depthCeiling={depthCeiling}
								onInsert={setInsertRequest}
								atItemCap={atCap}
								reveal={reveal}
								label={config.name}
								labelActions={
									<ReferenceFind
										rows={rows}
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
									const id = row.reference._id;
									return (
										<ManipulationRowContent
											name={context.defaultContent}
											marks={manipulationMarks(row.reference, labels, state)}
											dimmed={state?.dimmed}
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

						{!readOnly && (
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

						{!readOnly && (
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
