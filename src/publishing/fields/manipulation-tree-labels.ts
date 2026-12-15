// src/publishing/fields/manipulation-tree-labels.ts
import { useFieldTypeLabels } from "../../renderer/field-type-labels";

/**
 * Every string the Manipulation Tree's editor and read view show, so a
 * Consumer supplies its own — German, say — through SpecForm's labels:
 * `labels={{ fieldTypes: { manipulation_tree: { gap: "Lücke" } } }}`.
 *
 * `{name}` is the row's Content name, `{label}` a Pin's label, `{count}` a
 * number of nodes. Later slices (replace, annotate, re-expand, outdated,
 * counters) add their strings here, beside the marks and actions they belong
 * to.
 */
export interface ManipulationTreeLabels {
	/** The Add control, which opens the picker and appends a top-level node. */
	addContent?: string;
	/** What an empty tree says. */
	empty?: string;
	/** The picker drawer's title. */
	pickerTitle?: string;
	/** The mark of a node without a Pin: nothing In Force to pin to. */
	gap?: string;
	/** The mark's explanation, for a screen reader and a tooltip. */
	gapDescription?: string;
	/** The mark of an `exclude` node. */
	excluded?: string;
	/** The mark of a `replace` node. */
	replaced?: string;
	/** The mark of an `annotate` node. */
	annotated?: string;
	/** Appended to an `exclude`'s or `replace`'s mark for `itemOnly`. */
	modeItemOnly?: string;
	/** Appended to an `exclude`'s or `replace`'s mark for `childrenOnly`. */
	modeChildrenOnly?: string;
	/** The mark of a `toc` node moved by hand. */
	moved?: string;
	/** The mark of a child of an `itemOnly` `exclude`: printed in its
	 * parent's place. */
	movedUp?: string;
	/** The accessible name of a row's action menu; `{name}`. */
	rowActions?: string;
	/** The row action taking `moved` off a moved node. */
	backToOriginalPlace?: string;
	/** The row action deleting a top-level or `manual` node. */
	delete?: string;
	/** The row action leaving a node out with its branch (`itemWithChildren`). */
	leaveOut?: string;
	/** The row action leaving out the node alone (`itemOnly`). */
	leaveOutItemOnly?: string;
	/** The row action leaving out the node's children (`childrenOnly`). */
	leaveOutChildrenOnly?: string;
	/** The row action bringing a left-out node back as an `include`. */
	bringBack?: string;
	/** The accessible name of a row's selection box; `{name}`. */
	selectNode?: string;
	/** The action leaving out every selected node; `{count}`. */
	leaveOutSelected?: string;
	/** The action emptying the selection. */
	clearSelection?: string;
	/** The leave-out confirmation's title; `{name}` (several joined). */
	leaveOutConfirmTitle?: string;
	/** Why leaving out asks; `{name}`. */
	leaveOutConfirmMessage?: string;
	/** The leave-out confirmation's confirming button. */
	leaveOutConfirm?: string;
	/** The switch showing the tree as the Title prints it. */
	asPrinted?: string;
	/** The delete confirmation's title; `{name}`. */
	deleteConfirmTitle?: string;
	/** Why the delete asks; `{name}`. */
	deleteConfirmMessage?: string;
	/** The delete confirmation's confirming button. */
	deleteConfirm?: string;
	/** The confirmation's cancelling button. */
	cancel?: string;
	/** The accessible name of a node's Pin control; `{name}`, `{label}`. */
	pinOf?: string;
	/** A node's Pin control while it has no Pin; `{name}`. */
	choosePin?: string;
	/** What the Pin menu says while its targets are on their way. */
	pinTargetsLoading?: string;
	/** What the Pin menu says when the Content offers nothing to pin to. */
	noPinTargets?: string;
}

export const DEFAULT_MANIPULATION_TREE_LABELS: Required<ManipulationTreeLabels> =
	{
		addContent: "Add content",
		empty: "No contents yet.",
		pickerTitle: "Add content",
		gap: "Gap",
		gapDescription: "Nothing to pin to: no Release was In Force",
		excluded: "Left out",
		replaced: "Replaced",
		annotated: "Annotated",
		modeItemOnly: "this node only",
		modeChildrenOnly: "its children",
		moved: "Moved",
		movedUp: "Moved up",
		rowActions: "Actions for {name}",
		backToOriginalPlace: "Back to original place",
		delete: "Delete",
		leaveOut: "Leave out",
		leaveOutItemOnly: "Leave out this node only",
		leaveOutChildrenOnly: "Leave out its children",
		bringBack: "Bring back",
		selectNode: "Select {name}",
		leaveOutSelected: "Leave out {count} selected",
		clearSelection: "Clear selection",
		leaveOutConfirmTitle: "Leave out {name}?",
		leaveOutConfirmMessage:
			"{name} holds values the Title loses when it is left out.",
		leaveOutConfirm: "Leave out",
		asPrinted: "As printed",
		deleteConfirmTitle: "Delete {name}?",
		deleteConfirmMessage:
			"Nodes below {name} are left out, replaced or annotated. Deleting it loses them.",
		deleteConfirm: "Delete",
		cancel: "Cancel",
		pinOf: "Release of {name}: {label}",
		choosePin: "Choose a release for {name}",
		pinTargetsLoading: "Loading releases…",
		noPinTargets: "No releases on offer",
	};

/** The type id the labels are keyed by in `labels.fieldTypes`. */
export const MANIPULATION_TREE_TYPE = "manipulation_tree";

/** The Manipulation Tree's strings, as the surrounding SpecForm was given
 * them. */
export function useManipulationTreeLabels(): Required<ManipulationTreeLabels> {
	return useFieldTypeLabels<ManipulationTreeLabels>(
		MANIPULATION_TREE_TYPE,
		DEFAULT_MANIPULATION_TREE_LABELS,
	);
}

/** Fills a label's `{key}` placeholders. */
export function fillLabel(
	template: string,
	values: Record<string, string>,
): string {
	return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
		key in values ? values[key] : whole,
	);
}
