// src/publishing/fields/manipulation-tree-reexpand-dialog.tsx
import { Stack, Text } from "@chakra-ui/react";
import { Modal } from "@knkcs/anker/components";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import type { ManipulationIntent } from "../field-types/manipulation-tree";
import {
	type ReexpansionDiff,
	type ReexpansionNodeRef,
	reexpansionChangesNothing,
} from "../field-types/manipulation-tree-reexpand";
import {
	fillLabel,
	type ManipulationTreeLabels,
} from "./manipulation-tree-labels";

/** The mark an Intent shows, as the tree's rows show it. */
function intentLabel(
	intent: ManipulationIntent,
	labels: Required<ManipulationTreeLabels>,
): string {
	if (intent === "exclude") return labels.excluded;
	if (intent === "replace") return labels.replaced;
	if (intent === "annotate") return labels.annotated;
	return intent;
}

/** Every Content id a diff names, for one batch of names. */
function idsOf(diff: ReexpansionDiff | null): string[] {
	if (!diff) return [];
	const refs: ReexpansionNodeRef[] = [
		...diff.added,
		...diff.removed,
		...diff.moved,
		...diff.repinned,
		...diff.lost,
	];
	return [...new Set(refs.map((each) => each.id))];
}

/**
 * Re-Expansion's confirmation (ADR-0033): what re-reading a law's table of
 * contents changes — new, removed, moved and re-pinned nodes, and the
 * manipulations losing their target — before anything does. Confirming
 * applies it; cancelling changes nothing. `diff` is null while the tables of
 * contents are still on their way.
 */
export function ManipulationReexpandDialog({
	title,
	diff,
	fieldId,
	labels,
	onConfirm,
	onClose,
}: {
	title: string;
	diff: ReexpansionDiff | null;
	fieldId: string;
	labels: Required<ManipulationTreeLabels>;
	onConfirm: () => void;
	onClose: () => void;
}) {
	// The new nodes are not in the tree yet, so the rows' names do not
	// cover them: the dialog asks for its own.
	const { names } = useResolvedContentNames(idsOf(diff), fieldId);
	const nameOf = (ref: ReexpansionNodeRef) => names[ref.id] ?? ref.id;
	const pinLabel = (pin: string | undefined) => pin ?? labels.gap;

	return (
		<Modal
			open
			onClose={onClose}
			header={title}
			saveLabel={labels.reexpandConfirm}
			cancelLabel={labels.cancel}
			saveDisabled={diff === null}
			onSave={onConfirm}
		>
			{diff === null ? (
				<Text fontSize="sm" color="fg.muted">
					{labels.reexpandLoading}
				</Text>
			) : reexpansionChangesNothing(diff) ? (
				<Text fontSize="sm" data-testid="reexpand-nothing">
					{labels.reexpandNothing}
				</Text>
			) : (
				<Stack gap="4" data-testid="manipulation-reexpand-diff">
					<DiffSection
						kind="added"
						heading={labels.reexpandAdded}
						items={diff.added.map(nameOf)}
					/>
					<DiffSection
						kind="removed"
						heading={labels.reexpandRemoved}
						items={diff.removed.map(nameOf)}
					/>
					<DiffSection
						kind="moved"
						heading={labels.reexpandMoved}
						items={diff.moved.map(nameOf)}
					/>
					<DiffSection
						kind="repinned"
						heading={labels.reexpandRepinned}
						items={diff.repinned.map((each) =>
							fillLabel(labels.reexpandRepin, {
								name: nameOf(each),
								from: pinLabel(each.from),
								to: pinLabel(each.to),
							}),
						)}
					/>
					<DiffSection
						kind="lost"
						heading={labels.reexpandLost}
						items={diff.lost.map((each) =>
							each.reason === "uncovered"
								? fillLabel(labels.reexpandLostUncovered, {
										name: nameOf(each),
									})
								: fillLabel(labels.reexpandLostRemoved, {
										name: nameOf(each),
										intent: intentLabel(each.intent, labels),
									}),
						)}
					/>
				</Stack>
			)}
		</Modal>
	);
}
ManipulationReexpandDialog.displayName = "ManipulationReexpandDialog";

/** One kind of change, with what it names; nothing when it names none. */
function DiffSection({
	kind,
	heading,
	items,
}: {
	kind: string;
	heading: string;
	items: string[];
}) {
	if (items.length === 0) return null;
	return (
		<Stack gap="1" data-testid={`reexpand-${kind}`}>
			<Text fontSize="sm" fontWeight="semibold">
				{heading} ({items.length})
			</Text>
			<Stack as="ul" gap="0.5" ps="4" listStyleType="disc">
				{items.map((item, index) => (
					// Two nodes may name the same Content: the index keeps them apart.
					// biome-ignore lint/suspicious/noArrayIndexKey: a static list
					<Text as="li" key={index} fontSize="sm">
						{item}
					</Text>
				))}
			</Stack>
		</Stack>
	);
}
DiffSection.displayName = "DiffSection";
