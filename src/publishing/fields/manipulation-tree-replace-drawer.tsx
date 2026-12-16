// src/publishing/fields/manipulation-tree-replace-drawer.tsx
/**
 * The Manipulation Tree's replace drawer (ADR-0033, #489): what replaces a
 * node or a run of nodes, in which mode, and — where the host renders one —
 * a preview of what the Title then prints. The rules it edits by are the pure
 * functions in `manipulation-tree-model.ts`; this draws them and hands the
 * finished {@link ReplacementDraft} back to the field, which writes it.
 */
import { Box, Flex, Stack, Text } from "@chakra-ui/react";
import { Button } from "@knkcs/anker/atoms";
import { DrawerRoot } from "@knkcs/anker/components";
import { useEffect, useMemo, useState } from "react";
import { ReferencePickerDrawer } from "../../renderer/fields/reference-picker-drawer";
import { useAdapterErrorReporter } from "../../renderer/hooks/use-adapter-error-reporter";
import { useResolvedContentNames } from "../../renderer/hooks/use-resolved-content-names";
import { useFieldKit } from "../../renderer/provider";
import type { ReferenceRow } from "../../schema/reference-tree";
import type {
	ManipulationMode,
	ManipulationReplacement,
} from "../field-types/manipulation-tree";
import {
	fillLabel,
	type ManipulationTreeLabels,
} from "./manipulation-tree-labels";
import {
	extendRun,
	type ReplacementDraft,
	replacedContents,
	shrinkRun,
} from "./manipulation-tree-model";
import { useNodePinTargets } from "./manipulation-tree-row";

/** Nothing is excluded from a replacement's picker: the same NA-Vermerk may
 * well stand in several places. Stable, as the picker's search wants it. */
const NO_EXCLUDED: string[] = [];

/** The modes in the order the drawer offers them. */
const MODES: readonly ManipulationMode[] = [
	"itemWithChildren",
	"itemOnly",
	"childrenOnly",
];

function modeLabel(
	mode: ManipulationMode,
	labels: Required<ManipulationTreeLabels>,
): string {
	if (mode === "itemOnly") return labels.replaceModeItemOnly;
	if (mode === "childrenOnly") return labels.replaceModeChildrenOnly;
	return labels.replaceModeItemWithChildren;
}

export interface ManipulationReplaceDrawerProps {
	/** The replacement as it stands when the drawer opens: a fresh one names
	 * its nodes and no Content yet. The drawer keeps its own copy from there;
	 * remount it (a `key`) to start again. */
	initial: ReplacementDraft;
	/** Whether it edits a replacement already in the value — the title says
	 * so. */
	editing: boolean;
	/** The tree's rows, depth-first, for the run's names and its neighbours. */
	rows: readonly ReferenceRow[];
	/** The resolved Content names, by Content id. */
	names: Record<string, string>;
	/** The Field's `replacement_blueprints`: all the picker offers. */
	replacementBlueprints: string[];
	/** The Field's Accessor, so an Adapter failure names it. */
	fieldId: string;
	labels: Required<ManipulationTreeLabels>;
	onSave: (draft: ReplacementDraft) => void;
	onClose: () => void;
}

/**
 * The drawer itself. Save stays disabled until a Content is chosen — core
 * saved a replacement replacing with nothing, a defect not ported. The mode
 * is offered for one node with children only: a leaf has no branch to treat
 * apart, and a run is `itemWithChildren` by rule. Extending and shrinking
 * move the run's ends by the neighbouring row ({@link extendRun}) — stepping
 * over nodes left out already, or taking the whole branch above — across a
 * parent's end too. The picker opens in place of the drawer, not on top of
 * it, so one drawer is open at a time.
 */
export function ManipulationReplaceDrawer({
	initial,
	editing,
	rows,
	names,
	replacementBlueprints,
	fieldId,
	labels,
	onSave,
	onClose,
}: ManipulationReplaceDrawerProps) {
	const { adapters } = useFieldKit();
	const adapter = adapters.reference;
	const [draft, setDraft] = useState<ReplacementDraft>(initial);
	const [picking, setPicking] = useState(false);
	// The name the picker showed, until the names a fetch resolves arrive.
	const [pickedName, setPickedName] = useState<string | null>(null);

	const byId = useMemo(
		() => new Map(rows.map((row) => [row.reference._id, row])),
		[rows],
	);
	const nameOfNode = (id: string) => {
		const row = byId.get(id);
		if (!row) return id;
		return names[row.reference.id] ?? row.reference.id;
	};
	const first = byId.get(draft.ids[0]);
	const single = draft.ids.length === 1;
	const offersModes = single && first !== undefined && first.height > 0;

	const chosen = draft.with;
	const { names: chosenNames } = useResolvedContentNames(
		chosen ? [chosen.id] : [],
		fieldId,
	);
	const chosenName = chosen
		? (chosenNames[chosen.id] ?? pickedName ?? chosen.id)
		: null;
	const { targets } = useNodePinTargets(chosen?.id ?? "", fieldId);
	const chosenPin = chosen?.pin
		? (targets.find((target) => target.id === chosen.pin)?.label ?? chosen.pin)
		: null;

	const covers = useMemo(
		() => replacedContents(rows, draft.ids),
		[rows, draft.ids],
	);
	const preview = useReplacementPreview(chosen, covers, fieldId);

	// Editing, the stored run's nodes are read as they come back on save, so
	// a node shrunk out can be taken in again.
	const previous = editing ? initial.ids : [];
	const above = extendRun(rows, draft.ids, "above", previous);
	const aboveBranch = extendRun(rows, draft.ids, "aboveBranch", previous);
	const below = extendRun(rows, draft.ids, "below", previous);
	const fewer = draft.ids.length > 1;
	const setIds = (ids: string[] | null) => {
		if (ids) setDraft((last) => ({ ...last, ids }));
	};

	const title = editing
		? labels.editReplacementTitle
		: single
			? fillLabel(labels.replaceTitle, { name: nameOfNode(draft.ids[0]) })
			: fillLabel(labels.replaceRunTitle, {
					count: String(draft.ids.length),
				});

	return (
		<>
			<DrawerRoot
				open={!picking}
				onClose={onClose}
				title={title}
				saveLabel={labels.save}
				closeLabel={labels.cancel}
				saveButtonDisabled={!chosen}
				onSave={() => {
					if (draft.with) onSave(draft);
				}}
			>
				<Stack gap="5" data-testid="manipulation-replace-drawer">
					<Stack gap="2">
						<Text fontSize="sm" fontWeight="semibold">
							{labels.replaces}
						</Text>
						<Stack gap="1" as="ol" data-testid="manipulation-replace-run">
							{draft.ids.map((id) => (
								<Text as="li" key={id} fontSize="sm" listStyleType="none">
									{nameOfNode(id)}
								</Text>
							))}
						</Stack>
						<Flex gap="2" wrap="wrap">
							<Button
								size="xs"
								variant="outline"
								disabled={!above}
								onClick={() => setIds(above)}
							>
								{labels.extendAbove}
							</Button>
							{/* Only where the row above lies inside a sibling's branch:
							    elsewhere "Extend above" takes that sibling already. */}
							{aboveBranch && (
								<Button
									size="xs"
									variant="outline"
									onClick={() => setIds(aboveBranch)}
								>
									{labels.extendAboveBranch}
								</Button>
							)}
							<Button
								size="xs"
								variant="outline"
								disabled={!below}
								onClick={() => setIds(below)}
							>
								{labels.extendBelow}
							</Button>
							<Button
								size="xs"
								variant="ghost"
								disabled={!fewer}
								onClick={() => setIds(shrinkRun(draft.ids, "above"))}
							>
								{labels.shrinkAbove}
							</Button>
							<Button
								size="xs"
								variant="ghost"
								disabled={!fewer}
								onClick={() => setIds(shrinkRun(draft.ids, "below"))}
							>
								{labels.shrinkBelow}
							</Button>
						</Flex>
					</Stack>

					<Stack gap="2">
						<Text fontSize="sm" fontWeight="semibold">
							{labels.replacement}
						</Text>
						{chosen ? (
							<Flex gap="2" align="baseline" wrap="wrap">
								<Text fontSize="sm">{chosenName}</Text>
								{chosenPin && (
									<Text fontSize="xs" color="fg.muted">
										{chosenPin}
									</Text>
								)}
							</Flex>
						) : (
							<Text fontSize="sm" color="fg.muted" fontStyle="italic">
								{labels.noReplacementChosen}
							</Text>
						)}
						<Box>
							<Button
								size="xs"
								variant="outline"
								onClick={() => setPicking(true)}
							>
								{chosen ? labels.changeContent : labels.chooseContent}
							</Button>
						</Box>
					</Stack>

					{offersModes && (
						<Stack gap="2">
							<Text fontSize="sm" fontWeight="semibold">
								{labels.replaceMode}
							</Text>
							<Flex gap="2" wrap="wrap">
								{MODES.map((mode) => (
									<Button
										key={mode}
										size="xs"
										variant={draft.mode === mode ? "solid" : "outline"}
										aria-pressed={draft.mode === mode}
										onClick={() => setDraft((last) => ({ ...last, mode }))}
									>
										{modeLabel(mode, labels)}
									</Button>
								))}
							</Flex>
						</Stack>
					)}

					{adapter?.previewReplacement && chosen && (
						<Stack gap="2" data-testid="manipulation-replace-preview">
							<Text fontSize="sm" fontWeight="semibold">
								{labels.preview}
							</Text>
							{preview.loading ? (
								<Text fontSize="sm" color="fg.muted">
									{labels.previewLoading}
								</Text>
							) : (
								<Text
									fontSize="sm"
									whiteSpace="pre-wrap"
									borderWidth="1px"
									borderColor="border"
									borderRadius="md"
									p="3"
								>
									{preview.text}
								</Text>
							)}
						</Stack>
					)}
				</Stack>
			</DrawerRoot>

			<ReferencePickerDrawer
				open={picking}
				onClose={() => setPicking(false)}
				onPick={(content, pin) => {
					setDraft((last) => ({
						...last,
						with: pin ? { id: content.id, pin } : { id: content.id },
					}));
					setPickedName(content.display_name);
					setPicking(false);
				}}
				blueprintIds={replacementBlueprints}
				excludeIds={NO_EXCLUDED}
				fieldId={fieldId}
				// A Manipulation Tree's Pins are Releases (ADR-0033): the
				// replacing Content is pinned like every node, where the host
				// lists Releases at all.
				pinMode={adapter?.listPinTargets ? "release" : "none"}
				destination={fillLabel(labels.replaceDestination, {
					name: draft.ids.map(nameOfNode).join(", "),
				})}
				title={labels.replacePickerTitle}
				// A run is replaced by one generated Content, an NA-Vermerk: a
				// host that can tell offers only those.
				generatedOnly={!single}
			/>
		</>
	);
}
ManipulationReplaceDrawer.displayName = "ManipulationReplaceDrawer";

/**
 * The host's rendering of a replacement through the reference Adapter's
 * `previewReplacement`, asked again whenever the Content or the run changes.
 * A late answer to an earlier question is dropped; a rejected call is
 * reported and shows nothing. Without the method nothing is asked.
 */
function useReplacementPreview(
	chosen: ManipulationReplacement | undefined,
	covers: ManipulationReplacement[],
	fieldId: string,
): { text: string; loading: boolean } {
	const { adapters } = useFieldKit();
	const adapter = adapters.reference;
	const report = useAdapterErrorReporter(fieldId, "Reference adapter failed");
	const [state, setState] = useState({ text: "", loading: false });
	// Keyed by content, not identity: the run's list is rebuilt per render.
	const question = chosen ? JSON.stringify({ with: chosen, covers }) : "";

	useEffect(() => {
		const render = adapter?.previewReplacement;
		if (!adapter || !render || !question) {
			setState({ text: "", loading: false });
			return;
		}
		let cancelled = false;
		setState({ text: "", loading: true });
		render
			.call(adapter, JSON.parse(question))
			.then((text) => {
				if (!cancelled) setState({ text, loading: false });
			})
			.catch((error: unknown) => {
				if (cancelled) return;
				setState({ text: "", loading: false });
				report(error);
			});
		return () => {
			cancelled = true;
		};
	}, [adapter, question, report]);

	return state;
}
