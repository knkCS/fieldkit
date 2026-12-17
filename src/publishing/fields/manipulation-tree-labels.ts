// src/publishing/fields/manipulation-tree-labels.ts
import { useFieldTypeLabels } from "../../renderer/field-type-labels";
import type { ReferenceFindStrings } from "../../renderer/fields/reference-find";
import type { ReferenceTreeStrings } from "../../renderer/fields/reference-tree";

/**
 * Every string the Manipulation Tree's editor and read view show, so a
 * Consumer supplies its own — German, say — through SpecForm's labels:
 * `labels={{ fieldTypes: { manipulation_tree: { gap: "Lücke" } } }}`.
 *
 * `{name}` is the row's Content name, `{label}` a Pin's label, `{count}` a
 * number of nodes, `{spec}` a Reference Spec's name, `{from}` and `{to}` a
 * node's Pin before and after a re-expansion, `{intent}` an Intent's mark.
 * Each slice adds its strings here, beside the marks and actions they
 * belong to.
 */
export interface ManipulationTreeLabels {
	/** What a long tree's scroll box is called for a screen reader where the
	 * Field has no name. */
	tree?: string;
	/** A row's drag handle; `{name}`. Passed to the Reference Tree the
	 * editor is built on, as the four below are. */
	reorder?: string;
	/** A row's Remove button, where the tree offers its own; `{name}`.
	 * The editor draws its own row actions today, so this and `valuesBadge`
	 * reach the screen only for a Consumer whose row actions keep the tree's
	 * (`ReferenceRowContext.defaultActions`). The English matches
	 * `ReferenceTree`'s own defaults, and moves with them. */
	remove?: string;
	/** A row's values badge, where the tree offers its own; `{name}`,
	 * `{filled}` and `{asked}` (how many of the Reference Spec's Fields hold
	 * a value, and how many it asks for). */
	valuesBadge?: string;
	/** What a drag announces while letting go would take `{count}` nodes
	 * under the one dragged; `adoptingOne` where it is one. */
	adopting?: string;
	/** The same for exactly one node; `{count}`. */
	adoptingOne?: string;
	/** A row's fold button while its branch is folded; `{name}`. Passed to
	 * the Reference Tree under the editor and the read view, as the nine
	 * below are. */
	expand?: string;
	/** A row's fold button while its branch is open; `{name}`. */
	collapse?: string;
	/** The label row's button opening every branch. */
	expandAll?: string;
	/** The label row's button folding every branch. */
	collapseAll?: string;
	/** What a screen reader hears when Find reveals a node; `{name}`. */
	revealed?: string;
	/** An insertion strip's sentence at the top level, and the add drawer's
	 * where it appends to an empty tree. */
	insertAsRoot?: string;
	/** An insertion strip's sentence placing a node first under `{name}`. */
	insertAsChild?: string;
	/** An insertion strip's sentence placing a node beside `{name}` — also
	 * the add drawer's where it appends after the last top-level node. */
	insertAsSibling?: string;
	/** What every insertion strip says, inert, while the tree holds
	 * `max_items`. */
	insertAtCap?: string;
	/** Find's name: its button's, its input's and its tooltip's. */
	find?: string;
	/** What Find's empty input shows. */
	findPlaceholder?: string;
	/** Find's button stepping to the previous match. */
	findPrevious?: string;
	/** Find's button stepping to the next match. */
	findNext?: string;
	/** What Find's counter says when nothing matched. */
	findNoMatches?: string;
	/** What it says instead while names are still arriving and nothing
	 * matched yet. */
	findResolving?: string;
	/** Find's counter; `{position}` (the match it is on) and `{total}`. */
	findCount?: string;
	/** Appended to the counter, after " · ", while names still arrive. */
	findResolvingNames?: string;
	/** Appended to the counter, after " · ", where some names never came. */
	findNamesUnresolved?: string;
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
	/** Beside a `replace` node's mark: the Content replacing it; `{name}`. */
	replacedBy?: string;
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
	/** The row action opening the replace drawer on one node. */
	replace?: string;
	/** The row action opening the replace drawer on a replacement, from its
	 * `replace` node or a node it covers. */
	editReplacement?: string;
	/** The row action undoing a replacement, after a confirmation. */
	undoReplacement?: string;
	/** The action replacing every selected node — a run — by one Content;
	 * `{count}`. */
	replaceSelected?: string;
	/** The replace drawer's title for one node; `{name}`. */
	replaceTitle?: string;
	/** The replace drawer's title for a run; `{count}`. */
	replaceRunTitle?: string;
	/** The replace drawer's title while editing a replacement. */
	editReplacementTitle?: string;
	/** The heading over the nodes a replacement stands for. */
	replaces?: string;
	/** The heading over the Content replacing them. */
	replacement?: string;
	/** What the replace drawer says before a Content is chosen. */
	noReplacementChosen?: string;
	/** The button opening the picker before a Content is chosen. */
	chooseContent?: string;
	/** The button opening the picker to swap the chosen Content. */
	changeContent?: string;
	/** The picker's title, choosing the replacing Content. */
	replacePickerTitle?: string;
	/** Where the picked Content lands, as the picker states it; `{name}`. */
	replaceDestination?: string;
	/** The heading over the replace modes. */
	replaceMode?: string;
	/** The replace mode `itemWithChildren`. */
	replaceModeItemWithChildren?: string;
	/** The replace mode `itemOnly`: the node's children stay. */
	replaceModeItemOnly?: string;
	/** The replace mode `childrenOnly`: the node stays. */
	replaceModeChildrenOnly?: string;
	/** Grows a replacement by the node above it. */
	extendAbove?: string;
	/** Grows a replacement by the whole branch above it: the sibling whose
	 * last descendant "Extend above" would take. */
	extendAboveBranch?: string;
	/** Grows a replacement by the node below it. */
	extendBelow?: string;
	/** Takes a replacement's first node out of it. */
	shrinkAbove?: string;
	/** Takes a replacement's last node out of it. */
	shrinkBelow?: string;
	/** The heading over the host's preview of a replacement. */
	preview?: string;
	/** What the preview says while the host renders it. */
	previewLoading?: string;
	/** The replace drawer's saving button. */
	save?: string;
	/** The replace confirmation's title, where values are lost; `{name}`. */
	replaceConfirmTitle?: string;
	/** Why replacing asks; `{name}`. */
	replaceConfirmMessage?: string;
	/** The replace confirmation's confirming button. */
	replaceConfirm?: string;
	/** The undo confirmation's title; `{name}`. */
	undoReplacementConfirmTitle?: string;
	/** What undoing brings back; `{name}`. */
	undoReplacementConfirmMessage?: string;
	/** The undo confirmation's confirming button. */
	undoReplacementConfirm?: string;
	/** The row action on a document root editing its Reference Spec values,
	 * where the Spec has no name. */
	editValues?: string;
	/** The same, named after the linked Reference Spec; `{spec}`. */
	editNamedValues?: string;
	/** The values drawer's title; `{spec}` (the Spec's name, or
	 * `values`), `{name}`. */
	valuesTitle?: string;
	/** What `{spec}` reads where the Reference Spec has no name. */
	values?: string;
	/** The values drawer's closing button. */
	valuesDone?: string;
	/** What the values drawer says when the Reference Spec asks for
	 * nothing. */
	valuesEmpty?: string;
	/** The row action opening a node's editorial details (the Field's
	 * `annotation_spec`). */
	editorialDetails?: string;
	/** The editorial details drawer's title; `{name}`. */
	editorialDetailsTitle?: string;
	/** What the editorial details drawer explains. */
	editorialDetailsHint?: string;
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
	/** The title of the warning before an add or insert whose expansion
	 * passes `max_items` or `max_depth` (#521); `{name}`. */
	capConfirmTitle?: string;
	/** Why it warns, for `max_items`; `{name}`, `{adding}` (the nodes the
	 * expansion brings), `{total}` (the tree's size after it), `{cap}`. */
	capItemsMessage?: string;
	/** Why it warns, for `max_depth`; `{name}`, `{levels}` (how deep the
	 * branch reaches where it is placed), `{cap}` (the levels allowed). */
	capDepthMessage?: string;
	/** The warning's confirming button: adds all the same. */
	capConfirm?: string;
	/** The row action re-reading a document root's table of contents. */
	reexpand?: string;
	/** The toolbar action re-reading every document root's table of
	 * contents. */
	reexpandAll?: string;
	/** The re-expansion dialog's title for one law; `{name}`. */
	reexpandTitle?: string;
	/** The re-expansion dialog's title for every law. */
	reexpandAllTitle?: string;
	/** What the dialog says while the tables of contents are read. */
	reexpandLoading?: string;
	/** What the dialog says when re-reading changes nothing. */
	reexpandNothing?: string;
	/** The dialog's confirming button. */
	reexpandConfirm?: string;
	/** A section of the re-expansion dialog, counted: `{heading}` (one of
	 * the `reexpand…` headings below), `{count}` (the entries it lists). */
	reexpandSection?: string;
	/** The heading of the nodes the new table of contents brings. */
	reexpandAdded?: string;
	/** The heading of the nodes it no longer lists. */
	reexpandRemoved?: string;
	/** The heading of the nodes it puts elsewhere. */
	reexpandMoved?: string;
	/** The heading of the nodes whose Pin changes. */
	reexpandRepinned?: string;
	/** One re-pinned node; `{name}`, `{from}`, `{to}`. */
	reexpandRepin?: string;
	/** The heading of the Intents losing their target. */
	reexpandLost?: string;
	/** An Intent lost with its node; `{name}`, `{intent}`. */
	reexpandLostRemoved?: string;
	/** A left-out node its replacement no longer covers; `{name}`. */
	reexpandLostUncovered?: string;
	/** The heading of the nodes moved here by hand whose Content the new
	 * table of contents does not list: kept where they are. */
	reexpandUnlisted?: string;
	/** The mark of a node whose Pin the host finds outdated (the reference
	 * Adapter's `outdatedPins`). */
	outdated?: string;
	/** The counter of nodes with a newer release; `{count}`. */
	outdatedCount?: string;
	/** The accessible name of the counters above the tree, which filter it. */
	counters?: string;
	/** The counter of left-out nodes; `{count}`. */
	countExcluded?: string;
	/** The counter of replaced nodes; `{count}`. */
	countReplaced?: string;
	/** The counter of annotated nodes; `{count}`. */
	countAnnotated?: string;
	/** The counter of Gaps; `{count}`. */
	countGap?: string;
	/** What a counter's filter shows when it counts no node any more. */
	filterEmpty?: string;
	/** The toolbar action raising every outdated Pin to the one proposed. */
	raiseAll?: string;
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
		tree: "References",
		reorder: "Reorder {name}",
		remove: "Remove {name}",
		valuesBadge: "Values for {name}: {filled} of {asked} filled",
		adopting: "Adopting {count} References",
		adoptingOne: "Adopting {count} Reference",
		expand: "Expand {name}",
		collapse: "Collapse {name}",
		expandAll: "Expand all",
		collapseAll: "Collapse all",
		revealed: "Revealed {name}",
		insertAsRoot: "Insert as a root Reference",
		insertAsChild: "Insert as a child of {name}",
		insertAsSibling: "Insert as a sibling of {name}",
		insertAtCap: "Maximum number of References reached",
		find: "Find a Reference",
		findPlaceholder: "Find a Reference…",
		findPrevious: "Previous match",
		findNext: "Next match",
		findNoMatches: "No matches",
		findResolving: "Resolving names…",
		findCount: "{position} of {total}",
		findResolvingNames: "resolving names",
		findNamesUnresolved: "some names unresolved",
		addContent: "Add content",
		empty: "No contents yet.",
		pickerTitle: "Add content",
		gap: "Gap",
		gapDescription: "Nothing to pin to: no Release was In Force",
		excluded: "Left out",
		replaced: "Replaced",
		replacedBy: "by {name}",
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
		replace: "Replace",
		editReplacement: "Edit replacement",
		undoReplacement: "Undo replacement",
		replaceSelected: "Replace {count} selected",
		replaceTitle: "Replace {name}",
		replaceRunTitle: "Replace {count} nodes",
		editReplacementTitle: "Edit replacement",
		replaces: "Replaces",
		replacement: "Replaced by",
		noReplacementChosen: "No content chosen yet.",
		chooseContent: "Choose content",
		changeContent: "Change content",
		replacePickerTitle: "Choose a replacement",
		replaceDestination: "In place of {name}",
		replaceMode: "What is replaced",
		replaceModeItemWithChildren: "This node and its children",
		replaceModeItemOnly: "This node only",
		replaceModeChildrenOnly: "Its children only",
		extendAbove: "Extend above",
		extendAboveBranch: "Extend by the branch above",
		extendBelow: "Extend below",
		shrinkAbove: "Shrink from above",
		shrinkBelow: "Shrink from below",
		preview: "Preview",
		previewLoading: "Rendering the preview…",
		save: "Save",
		replaceConfirmTitle: "Replace {name}?",
		replaceConfirmMessage:
			"{name} holds values the Title loses when it is replaced.",
		replaceConfirm: "Replace",
		undoReplacementConfirmTitle: "Undo the replacement of {name}?",
		undoReplacementConfirmMessage:
			"{name} and every node the replacement covers come back into the Title.",
		undoReplacementConfirm: "Undo replacement",
		editValues: "Edit values",
		editNamedValues: "Edit {spec}",
		valuesTitle: "{spec}: {name}",
		values: "Values",
		valuesDone: "Done",
		valuesEmpty: "This reference carries no values.",
		editorialDetails: "Editorial details",
		editorialDetailsTitle: "Editorial details: {name}",
		editorialDetailsHint:
			"Saved with a value, the node is annotated; with every value cleared, it is not.",
		asPrinted: "As printed",
		deleteConfirmTitle: "Delete {name}?",
		deleteConfirmMessage:
			"Nodes below {name} are left out, replaced or annotated. Deleting it loses them.",
		deleteConfirm: "Delete",
		cancel: "Cancel",
		capConfirmTitle: "Add {name} past the Field's caps?",
		capItemsMessage:
			"With its table of contents, {name} brings {adding} nodes: the tree would hold {total}, more than the {cap} it allows.",
		capDepthMessage:
			"Placed here, {name} with its table of contents reaches {levels} levels deep, more than the {cap} it allows.",
		capConfirm: "Add anyway",
		reexpand: "Re-read table of contents",
		reexpandAll: "Re-read all tables of contents",
		reexpandTitle: "Re-read the table of contents of {name}",
		reexpandAllTitle: "Re-read all tables of contents",
		reexpandLoading: "Reading the table of contents…",
		reexpandNothing: "Re-reading changes nothing.",
		reexpandConfirm: "Apply",
		reexpandSection: "{heading} ({count})",
		reexpandAdded: "New",
		reexpandRemoved: "Removed",
		reexpandMoved: "Moved by the table of contents",
		reexpandRepinned: "Re-pinned",
		reexpandRepin: "{name}: {from} → {to}",
		reexpandLost: "Intents losing their target",
		reexpandLostRemoved: "{name}: {intent}",
		reexpandLostUncovered: "{name}: no longer covered by its replacement",
		reexpandUnlisted: "Moved here by hand, not in the table of contents (kept)",
		outdated: "Newer release",
		outdatedCount: "{count} with a newer release",
		counters: "Filter the tree",
		countExcluded: "{count} left out",
		countReplaced: "{count} replaced",
		countAnnotated: "{count} annotated",
		countGap: "{count} with a Gap",
		filterEmpty: "No node is counted here any more.",
		raiseAll: "Raise all",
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

/**
 * The labels the Reference Tree under the editor and the read view shows, as
 * the tree asks for them: functions of what they name, the plural chosen here
 * between `adoptingOne` and `adopting`.
 */
export function referenceTreeStrings(
	labels: Required<ManipulationTreeLabels>,
): ReferenceTreeStrings {
	return {
		reorder: (name) => fillLabel(labels.reorder, { name }),
		remove: (name) => fillLabel(labels.remove, { name }),
		values: (name, filled, asked) =>
			fillLabel(labels.valuesBadge, {
				name,
				filled: String(filled),
				asked: String(asked),
			}),
		adopting: (count) =>
			fillLabel(count === 1 ? labels.adoptingOne : labels.adopting, {
				count: String(count),
			}),
		expand: (name) => fillLabel(labels.expand, { name }),
		collapse: (name) => fillLabel(labels.collapse, { name }),
		expandAll: labels.expandAll,
		collapseAll: labels.collapseAll,
		revealed: (name) => fillLabel(labels.revealed, { name }),
		insert: {
			asRoot: labels.insertAsRoot,
			asChild: (name) => fillLabel(labels.insertAsChild, { name }),
			asSibling: (name) => fillLabel(labels.insertAsSibling, { name }),
		},
		insertAtCap: labels.insertAtCap,
	};
}

/** The labels Find shows in the editor and the read view, as Find asks for
 * them. */
export function referenceFindStrings(
	labels: Required<ManipulationTreeLabels>,
): ReferenceFindStrings {
	return {
		previous: labels.findPrevious,
		next: labels.findNext,
		noMatches: labels.findNoMatches,
		resolving: labels.findResolving,
		count: (position, total) =>
			fillLabel(labels.findCount, {
				position: String(position),
				total: String(total),
			}),
		resolvingReservation: labels.findResolvingNames,
		partialReservation: labels.findNamesUnresolved,
	};
}
