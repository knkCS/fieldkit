// src/editor/field-settings/reference-settings-labels.tsx
import { createContext, type ReactNode, useContext } from "react";
import type { TypePickerLabels } from "../type-picker";

/**
 * The strings the reference-shaped settings editors render: the Reference
 * Field's (`reference-settings.tsx` and the controls it is assembled from —
 * the Blueprints and linked Reference Spec pickers, the caps, the pin mode,
 * the embedded Reference Spec's list), the Manipulation Tree's two settings of
 * its own, and the defaults of the `BlueprintPicker` every Blueprint setting
 * goes through.
 *
 * Every one is an EditorLabels key of the same name, so a host's labels reach
 * it through `SpecEditor`'s `labels` with no renaming layer — the pattern
 * `ChoiceSettingsLabels` set. Placeholders: `{blueprint}` is a Blueprint's id,
 * `{name}` a Field's or a choice's name.
 */
export interface ReferenceSettingsLabels {
	referenceBlueprints: string;
	referenceBlueprintsHelp: string;
	referenceBlueprintsPlaceholder: string;
	referenceLinkedSpec: string;
	referenceLinkedSpecHelp: string;
	referenceLinkedSpecPlaceholder: string;
	referenceMaxItems: string;
	referenceMaxItemsHelp: string;
	referenceMaxDepth: string;
	referenceMaxDepthHelp: string;
	referenceNoLimit: string;
	referencePinMode: string;
	referencePinModeNone: string;
	referencePinModeRelease: string;
	referencePinModeWarning: string;
	referenceSpec: string;
	referenceSpecEmpty: string;
	referenceSpecAdd: string;
	referenceSpecEdit: string;
	referenceSpecRemove: string;
	manipulationTreeReplacementBlueprints: string;
	manipulationTreeReplacementBlueprintsHelp: string;
	manipulationTreeReplacementBlueprintsPlaceholder: string;
	manipulationTreeAnnotationSpec: string;
	manipulationTreeAnnotationSpecEmpty: string;
	manipulationTreeAnnotationSpecAdd: string;
	blueprintPickerEmpty: string;
	blueprintPickerFailed: string;
	blueprintPickerUnavailable: string;
	blueprintPickerRetry: string;
	blueprintPickerArchived: string;
}

export const DEFAULT_REFERENCE_SETTINGS_LABELS: ReferenceSettingsLabels = {
	referenceBlueprints: "Blueprints",
	referenceBlueprintsHelp:
		"The blueprints this field may point at. Leave empty to allow any.",
	referenceBlueprintsPlaceholder: "Any blueprint",
	referenceLinkedSpec: "Reference Spec for {blueprint}",
	referenceLinkedSpecHelp:
		"A blueprint release whose fields replace the Reference Spec for references to this blueprint. Leave empty to use the Reference Spec below.",
	referenceLinkedSpecPlaceholder: "The Reference Spec below",
	referenceMaxItems: "Maximum references",
	referenceMaxItemsHelp:
		"Counts every reference, nested ones included. Leave empty for no limit.",
	referenceMaxDepth: "Maximum depth",
	// `max_depth` counts levels, not the index of the deepest one — saying so
	// is the difference between a flat list and one level of nesting.
	referenceMaxDepthHelp:
		"How many levels of references the tree may hold. 1 is a flat list; 2 allows one level of nesting. Leave empty for no limit.",
	referenceNoLimit: "No limit",
	referencePinMode: "Pin references to",
	// Pinning is named after what it pins to — a Release, the only thing a Pin
	// may name (ADR-0008, amended); not pinning after what it gets you.
	referencePinModeNone: "The release in force",
	referencePinModeRelease: "A chosen release",
	referencePinModeWarning:
		"Changing this strands every pin already saved — those references fall back to the release in force.",
	referenceSpec: "Reference Spec",
	referenceSpecEmpty:
		"No fields. A reference carries nothing about the pointing.",
	referenceSpecAdd: "Add field",
	referenceSpecEdit: "Edit",
	referenceSpecRemove: "Remove {name}",
	manipulationTreeReplacementBlueprints: "Replacement blueprints",
	manipulationTreeReplacementBlueprintsHelp:
		"The blueprints whose contents may replace a node. Leave empty to allow any.",
	manipulationTreeReplacementBlueprintsPlaceholder: "Any blueprint",
	// CONTEXT.md's name for it: "Annotation" alone is a rich-text comment
	// anchor or suggestion there, so it is not used in the default.
	manipulationTreeAnnotationSpec: "Node-level Reference Spec",
	manipulationTreeAnnotationSpecEmpty: "No fields. A node cannot be annotated.",
	manipulationTreeAnnotationSpecAdd: "Add node-level field",
	blueprintPickerEmpty: "No blueprint matches",
	blueprintPickerFailed: "Blueprint search failed",
	blueprintPickerUnavailable: "This application has no source for blueprints.",
	blueprintPickerRetry: "Retry",
	blueprintPickerArchived: "{name} (archived)",
};

/**
 * A context rather than props on `SettingsProps`, for the reason
 * `ChoiceSettingsLabels` is one: the panel knows the host's labels, a settings
 * component is mounted by the panel, and the contract every Consumer's
 * settings component compiles against stays as it is. Outside a provider — a
 * story, a Consumer's own panel — the English defaults apply.
 */
const ReferenceSettingsLabelsContext = createContext<{
	labels: ReferenceSettingsLabels;
	typePicker?: TypePickerLabels;
}>({ labels: DEFAULT_REFERENCE_SETTINGS_LABELS });

/** `typePicker` is the host's labels for the type picker the Reference Spec
 * lists open (`typePickerLabelsFrom`); absent, the picker's English. */
export function ReferenceSettingsLabelsProvider({
	labels,
	typePicker,
	children,
}: {
	labels: ReferenceSettingsLabels;
	typePicker?: TypePickerLabels;
	children: ReactNode;
}) {
	return (
		<ReferenceSettingsLabelsContext.Provider value={{ labels, typePicker }}>
			{children}
		</ReferenceSettingsLabelsContext.Provider>
	);
}
ReferenceSettingsLabelsProvider.displayName = "ReferenceSettingsLabelsProvider";

export function useReferenceSettingsLabels(): ReferenceSettingsLabels {
	return useContext(ReferenceSettingsLabelsContext).labels;
}

/** The type picker's labels for a settings editor's list of Fields. */
export function useSettingsTypePickerLabels(): TypePickerLabels | undefined {
	return useContext(ReferenceSettingsLabelsContext).typePicker;
}

/** Fills `{name}`-style placeholders; an unknown one is left as written, so a
 * host's typo shows rather than vanishes. */
export function fillLabel(
	template: string,
	values: Record<string, string | number>,
): string {
	return template.replace(/\{(\w+)\}/g, (match, name: string) =>
		name in values ? String(values[name]) : match,
	);
}
