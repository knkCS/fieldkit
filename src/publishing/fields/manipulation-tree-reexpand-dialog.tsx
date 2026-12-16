// src/publishing/fields/manipulation-tree-reexpand-dialog.tsx
import { Stack, Text } from "@chakra-ui/react";
import { Modal } from "@knkcs/anker/components";
import { useRef } from "react";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import {
	type AuthoredIntent,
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
	intent: AuthoredIntent,
	labels: Required<ManipulationTreeLabels>,
): string {
	if (intent === "exclude") return labels.excluded;
	if (intent === "replace") return labels.replaced;
	return labels.annotated;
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
		...diff.unlisted,
	];
	return [...new Set(refs.map((each) => each.id))];
}

/**
 * Re-Expansion's confirmation (ADR-0033): what re-reading a law's table of
 * contents changes — new, removed, moved and re-pinned nodes, and the
 * Intents losing their target — before anything does. Confirming
 * applies it; cancelling changes nothing. `diff` is null while the tables of
 * contents are still on their way.
 *
 * Kept mounted and driven by `open` (anker's Modal mount pattern): a dialog
 * mounted open or unmounted while open leaks zag's body scroll lock under
 * StrictMode. `session` keys the body, so each opening starts fresh.
 */
export function ManipulationReexpandDialog({
	open,
	session,
	title,
	diff,
	fieldId,
	labels,
	onConfirm,
	onClose,
}: {
	open: boolean;
	session: number;
	title: string;
	diff: ReexpansionDiff | null;
	fieldId: string;
	labels: Required<ManipulationTreeLabels>;
	onConfirm: () => void;
	onClose: () => void;
}) {
	// What the dialog showed while open, kept through its closing
	// animation: the session is gone by then, and its title and diff with it.
	const shown = useRef({ title, diff });
	if (open) shown.current = { title, diff };
	({ title, diff } = shown.current);
	// The new nodes are not in the tree yet, so the rows' names do not
	// cover them: the dialog asks for its own.
	const { names } = useResolvedContentNames(idsOf(diff), fieldId);
	const nameOf = (ref: ReexpansionNodeRef) => names[ref.id] ?? ref.id;
	const pinLabel = (pin: string | undefined) => pin ?? labels.gap;

	return (
		<Modal
			open={open}
			lazyMount
			unmountOnExit
			onClose={onClose}
			header={title}
			saveLabel={labels.reexpandConfirm}
			cancelLabel={labels.cancel}
			saveDisabled={diff === null}
			onSave={onConfirm}
		>
			<Stack gap="4" key={session}>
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
							countLabel={labels.reexpandSection}
							kind="added"
							heading={labels.reexpandAdded}
							items={diff.added.map(nameOf)}
						/>
						<DiffSection
							countLabel={labels.reexpandSection}
							kind="removed"
							heading={labels.reexpandRemoved}
							items={diff.removed.map(nameOf)}
						/>
						<DiffSection
							countLabel={labels.reexpandSection}
							kind="moved"
							heading={labels.reexpandMoved}
							items={diff.moved.map(nameOf)}
						/>
						<DiffSection
							countLabel={labels.reexpandSection}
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
							countLabel={labels.reexpandSection}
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
				{diff && (
					// Changes nothing, so shown whether or not anything else does.
					<DiffSection
						countLabel={labels.reexpandSection}
						kind="unlisted"
						heading={labels.reexpandUnlisted}
						items={diff.unlisted.map(nameOf)}
					/>
				)}
			</Stack>
		</Modal>
	);
}
ManipulationReexpandDialog.displayName = "ManipulationReexpandDialog";

/** One kind of change, with what it names; nothing when it names none. */
function DiffSection({
	kind,
	heading,
	items,
	countLabel,
}: {
	kind: string;
	heading: string;
	items: string[];
	/** The heading with its count: `{heading}`, `{count}`. */
	countLabel: string;
}) {
	if (items.length === 0) return null;
	return (
		<Stack gap="1" data-testid={`reexpand-${kind}`}>
			<Text fontSize="sm" fontWeight="semibold">
				{fillLabel(countLabel, {
					heading,
					count: String(items.length),
				})}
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
