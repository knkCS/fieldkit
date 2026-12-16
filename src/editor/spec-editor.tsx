// src/editor/spec-editor.tsx
import { Box, Flex, Stack } from "@chakra-ui/react";
import { ConfirmModalProvider } from "@knkcs/anker/feedback";
import { Alert, Toaster, toaster } from "@knkcs/anker/primitives";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { mergeLabels } from "../renderer/merge-labels";
import { partitionSchemaBySections } from "../schema/partition";
import type {
	Consumer,
	FieldTypeCategory,
	FieldTypePlugin,
} from "../schema/plugin";
import type { Field, Schema } from "../schema/types";
import type {
	SpecFieldError,
	SpecValidationResult,
} from "../schema/validate-spec";
import {
	addSection,
	insertCard,
	insertFieldAt,
	updateField,
} from "./draft-ops";
import { EditorCanvas } from "./editor-canvas";
import { EditorToolbar } from "./editor-toolbar";
import { FieldConfigPanel } from "./field-config-panel";
import { DEFAULT_CHOICE_SETTINGS_LABELS } from "./field-settings/choice-settings";
import { DEFAULT_REFERENCE_SETTINGS_LABELS } from "./field-settings/reference-settings-labels";
import { DEFAULT_SETTING_LOCKED_LABEL } from "./field-settings/setting-lock";
import { TryItView } from "./try-it-view";
import { useSpecDraft } from "./use-spec-draft";

export interface EditorLabels {
	// canvas / SpecForm passthrough
	defaultTab?: string;
	searchPlaceholder?: string;
	noResults?: string;
	/** §10 optional marker for canvas previews and Try-it (pass-through to
	 * SpecForm's `optionalMarker`). */
	optionalMarker?: string;
	/** Accessible name for a canvas tab's error badge; "{count}" interpolated. */
	tabErrors?: string;
	/** Accessible name for a canvas tab's error badge at count 1. */
	tabErrorsOne?: string;
	/** Accessible name for the field-search input (canvas/Try-it). */
	searchLabel?: string;
	/** aria-label for per-field + tab dirty dots (canvas/Try-it); the header
	 * dot uses `dirty`. */
	unsavedChanges?: string;
	hiddenField?: string; // e.g. "Hidden field:" prefix
	groupPreview?: string; // e.g. "Repeating group" — child count appended
	addField?: string; // aria-label for the ⊕ insertion trigger
	emptySpec?: string; // empty-spec placeholder message
	// type picker (search + category headings + at-max explanation)
	typeSearchPlaceholder?: string;
	typeSearchLabel?: string;
	typeNoMatches?: string;
	/** Tooltip/title on disabled at-max cards; "{max}" interpolated. */
	typeMaxReached?: string;
	typeCategories?: Partial<Record<FieldTypeCategory, string>>;
	// header
	save?: string;
	discard?: string;
	build?: string;
	tryIt?: string;
	fixValidationFirst?: string;
	saveFailed?: string;
	dirty?: string; // aria-label for the header's dirty indicator dot
	// try-it
	testSubmit?: string;
	testSubmitSuccess?: string;
	// sections
	addSection?: string;
	newSectionName?: string;
	sectionNameInput?: string;
	renameSection?: string;
	moveLeft?: string;
	moveRight?: string;
	deleteSection?: string;
	deleteSectionConfirm?: string; // "{section}" interpolated
	orientationH?: string;
	orientationV?: string;
	sectionMenu?: string; // "{section}" interpolated aria
	moveToSection?: string;
	// cards
	addCard?: string;
	/** Tooltip on the toolbar's disabled "+ Card" while the spec has no
	 * fields (Build mode only — Preview disables the whole insert cluster
	 * without a tooltip). */
	addCardDisabledEmpty?: string;
	/** Placeholder title for an untitled card (canvas header, panel, menu aria). */
	cardUntitled?: string;
	/** aria-label/tooltip for a card header's drag handle (block move). */
	dragCard?: string;
	/** Count hint on the card block-drag overlay preview ("{count}"
	 * interpolated) — 0.11.0 drag-feedback rework. */
	cardDragFields?: string;
	/** Count hint on the card block-drag overlay preview at count 1. */
	cardDragFieldsOne?: string;
	cardMenu?: string; // "{card}" interpolated aria-label for the ⋯ trigger
	renameCard?: string;
	/** Menu item: removes the marker only — fields merge into a neighbor card. */
	deleteCardMerge?: string;
	deleteCardWithFields?: string;
	deleteCardWithFieldsConfirm?: string; // "{card}" interpolated
	/** Notice atop the card config panel (a card's only setting is its Name). */
	panelCardNotice?: string;
	// shell toolbar
	dragField?: string;
	editField?: string;
	duplicateField?: string;
	deleteField?: string;
	/** aria-label/tooltip for the fully-locked-field toolbar button (an Eye
	 * replacing Edit) that opens the read-only definition summary — same
	 * destination as clicking the shell (`onSelect`, not `onEdit`). */
	viewField?: string;
	/** @deprecated Unused since 0.10.1 — the system-field lock badge was
	 * retired in favor of the toolbar's Eye ("View definition") affordance
	 * (see `viewField`). The key stays (label KEYS are frozen) so hosts
	 * passing it don't break; its value is no longer rendered anywhere. */
	systemLocked?: string;
	// delete undo
	fieldDeleted?: string;
	undo?: string;
	// panel
	/** Caption of the config panel's General tab (0.10.0 tabs redesign). */
	panelTabGeneral?: string;
	/** Caption of the config panel's Validation tab (0.10.0). */
	panelTabValidation?: string;
	/** Caption of the config panel's Type-settings tab (0.10.0). */
	panelTabType?: string;
	/** @deprecated Unused since 0.10.0 — the panel's collapsible section
	 * headings became tabs, captioned by `panelTabGeneral`. The key stays
	 * (label KEYS are frozen) so hosts passing it don't break; its value is
	 * no longer rendered anywhere. */
	panelGeneral?: string;
	/** @deprecated Unused since 0.10.0 — see `panelTabValidation`. */
	panelValidation?: string;
	/** @deprecated Unused since 0.10.0 — see `panelTabType`. */
	panelTypeSettings?: string;
	panelNoSettings?: string;
	/** Generic settings form (a type with no `settingsComponent`): the button
	 * appending an item to a list setting. */
	settingsAddItem?: string;
	/** Generic settings form: aria-label of the button removing one list item. */
	settingsRemoveItem?: string;
	/** Generic settings form: placeholder of a choice setting left unset. */
	settingsNotSet?: string;
	/** Generic settings form: the note under a setting it can only show. */
	settingsReadOnly?: string;
	/** Every settings editor: accessible name of the padlock beside a setting
	 * the Consumer froze without a reason (ADR-0011). A reason given is shown
	 * as the Consumer wrote it and never translated. */
	settingLocked?: string;
	/** The choice types' settings editor (select, radio, checkboxes,
	 * ADR-0028): its caption, empty state and add button. */
	choiceOptions?: string;
	choiceOptionsEmpty?: string;
	choiceOptionAdd?: string;
	/** Placeholders of an Option's two inputs. */
	choiceOptionLabel?: string;
	choiceOptionKey?: string;
	/** Accessible names of an Option's inputs and remove button; "{n}" is
	 * the Option's 1-based place. */
	choiceOptionLabelOf?: string;
	choiceOptionKeyOf?: string;
	choiceOptionRemove?: string;
	/** Accessible name of an Option's drag grip, which reorders it by
	 * pointer or keyboard; "{n}" is its 1-based place. */
	choiceOptionReorder?: string;
	/** select's Multiple toggle. */
	choiceMultiple?: string;
	/** An Option's inline errors — the rules validateSpec applies on save;
	 * "{key}" is the repeated Key. */
	choiceOptionErrorLabel?: string;
	choiceOptionErrorKey?: string;
	choiceOptionErrorDuplicateKey?: string;
	/** The note beside a released Option's read-only Key (ADR-0028). */
	choiceOptionKeyReleased?: string;
	/** The Reference Field's settings editor (reference, and the parts
	 * single_reference and manipulation_tree share with it): the Blueprints
	 * picker, each linked Reference Spec picker ("{blueprint}" is the
	 * Blueprint's id), the two caps and their shared placeholder, the pin
	 * mode with its two choices and warning. */
	referenceBlueprints?: string;
	referenceBlueprintsHelp?: string;
	referenceBlueprintsPlaceholder?: string;
	referenceLinkedSpec?: string;
	referenceLinkedSpecHelp?: string;
	referenceLinkedSpecPlaceholder?: string;
	referenceMaxItems?: string;
	referenceMaxItemsHelp?: string;
	referenceMaxDepth?: string;
	referenceMaxDepthHelp?: string;
	referenceNoLimit?: string;
	referencePinMode?: string;
	referencePinModeNone?: string;
	referencePinModeRelease?: string;
	referencePinModeWarning?: string;
	/** The embedded Reference Spec's list: heading, empty state, add button,
	 * a row's Edit button and remove button ("{name}" is the Field's name). */
	referenceSpec?: string;
	referenceSpecEmpty?: string;
	referenceSpecAdd?: string;
	referenceSpecEdit?: string;
	referenceSpecRemove?: string;
	/** The Manipulation Tree's own settings: the replacement Blueprints
	 * picker and the node-level Reference Spec's list (`annotation_spec`). */
	manipulationTreeReplacementBlueprints?: string;
	manipulationTreeReplacementBlueprintsHelp?: string;
	manipulationTreeReplacementBlueprintsPlaceholder?: string;
	manipulationTreeAnnotationSpec?: string;
	manipulationTreeAnnotationSpecEmpty?: string;
	manipulationTreeAnnotationSpecAdd?: string;
	/** The Blueprint picker's states, wherever a caller does not pass its
	 * own: nothing found, search failed and its retry, no source, and an
	 * archived choice's name ("{name}"). */
	blueprintPickerEmpty?: string;
	blueprintPickerFailed?: string;
	blueprintPickerUnavailable?: string;
	blueprintPickerRetry?: string;
	blueprintPickerArchived?: string;
	panelChildren?: string;
	panelBack?: string;
	panelClose?: string;
	panelLocalizable?: string;
	accessorInUse?: string;
	accessorEmpty?: string;
	committedAccessorWarning?: string;
	/** Notice shown in the config panel for system fields (read-only). */
	panelSystemNotice?: string;
	/**
	 * Flagged addition beyond the T12 brief's literal EditorLabels snippet:
	 * FieldConfigPanel's PanelLabels (T9, binding) requires a non-optional
	 * `editChild` label for the group-children list's per-row Edit button.
	 * The brief's EditorLabels omits it; without it here this component
	 * cannot build a valid PanelLabels object.
	 */
	editChild?: string;
	/**
	 * Final-review batch: ConfigSection's and ValidationSection's control
	 * labels (Name, Accessor, Required, Instructions, Default value, Hidden,
	 * Read only, Min length, Max length, Pattern, Pattern message, Unique)
	 * were hardcoded English despite the project's "every author-facing
	 * string routes through labels" rule — these route through PanelLabels
	 * like every other panel string.
	 */
	name?: string;
	accessor?: string;
	required?: string;
	instructions?: string;
	defaultValue?: string;
	hidden?: string;
	readOnly?: string;
	minLength?: string;
	maxLength?: string;
	pattern?: string;
	patternMessage?: string;
	unique?: string;
	/**
	 * Toast title shown when a background `schema` prop change arrives while
	 * the draft is dirty (Amendment 3's "conflict notice" — the draft is kept,
	 * but the author must be warned that Save will overwrite the incoming
	 * content).
	 */
	baselineConflict?: string;
	// validation messages by SpecFieldErrorCode ("{accessor}" interpolated)
	errorDuplicateAccessor?: string;
	errorEmptyName?: string;
	errorEmptyAccessor?: string;
	errorLooseFieldInCardedTab?: string;
	/**
	 * Alert title in Preview when the draft's Fieldsets could not be resolved
	 * — the blueprint adapter rejected (#54). Preview degrades to the
	 * unresolved draft rather than failing, so this says what was lost.
	 */
	previewResolveFailed?: string;
}

export const DEFAULT_EDITOR_LABELS: Required<EditorLabels> = {
	defaultTab: "General",
	searchPlaceholder: "Find field…",
	noResults: "No fields found",
	optionalMarker: "(optional)",
	tabErrors: "{count} invalid fields",
	tabErrorsOne: "1 invalid field",
	searchLabel: "Find field",
	unsavedChanges: "Unsaved changes",
	hiddenField: "Hidden field:",
	groupPreview: "Repeating group",
	addField: "Add field",
	emptySpec: "No fields yet. Add the first one:",

	typeSearchPlaceholder: "Search field types...",
	typeSearchLabel: "Search field types",
	typeNoMatches: "No matching field types",
	typeMaxReached: "Limit reached (max {max})",
	typeCategories: {
		text: "Text",
		number: "Number",
		date: "Date",
		selection: "Selection",
		boolean: "Boolean",
		structural: "Structural",
		reference: "Reference",
		media: "Media",
	},

	save: "Save",
	discard: "Discard",
	build: "Build",
	// 0.9.0: default STRING renamed to "Preview"; the KEY is frozen (hosts
	// overriding `tryIt` are untouched by the rename).
	tryIt: "Preview",
	// 0.10.1: default STRING updated to match the segment it explains
	// ("Preview", renamed from "Try it" in 0.9.0) — the KEY is frozen (hosts
	// overriding `fixValidationFirst` are untouched by this copy change).
	fixValidationFirst: "Fix validation errors before previewing the form",
	saveFailed: "Save failed",
	dirty: "Unsaved changes",

	testSubmit: "Test submit",
	testSubmitSuccess: "Form submitted successfully",
	previewResolveFailed:
		"Some embedded fields could not be loaded — the rest of the form still previews",

	addSection: "+ Section",
	newSectionName: "New section",
	sectionNameInput: "Section name",
	renameSection: "Rename",
	moveLeft: "Move left",
	moveRight: "Move right",
	deleteSection: "Delete section",
	deleteSectionConfirm:
		'Delete section "{section}"? Its fields move to the previous tab.',
	orientationH: "Horizontal tabs",
	orientationV: "Vertical tabs",
	sectionMenu: "Section menu: {section}",
	moveToSection: "Move to section",

	addCard: "+ Card",
	addCardDisabledEmpty: "Add a field before adding cards",
	cardUntitled: "Untitled card",
	dragCard: "Drag to move card",
	cardDragFields: "+ {count} fields",
	cardDragFieldsOne: "+ 1 field",
	cardMenu: "Card menu: {card}",
	renameCard: "Rename",
	deleteCardMerge: "Delete card",
	deleteCardWithFields: "Delete card and fields",
	deleteCardWithFieldsConfirm: 'Delete card "{card}" and all of its fields?',
	panelCardNotice:
		"Card — a visual group. Fields inside keep their own accessors and stored values.",

	dragField: "Drag to reorder",
	editField: "Edit field",
	duplicateField: "Duplicate field",
	deleteField: "Delete field",
	viewField: "View definition",
	// Deprecated (unused since 0.10.1) — kept because label KEYS are frozen
	// and Required<EditorLabels> still demands a value for it.
	systemLocked: "System field",

	fieldDeleted: "Field deleted",
	undo: "Undo",

	panelTabGeneral: "General",
	panelTabValidation: "Validation",
	panelTabType: "Type settings",
	// Deprecated trio (unused since 0.10.0) — kept because label KEYS are
	// frozen and Required<EditorLabels> still demands values for them.
	panelGeneral: "General",
	panelValidation: "Validation",
	panelTypeSettings: "Type settings",
	panelNoSettings: "No additional settings",
	settingsAddItem: "Add",
	settingsRemoveItem: "Remove",
	settingsNotSet: "Not set",
	settingsReadOnly: "This setting can't be edited here — shown as stored.",
	settingLocked: DEFAULT_SETTING_LOCKED_LABEL,
	...DEFAULT_CHOICE_SETTINGS_LABELS,
	...DEFAULT_REFERENCE_SETTINGS_LABELS,
	panelChildren: "Children",
	panelBack: "Back",
	panelClose: "Close",
	panelLocalizable: "Localizable",
	accessorInUse: "This accessor is already in use",
	accessorEmpty: "Accessor is required",
	committedAccessorWarning:
		"Changing the accessor of a saved field disconnects its existing data",
	panelSystemNotice:
		"System field — its definition is managed by the application. You can reposition it on the canvas.",
	editChild: "Edit",

	name: "Name",
	accessor: "Accessor",
	required: "Required",
	instructions: "Instructions",
	defaultValue: "Default value",
	hidden: "Hidden",
	readOnly: "Read only",
	minLength: "Min length",
	maxLength: "Max length",
	pattern: "Pattern (regex)",
	patternMessage: "Pattern message",
	unique: "Unique",

	baselineConflict:
		"The saved specification changed in the background. Saving will overwrite it.",

	errorDuplicateAccessor: 'Duplicate accessor "{accessor}"',
	errorEmptyName: "Name must not be empty",
	errorEmptyAccessor: "Accessor must not be empty",
	errorLooseFieldInCardedTab: 'Field "{accessor}" must be inside a card',
};

/** Maps a SpecFieldError's code to its labeled, `{accessor}`-interpolated
 * message — the single place validate-spec's internal codes become
 * author-facing text (its raw `.message` is English-only and untranslated). */
function translateFieldError(
	error: SpecFieldError,
	labels: Required<EditorLabels>,
): SpecFieldError {
	const template =
		error.code === "duplicate_accessor"
			? labels.errorDuplicateAccessor
			: error.code === "empty_name"
				? labels.errorEmptyName
				: error.code === "loose_field_in_carded_tab"
					? labels.errorLooseFieldInCardedTab
					: error.code === "empty_accessor"
						? labels.errorEmptyAccessor
						: null;
	// A code with no label yet keeps validate-spec's own English message,
	// rather than borrowing another code's label.
	if (template === null) return error;
	return { ...error, message: template.replace("{accessor}", error.accessor) };
}

/** Every accessor committed anywhere in the schema, including group
 * children at every nesting level — a flat top-level-only scan would miss
 * committed children and let their auto-slug latch start ACTIVE. */
function collectAccessorsRecursively(fields: Schema, into: Set<string>): void {
	for (const field of fields) {
		into.add(field.config.api_accessor);
		if (field.children) collectAccessorsRecursively(field.children, into);
	}
}

/** Default `formatSaveError`: Error → message, otherwise String(reason). */
const defaultFormatSaveError = (reason: unknown): string | null =>
	reason instanceof Error ? reason.message : String(reason);

export interface SpecEditorProps {
	/** The COMMITTED Spec. A host that commits from its own Save says
	 * "committed" by passing the saved content back here (fieldkit#315). */
	schema: Schema;
	/** Called with the draft on Save. May return a Promise — a rejection
	 * keeps the draft dirty and surfaces a `saveFailed` toast. Optional only
	 * for a host that commits from its own Save (`hideSave`). */
	onCommit?: (schema: Schema) => void | Promise<void>;
	onDirtyChange?: (dirty: boolean) => void;
	/** Hides the editor's own Save button, for a host that commits every
	 * changed tab from one Save in its page header (fieldkit#315). Read the
	 * draft through `onDraftChange`, gate the host's Save on
	 * `onValidationChange`, and pass the saved content back as `schema`. */
	hideSave?: boolean;
	/** Every change to the draft, its settings canonical (ADR-0021) — what
	 * the host saves. Not called on mount. Need not be memoized. */
	onDraftChange?: (draft: Schema) => void;
	/** The draft's `validateSpec` result, on mount and on every change. Need
	 * not be memoized. */
	onValidationChange?: (validation: SpecValidationResult) => void;
	plugins: FieldTypePlugin[];
	/** The Consumer authoring this Spec: the type picker offers the types
	 * whose `consumers` name it (ADR-0022). Advice, never a rule. Was
	 * `context` before 0.18.0. */
	consumer?: Consumer;
	/** Header left slot, beside the dirty indicator. Flagged spec addition. */
	title?: ReactNode;
	labels?: EditorLabels;
	/** Formats a rejected onCommit reason into the saveFailed toast
	 * description. Return null (or "") to suppress the description and get
	 * the pre-0.7 title-only toast. Default: Error → message, otherwise
	 * String(reason). */
	formatSaveError?: (reason: unknown) => string | null;
	/**
	 * The Spec of the latest Release, when there is one. Content already
	 * stores the Keys of the Options it holds, so the choice types' settings
	 * editor locks the Key of every Option this Spec holds for the same Field
	 * — the same Accessor path — while the Option can still be relabelled,
	 * reordered and removed (ADR-0028). Advice, never validated: a renamed
	 * Key looks the same as a removed Option plus a new one. Without it,
	 * every Key can be edited.
	 */
	releasedSpec?: Schema;
}

export function SpecEditor({
	schema,
	onCommit,
	onDirtyChange,
	hideSave = false,
	onDraftChange,
	onValidationChange,
	plugins,
	consumer,
	title,
	labels,
	formatSaveError,
	releasedSpec,
}: SpecEditorProps) {
	const mergedLabels = useMemo<Required<EditorLabels>>(
		() => mergeLabels(DEFAULT_EDITOR_LABELS, labels),
		[labels],
	);

	const spec = useSpecDraft(schema, plugins, onCommit, onDirtyChange, {
		onDraftChange,
		onValidationChange,
	});
	const [mode, setMode] = useState<"build" | "tryit">("build");
	const [selected, setSelected] = useState<string | null>(null);
	const [autoFocusLabel, setAutoFocusLabel] = useState(false);
	const [tryItNonce, setTryItNonce] = useState(0);
	// Active canvas tab, LIFTED from EditorCanvas (toolbar spec 2026-07-13):
	// the toolbar's "+ Card" targets it (Task 2a), and future tab-scoped
	// features (deep-linking, per-tab actions) read it here. EditorCanvas is
	// fully controlled — every internal cause of a tab change reports back
	// through onActiveTabChange.
	const [activeTabIndex, setActiveTabIndex] = useState(0);
	// "+ Section" lives in the toolbar (here) but the new section's inline
	// rename input lives inside EditorCanvas — the accessor crosses that
	// boundary as a one-shot pulse (same idiom as autoFocusLabel below).
	const [sectionRenamePulse, setSectionRenamePulse] = useState<string | null>(
		null,
	);

	// autoFocusLabel is a PULSE: reset right after so the NEXT Edit produces a
	// fresh rising edge in the panel even without it unmounting in between.
	useEffect(() => {
		if (autoFocusLabel) setAutoFocusLabel(false);
	}, [autoFocusLabel]);

	// sectionRenamePulse is the same kind of PULSE: the canvas consumes it
	// (child effects run before parent effects), then this reset re-arms the
	// rising edge for back-to-back "+ Section" clicks.
	useEffect(() => {
		if (sectionRenamePulse != null) setSectionRenamePulse(null);
	}, [sectionRenamePulse]);

	// fieldkit#44: handleAddCard/handleAddSection below mutate spec.draft
	// through apply()'s FUNCTIONAL-updater form, recomputing the partition
	// and target tabIndex from the updater's OWN `draft` argument — not the
	// outer `spec.draft`/`spec.partition` closed over at render time, which
	// can be stale if an earlier same-tick call (e.g. two clicks with no
	// render flush between them) hasn't landed yet. That means the tabIndex
	// a given click actually used isn't knowable SYNCHRONOUSLY inside the
	// handler for a same-tick second click — these refs let each updater
	// hand its own result over to the effects below, which run once the
	// mutation has genuinely committed to spec.draft/spec.partition. A
	// same-tick double click still resolves correctly: the second updater's
	// ref write overwrites the first's before either effect gets to read it,
	// so the effects always target the LAST card/section actually inserted.
	const pendingCardTabIndexRef = useRef<number | null>(null);
	const pendingSectionRef = useRef<{
		tabIndex: number;
		accessor: string;
	} | null>(null);

	// Both continuations share ONE effect (rather than two, each keyed to
	// spec.partition) because the section branch below only reads its own
	// ref, never spec.partition's VALUE — a second effect depending on
	// spec.partition without reading it would trip
	// useExhaustiveDependencies as a genuinely unnecessary dependency.
	useEffect(() => {
		// Selects + autofocuses the card handleAddCard just inserted.
		// insertCard's contract: the new card is the LAST card marker of its
		// target tab — reliably readable only from the freshly committed
		// spec.partition, not a value stashed at MUTATION time.
		const tabIndex = pendingCardTabIndexRef.current;
		if (tabIndex != null) {
			pendingCardTabIndexRef.current = null;
			const newTab = spec.partition.tabs[tabIndex];
			const added = [...(newTab?.fields ?? [])]
				.reverse()
				.find((f) => f.field_type === "card");
			if (added) {
				setSelected(added.config.api_accessor);
				setAutoFocusLabel(true);
			}
		}

		// Moves the active tab to the section handleAddSection just inserted
		// and pulses its inline rename input open.
		const pendingSection = pendingSectionRef.current;
		if (pendingSection) {
			pendingSectionRef.current = null;
			setActiveTabIndex(pendingSection.tabIndex);
			setSectionRenamePulse(pendingSection.accessor);
		}
	}, [spec.partition]);

	// Toast on a NEW save failure only (not on every render while saveError
	// stays set) — the draft stays dirty (useSpecDraft's guarantee), so the
	// author can just retry.
	const lastSaveErrorRef = useRef<unknown | null>(null);
	useEffect(() => {
		if (spec.saveError != null && spec.saveError !== lastSaveErrorRef.current) {
			const format = formatSaveError ?? defaultFormatSaveError;
			const description = format(spec.saveError);
			toaster.create({
				title: mergedLabels.saveFailed,
				...(description ? { description } : {}),
				type: "error",
			});
		}
		lastSaveErrorRef.current = spec.saveError;
	}, [spec.saveError, mergedLabels.saveFailed, formatSaveError]);

	// Toast on the RISING EDGE of baselineConflict only (mirrors saveError
	// above) — it flips true once when a background schema change arrives
	// while dirty, and must not re-toast on every subsequent render while it
	// stays true.
	const lastBaselineConflictRef = useRef(false);
	useEffect(() => {
		if (spec.baselineConflict && !lastBaselineConflictRef.current) {
			toaster.create({
				title: mergedLabels.baselineConflict,
				type: "warning",
			});
		}
		lastBaselineConflictRef.current = spec.baselineConflict;
	}, [spec.baselineConflict, mergedLabels.baselineConflict]);

	// Escape, Build mode only: inner controls (an open popover/menu, or the
	// section rename input) stop propagation — or preventDefault — on their
	// own Escape handling, so this document-level listener never actually
	// sees those keydowns bubble up to it. The defaultPrevented check below is
	// an additional, belt-and-suspenders guard for any handler that prevents
	// default without also stopping propagation.
	useEffect(() => {
		if (mode !== "build") return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			setSelected(null);
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [mode]);

	// The last COMMITTED spec (the `schema` prop), not the live draft — drives
	// the panel's disconnect warning and auto-slug latch baseline.
	const committedAccessors = useMemo(() => {
		const set = new Set<string>();
		collectAccessorsRecursively(schema, set);
		return set;
	}, [schema]);

	// CanvasLabels and PanelLabels are both Picks of EditorLabels using the
	// SAME flat key names (C8/C17) — mergedLabels (Required<EditorLabels>)
	// satisfies both structurally, so no per-key renaming/mapping is needed
	// here; each is just passed straight through as the `labels` prop below.

	const translatedFieldErrors = useMemo(
		() =>
			spec.validation.fieldErrors.map((e) =>
				translateFieldError(e, mergedLabels),
			),
		[spec.validation.fieldErrors, mergedLabels],
	);

	// F4: maxPerSpec violations land in `validation.errors` but NOT in
	// `fieldErrors` (there's no single field to blame — the constraint is on
	// the count of a whole field_type), so they were invisible: no shell
	// outline, no tab badge, just a disabled Save with no explanation. Every
	// fieldErrors message is duplicated verbatim into `errors` too, so
	// filtering those out isolates exactly the non-field (maxPerSpec)
	// messages that still need a home.
	const nonFieldErrors = useMemo(() => {
		const fieldErrorMessages = new Set(
			spec.validation.fieldErrors.map((e) => e.message),
		);
		return spec.validation.errors.filter((msg) => !fieldErrorMessages.has(msg));
	}, [spec.validation]);

	const selectedField: Field | null =
		(selected != null
			? (spec.draft.find((f) => f.config.api_accessor === selected) ?? null)
			: null) ?? null;

	function handleSelect(accessor: string | null) {
		setSelected(accessor);
		setAutoFocusLabel(false);
	}

	function handleEdit(accessor: string) {
		setSelected(accessor);
		setAutoFocusLabel(true);
	}

	// Draft-accessor -> last-COMMITTED accessor for fields renamed this
	// session. The config panel's committed-accessor disconnect warning
	// compares against this baseline; without it, deselect/reselect
	// re-baselines to the draft accessor (the panel's own local state is
	// freshly initialized on every remount) and the warning vanishes
	// mid-rename. Cleared on a successful save and on discard — see the
	// `spec.dirty` falling-edge effect and `handleDiscard` below.
	const renameBaselinesRef = useRef(new Map<string, string>());

	// `dirty` goes true→false in exactly two cases: a successful save
	// (useSpecDraft's baseline catches up to draft) or an explicit Discard
	// (which also clears the map directly, below — redundant but harmless
	// here). Either way, no in-session rename remains to disconnect-warn
	// about once nothing is dirty, so the map is stale and must be cleared.
	const wasDirtyRef = useRef(spec.dirty);
	useEffect(() => {
		if (wasDirtyRef.current && !spec.dirty) {
			renameBaselinesRef.current.clear();
		}
		wasDirtyRef.current = spec.dirty;
	}, [spec.dirty]);

	function handlePanelFieldChange(next: Field) {
		if (selected == null) return;
		// Functional-updater form: applies against whatever the draft is AT
		// APPLY TIME, not the `spec.draft` closed over when this handler was
		// (re)created — avoids depending on a live-draft ref.
		spec.apply((draft) => updateField(draft, selected, next));
		// The panel's local collision gate already guarantees uniqueness, so a
		// changed accessor here is unambiguous — follow the selection to it.
		if (next.config.api_accessor !== selected) {
			const baselines = renameBaselinesRef.current;
			const base = baselines.get(selected) ?? selected;
			baselines.delete(selected);
			if (base === next.config.api_accessor) {
				// Renamed back to its committed accessor — no disconnect.
				baselines.delete(next.config.api_accessor);
			} else {
				baselines.set(next.config.api_accessor, base);
			}
			setSelected(next.config.api_accessor);
		}
	}

	// Single-level, best-effort undo: if the draft's shape changed since the
	// delete (further edits happened before Undo was clicked), insertFieldAt
	// clamps the index rather than throwing — acceptable for a v1 undo.
	function handleDeleteField(field: Field, flatIndex: number) {
		// A deleted field's rename-baseline entry (if it had one) is now stale —
		// its accessor no longer exists in the draft to disconnect-warn about.
		// If Undo below re-inserts the field, it comes back with its PRE-delete
		// (i.e. current, possibly already-renamed) accessor and no baseline
		// entry — equivalent to the field's rename tracking resetting at delete
		// time, which is acceptable: the alternative (preserving a rename
		// baseline through a delete/undo round trip) isn't a case the map was
		// ever designed to survive.
		renameBaselinesRef.current.delete(field.config.api_accessor);
		toaster.create({
			title: mergedLabels.fieldDeleted,
			type: "info",
			action: {
				label: mergedLabels.undo,
				// Functional-updater form: the toast's onClick fires well after
				// this closure was created, so it must apply against the draft
				// AT UNDO TIME (which may have advanced past the deletion), not
				// whatever `spec.draft` was when the toast was scheduled.
				onClick: () => {
					spec.apply((draft) => insertFieldAt(draft, field, flatIndex));
					// Restore the panel context the delete destroyed.
					setSelected(field.config.api_accessor);
				},
			},
		});
	}

	function handleEnterTryIt() {
		if (!spec.validation.valid) return;
		// Nonce bump forces TryItView to remount on every entry, so scratch
		// data typed in a previous Try-it visit can never survive an exit.
		setTryItNonce((n) => n + 1);
		setMode("tryit");
	}

	function handleDiscard() {
		spec.discard();
		setSelected(null);
		// A Try-it view mounted against the pre-discard draft would keep its
		// scratch values; remount it against the reset draft.
		setTryItNonce((n) => n + 1);
		renameBaselinesRef.current.clear();
	}

	function handleModeChange(next: "build" | "tryit") {
		if (next === "build") setMode("build");
		else handleEnterTryIt();
	}

	// Toolbar "+ Card": appends an untitled card to the ACTIVE tab — the
	// lifted activeTabIndex is exactly why the tab state lives here. Ported
	// from EditorCanvas's pre-toolbar handleAddCard; insertCard semantics
	// unchanged (incl. the first-card auto-wrap).
	//
	// fieldkit#44: mutates via apply()'s FUNCTIONAL-updater form — the
	// partition/tabIndex clamp is recomputed from the updater's OWN `draft`
	// argument (see the pendingCardTabIndexRef comment above), not the outer
	// `spec.draft`/`spec.partition`, so two same-tick clicks chain correctly
	// instead of the second silently overwriting the first.
	function handleAddCard() {
		spec.apply((draft) => {
			// Sectionless drafts have one tab (index 0) — clamp so a stale
			// index always resolves to a real tab.
			const partition = partitionSchemaBySections(draft);
			const tabIndex = Math.min(
				activeTabIndex,
				Math.max(0, partition.tabs.length - 1),
			);
			const next = insertCard(draft, tabIndex);
			// empty spec: no tab to add to — nothing for the effect above to
			// select.
			pendingCardTabIndexRef.current = next === draft ? null : tabIndex;
			return next;
		});
	}

	// Toolbar "+ Section": addSection semantics unchanged (append + open the
	// inline rename input, which lives in the canvas — hence the pulse).
	//
	// fieldkit#44: same functional-updater fix as handleAddCard — the new
	// tab's index is recomputed from the updater's OWN `draft` argument.
	function handleAddSection() {
		spec.apply((draft) => {
			// Appending a section always adds exactly one tab at the end,
			// regardless of the current tab count (0, 1 implicit, or many) —
			// so the new tab's index is simply the PRE-insert tab count.
			const newTabIndex = partitionSchemaBySections(draft).tabs.length;
			const next = addSection(draft, mergedLabels.newSectionName);
			const added = next[next.length - 1];
			pendingSectionRef.current = {
				tabIndex: newTabIndex,
				accessor: added.config.api_accessor,
			};
			return next;
		});
	}

	return (
		<ConfirmModalProvider>
			<Box data-testid="spec-editor" display="flex" flexDirection="column">
				<Toaster />
				{/* Title on its own line ABOVE the toolbar (spec Decision 4: no
				    title inside the bar — hosts like mediahub already render a
				    page heading; nothing is duplicated). */}
				{title != null && (
					<Box px="2" pt="2">
						{title}
					</Box>
				)}
				<EditorToolbar
					mode={mode}
					dirty={spec.dirty}
					saving={spec.saving}
					canPreview={spec.validation.valid}
					specEmpty={spec.draft.length === 0}
					labels={mergedLabels}
					onAddCard={handleAddCard}
					onAddSection={handleAddSection}
					onModeChange={handleModeChange}
					onDiscard={handleDiscard}
					onSave={() => spec.save()}
					showSave={!hideSave}
				/>

				{nonFieldErrors.length > 0 && (
					<Stack gap="1" p="2">
						{nonFieldErrors.map((message) => (
							// TODO(fieldkit#27): these are validateSpec's raw, English-only
							// message strings, not routed through EditorLabels — unlike
							// fieldErrors' codes, maxPerSpec violations aren't translatable
							// yet. Sanctioned deviation from the "all strings via labels"
							// rule for this one surface until that lands.
							<Alert
								key={message}
								role="alert"
								status="warning"
								title={message}
							/>
						))}
					</Stack>
				)}

				{/* p=5 on both mode containers: the editor owns its chrome, so it
				    (not the host) insets the canvas/preview from its own edges —
				    matching how hosts pad an embedded SpecForm. */}
				{mode === "tryit" ? (
					<Box p="5">
						<TryItView
							key={tryItNonce}
							schema={spec.draft}
							plugins={plugins}
							labels={{
								testSubmit: mergedLabels.testSubmit,
								testSubmitSuccess: mergedLabels.testSubmitSuccess,
								previewResolveFailed: mergedLabels.previewResolveFailed,
								defaultTab: mergedLabels.defaultTab,
								searchPlaceholder: mergedLabels.searchPlaceholder,
								noResults: mergedLabels.noResults,
								optionalMarker: mergedLabels.optionalMarker,
								tabErrors: mergedLabels.tabErrors,
								searchLabel: mergedLabels.searchLabel,
								tabErrorsOne: mergedLabels.tabErrorsOne,
								unsavedChanges: mergedLabels.unsavedChanges,
							}}
						/>
					</Box>
				) : (
					<Flex align="stretch">
						<Box flex="1" minWidth="0" p="5">
							<EditorCanvas
								spec={spec}
								plugins={plugins}
								consumer={consumer}
								selectedAccessor={selected}
								onSelect={handleSelect}
								onEdit={handleEdit}
								onDeleteField={handleDeleteField}
								labels={mergedLabels}
								activeTabIndex={activeTabIndex}
								onActiveTabChange={setActiveTabIndex}
								renameSectionPulse={sectionRenamePulse}
							/>
						</Box>
						{selectedField && (
							<FieldConfigPanel
								field={selectedField}
								plugin={spec.pluginMap.get(selectedField.field_type)}
								// The registry, for a DRILLED field's own type — a Field a
								// Spec nested in settings holds needs its real settings
								// editor, not "No additional settings".
								plugins={plugins}
								draft={spec.draft}
								fieldErrors={translatedFieldErrors}
								onFieldChange={handlePanelFieldChange}
								onClose={() => handleSelect(null)}
								autoFocusLabel={autoFocusLabel}
								committedAccessors={committedAccessors}
								baselineAccessor={
									selected != null
										? (renameBaselinesRef.current.get(selected) ?? selected)
										: ""
								}
								labels={mergedLabels}
								releasedSpec={releasedSpec}
							/>
						)}
					</Flex>
				)}
			</Box>
		</ConfirmModalProvider>
	);
}
SpecEditor.displayName = "SpecEditor";
